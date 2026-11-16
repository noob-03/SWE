import { DeviceType, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { audit } from "../audit.js";
import { prisma } from "../db.js";
import { badRequest, conflict, idParam, notFound } from "../errors.js";
import { allocateIpTx } from "../services/allocation.js";
import { toCsv } from "../lib/csv.js";
import { ipToInt } from "../lib/ip.js";
import { getScan, resolveScanTarget, runScan } from "../services/scan.js";

export const router = Router();

// 스캔 실행. { subnetId } 또는 { cidr } 를 받는다.
// cidr 로 요청해도 대장에 등록된 서브넷과 정확히 같지 않으면 403 으로 거부한다.
router.post("/scans", async (req, res) => {
  const body = z.object({ subnetId: z.number().int().optional(), cidr: z.string().optional() }).parse(req.body);
  if (body.subnetId === undefined && body.cidr === undefined) throw badRequest("subnetId 또는 cidr 가 필요합니다");
  const subnet = await resolveScanTarget(body);
  const run = await runScan(subnet.id);
  await audit(req, "스캔", "scan", run.id, `${subnet.name} ${subnet.network}/${subnet.prefix} 스캔 (${run.status})`);
  res.status(201).json(run);
});

// 전체 스캔: 대장에 등록된 서브넷을 하나씩 차례로 스캔한다.
// 한꺼번에 돌리지 않는 이유: 스캐너에 부담을 주지 않고, 망에 패킷을 몰아 보내지 않기 위해서다.
router.post("/scans/all", async (req, res) => {
  const subnets = await prisma.subnet.findMany({ orderBy: { networkInt: "asc" } });
  if (subnets.length === 0) throw badRequest("스캔할 서브넷이 없습니다");
  const runs = [];
  for (const subnet of subnets) runs.push(await runScan(subnet.id));
  await audit(req, "스캔", "scan", null, `전체 스캔 (서브넷 ${subnets.length}개)`);
  res.status(201).json(runs);
});

router.get("/scans", async (req, res) => {
  const subnetId = req.query.subnetId ? idParam(req.query.subnetId) : undefined;
  res.json(
    await prisma.scanRun.findMany({
      where: { subnetId },
      orderBy: { id: "desc" },
      take: 50,
      include: { subnet: true },
    }),
  );
});

router.get("/scans/:id", async (req, res) => {
  res.json(await getScan(idParam(req.params.id)));
});

// 스캔 한 번의 대조 결과를 CSV 로 내려받는다(보고·보관용).
router.get("/scans/:id/export.csv", async (req, res) => {
  const scan = await getScan(idParam(req.params.id));
  const LABEL = { OK: "정상", NO_RESPONSE: "응답 없음", UNREGISTERED: "미등록", MAC_MISMATCH: "MAC 불일치" };
  const rows = scan.results.map((r) => [r.ip, LABEL[r.verdict], r.deviceName, r.pingOk ? "응답" : "없음", r.arpOk ? "응답" : "없음", r.observedMac, r.ledgerMac, r.note]);
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", `attachment; filename="scan-${scan.id}.csv"`);
  res.send(toCsv([["IP", "판정", "장비(대장)", "ping", "ARP", "실제 MAC", "대장의 MAC", "설명"], ...rows]));
});

// 한 IP 의 스캔 이력 (최근 30번)
router.get("/ips/:ip/history", async (req, res) => {
  const ip = req.params.ip;
  try {
    ipToInt(ip);
  } catch {
    throw badRequest(`잘못된 IP 주소: ${ip}`);
  }
  res.json(
    await prisma.scanResult.findMany({
      where: { ip },
      orderBy: { id: "desc" },
      take: 30,
      include: { scanRun: { select: { id: true, finishedAt: true } } },
    }),
  );
});

// ---------- 대조 결과에 대한 후속 조치 ----------
// 아래 두 API 는 스캔이 스스로 부르지 않는다. 담당자가 결과를 보고 단추를 눌렀을 때만 대장을 바꾼다.

async function loadResult(id: number) {
  const result = await prisma.scanResult.findUnique({ where: { id }, include: { scanRun: true } });
  if (!result) throw notFound("없는 스캔 결과입니다");
  return result;
}

// 미등록 장비를 대장에 등록한다: 스캔에서 본 MAC 으로 장비를 만들고 그 IP 를 할당한다.
router.post("/scan-results/:id/register", async (req, res) => {
  const body = z
    .object({ name: z.string().trim().min(1).max(50), type: z.nativeEnum(DeviceType).default("PC"), owner: z.string().trim().max(50).optional() })
    .parse(req.body);
  const result = await loadResult(idParam(req.params.id));
  if (result.verdict !== "UNREGISTERED") throw badRequest("미등록 판정인 결과만 등록할 수 있습니다");

  const subnet = await prisma.subnet.findUniqueOrThrow({ where: { id: result.scanRun.subnetId } });
  // 장비 만들기와 IP 할당을 한 트랜잭션으로 묶는다. IP 를 못 주면 장비도 만들어지지 않는다.
  let deviceId: number;
  try {
    deviceId = await prisma.$transaction(async (tx) => {
      const device = await tx.device.create({
        data: {
          name: body.name,
          type: body.type,
          owner: body.owner || null,
          mac: result.observedMac,
          departmentId: subnet.departmentId,
          note: "스캔에서 발견해 등록",
        },
      });
      await allocateIpTx(tx, device.id, subnet.id, result.ip);
      return device.id;
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw conflict("같은 이름·MAC 의 장비가 이미 있거나, 그 IP 가 이미 다른 장비에 할당되어 있습니다");
    }
    throw e;
  }
  await audit(req, "미등록 장비 등록", "device", deviceId, `${body.name} 등록, ${result.ip} 할당 (스캔 #${result.scanRunId} 에서 발견, MAC ${result.observedMac ?? "모름"})`);
  res.status(201).json({ deviceId });
});

// MAC 불일치를 "실제 MAC 이 맞다"로 정리한다: 대장의 MAC 을 스캔에서 본 값으로 바꾼다.
router.post("/scan-results/:id/accept-mac", async (req, res) => {
  const result = await loadResult(idParam(req.params.id));
  if (result.verdict !== "MAC_MISMATCH" || !result.deviceId || !result.observedMac) {
    throw badRequest("MAC 불일치 판정인 결과만 처리할 수 있습니다");
  }
  const device = await prisma.device.findUnique({ where: { id: result.deviceId } });
  if (!device) throw notFound("그 장비는 이미 대장에서 지워졌습니다");
  // 스캔한 뒤에 누가 대장을 고쳤다면, 옛 스캔 결과로 덮어쓰지 않는다.
  if (device.mac !== result.ledgerMac) throw conflict("스캔한 뒤에 대장의 MAC 이 바뀌었습니다. 다시 스캔해 주세요");

  await prisma.device.update({ where: { id: device.id }, data: { mac: result.observedMac } }).catch((e) => {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      throw conflict(`${result.observedMac} 은(는) 이미 다른 장비의 MAC 으로 적혀 있습니다`);
    }
    throw e;
  });
  await audit(req, "MAC 수정", "device", device.id, `${device.name} 의 MAC: ${result.ledgerMac} → ${result.observedMac} (스캔 #${result.scanRunId} 결과 반영)`);
  res.json({ deviceId: device.id });
});
