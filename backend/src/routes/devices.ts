import { DeviceStatus, DeviceType, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { audit } from "../audit.js";
import { prisma } from "../db.js";
import { asBadRequest, conflict, idParam, notFound } from "../errors.js";
import { isLocallyAdministeredMac, normalizeMac } from "../lib/ip.js";
import { allocateIp } from "../services/allocation.js";
import { exportDevicesCsv, importDevicesCsv } from "../services/deviceCsv.js";

export const router = Router();

// 빈 문자열은 "값 없음"으로 본다.
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const deviceBody = z.object({
  name: z.string().trim().min(1).max(50),
  type: z.nativeEnum(DeviceType).default("PC"),
  status: z.nativeEnum(DeviceStatus).default("IN_USE"),
  mac: optionalText(17),
  owner: optionalText(50),
  vendor: optionalText(50),
  model: optionalText(50),
  location: optionalText(50),
  assetTag: optionalText(30),
  purchasedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "2026-01-31 같은 모양이어야 합니다")
    .nullish()
    .or(z.literal(""))
    .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : null)),
  note: optionalText(200),
  departmentId: z.number().int().nullish(),
});
// PATCH 는 보낸 칸만 바꾼다. (default 가 붙은 칸이 빠졌을 때 기본값으로 덮어쓰지 않도록 따로 만든다)
const devicePatch = deviceBody.partial().extend({
  type: z.nativeEnum(DeviceType).optional(),
  status: z.nativeEnum(DeviceStatus).optional(),
});

function toData(body: Partial<z.infer<typeof deviceBody>>) {
  return {
    ...body,
    // MAC 은 한 가지 표기로 맞춰서 저장해야 비교와 유일성 검사가 정확하다.
    ...(body.mac !== undefined && { mac: body.mac ? asBadRequest(() => normalizeMac(body.mac!)) : null }),
  };
}

// UNIQUE·FK 제약 위반을 읽기 쉬운 오류로 바꾼다.
function dbError(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") throw conflict("같은 이름, 같은 MAC 또는 같은 자산번호의 장비가 이미 있습니다");
    if (e.code === "P2003") throw notFound("없는 부서입니다");
    if (e.code === "P2025") throw notFound("없는 장비입니다");
  }
  throw e;
}

const include = { department: true, allocations: { orderBy: { ipInt: "asc" as const }, include: { subnet: true } } };

router.get("/devices", async (_req, res) => {
  res.json(await prisma.device.findMany({ orderBy: { id: "asc" }, include }));
});

// ---------- CSV 내보내기 / 가져오기 ----------
// 주의: "/devices/:id" 보다 먼저 등록해야 "export.csv" 가 id 로 읽히지 않는다.
router.get("/devices/export.csv", async (_req, res) => {
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", 'attachment; filename="ip-ledger.csv"');
  res.send(await exportDevicesCsv());
});

router.post("/devices/import", async (req, res) => {
  const body = z.object({ csv: z.string().max(500_000), dryRun: z.boolean().default(true) }).parse(req.body);
  const result = await importDevicesCsv(body.csv, body.dryRun);
  if (result.created > 0) await audit(req, "CSV 가져오기", "device", null, `CSV 로 장비 ${result.created}대를 등록`);
  res.status(result.created > 0 ? 201 : 200).json(result);
});

// 장비 상세: 기본 정보 + IP 마다 최근 스캔 결과 + 장애 이력 + 변경 이력
router.get("/devices/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const device = await prisma.device.findUnique({ where: { id }, include });
  if (!device) throw notFound("없는 장비입니다");

  const ips = device.allocations.map((a) => a.ip);
  const [scanResults, incidents, auditLogs] = await Promise.all([
    prisma.scanResult.findMany({
      where: { ip: { in: ips } },
      orderBy: { id: "desc" },
      take: 30,
      include: { scanRun: { select: { id: true, finishedAt: true } } },
    }),
    prisma.incident.findMany({ where: { deviceId: id }, orderBy: { occurredAt: "desc" }, include: { actions: true } }),
    prisma.auditLog.findMany({ where: { entity: "device", entityId: id }, orderBy: { id: "desc" }, take: 50 }),
  ]);

  // 마지막으로 응답한 시각 (한 번도 응답한 적이 없으면 null)
  const lastSeen = scanResults.find((r) => r.pingOk || r.arpOk);
  res.json({
    ...device,
    macIsLocal: device.mac ? isLocallyAdministeredMac(device.mac) : null,
    lastSeenAt: lastSeen?.scanRun.finishedAt ?? null,
    scanResults,
    incidents,
    auditLogs,
  });
});

router.post("/devices", async (req, res) => {
  const body = deviceBody.parse(req.body);
  const device = await prisma.device.create({ data: toData(body) as Prisma.DeviceUncheckedCreateInput, include }).catch(dbError);
  await audit(req, "장비 등록", "device", device.id, `${device.name} 등록`);
  res.status(201).json(device);
});

const FIELD_LABEL: Record<string, string> = {
  name: "이름", type: "종류", status: "상태", mac: "MAC", owner: "사용자", vendor: "제조사", model: "모델",
  location: "위치", assetTag: "자산번호", purchasedAt: "도입일", note: "비고", departmentId: "부서",
};
const show = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : v === null || v === "" ? "(없음)" : String(v));

router.patch("/devices/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const data = toData(devicePatch.parse(req.body));

  const before = await prisma.device.findUnique({ where: { id }, include: { _count: { select: { allocations: true } } } });
  if (!before) throw notFound("없는 장비입니다");
  // 폐기 처리하려면 먼저 IP 를 해제해야 한다. (폐기한 장비가 주소를 계속 쥐고 있지 않도록)
  if (data.status === "RETIRED" && before._count.allocations > 0) {
    throw conflict(`IP 가 ${before._count.allocations}개 할당되어 있습니다. 먼저 IP 를 해제한 뒤 폐기 처리하세요`);
  }

  const device = await prisma.device.update({ where: { id }, data: data as Prisma.DeviceUncheckedUpdateInput, include }).catch(dbError);

  // 무엇이 무엇에서 무엇으로 바뀌었는지 이력에 남긴다.
  const changes = Object.keys(data)
    .filter((k) => show(before[k as keyof typeof before]) !== show(device[k as keyof typeof device]))
    .map((k) => `${FIELD_LABEL[k] ?? k}: ${show(before[k as keyof typeof before])} → ${show(device[k as keyof typeof device])}`);
  if (changes.length > 0) await audit(req, "장비 수정", "device", id, `${device.name} 수정 (${changes.join(", ")})`);
  res.json(device);
});

// 장비를 지우면 그 장비의 IP 할당도 함께 해제된다(스키마의 onDelete: Cascade).
// 스캔이 자동으로 부르는 일은 없고, 담당자가 화면에서 직접 눌러야만 실행된다.
router.delete("/devices/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const device = await prisma.device.delete({ where: { id }, include: { allocations: true } }).catch(dbError);
  const ips = device.allocations.map((a) => a.ip).join(", ");
  await audit(req, "장비 삭제", "device", id, `${device.name} 삭제${ips ? ` (해제된 IP: ${ips})` : ""}`);
  res.status(204).end();
});

// ---------- IP 할당 ----------
// ip 를 생략하면 서브넷에서 비어 있는 가장 낮은 주소를 자동으로 준다.
router.post("/devices/:id/allocations", async (req, res) => {
  const id = idParam(req.params.id);
  const body = z.object({ subnetId: z.number().int(), ip: z.string().trim().optional() }).parse(req.body);
  const allocation = await allocateIp(id, body.subnetId, body.ip || undefined);
  await audit(req, "IP 할당", "device", id, `${allocation.ip} 할당 (${body.ip ? "직접 지정" : "자동"})`);
  res.status(201).json(allocation);
});

router.delete("/allocations/:id", async (req, res) => {
  const allocation = await prisma.ipAllocation.delete({ where: { id: idParam(req.params.id) } }).catch(() => {
    throw notFound("없는 할당입니다");
  });
  await audit(req, "IP 해제", "device", allocation.deviceId, `${allocation.ip} 해제`);
  res.status(204).end();
});
