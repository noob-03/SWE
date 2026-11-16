import { DeviceType, Prisma } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { asBadRequest, conflict, idParam, notFound } from "../errors.js";
import { normalizeMac } from "../lib/ip.js";
import { allocateIp } from "../services/allocation.js";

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
  mac: optionalText(17),
  owner: optionalText(50),
  note: optionalText(200),
  departmentId: z.number().int().nullish(),
});

function toData(body: Partial<z.infer<typeof deviceBody>>) {
  return {
    ...body,
    // MAC 은 한 가지 표기로 맞춰서 저장해야 비교와 유일성 검사가 정확하다.
    ...(body.mac !== undefined && { mac: body.mac ? asBadRequest(() => normalizeMac(body.mac!)) : null }),
  };
}

// name, mac 의 UNIQUE 제약 위반을 읽기 쉬운 오류로 바꾼다.
function uniqueError(e: unknown): never {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") throw conflict("같은 이름 또는 같은 MAC 의 장비가 이미 있습니다");
    if (e.code === "P2003") throw notFound("없는 부서입니다");
    if (e.code === "P2025") throw notFound("없는 장비입니다");
  }
  throw e;
}

const include = { department: true, allocations: { orderBy: { ipInt: "asc" as const }, include: { subnet: true } } };

router.get("/devices", async (_req, res) => {
  res.json(await prisma.device.findMany({ orderBy: { id: "asc" }, include }));
});

router.post("/devices", async (req, res) => {
  const body = deviceBody.parse(req.body);
  const device = await prisma.device.create({ data: toData(body) as Prisma.DeviceUncheckedCreateInput, include }).catch(uniqueError);
  res.status(201).json(device);
});

router.patch("/devices/:id", async (req, res) => {
  const body = deviceBody.partial().parse(req.body);
  const device = await prisma.device
    .update({ where: { id: idParam(req.params.id) }, data: toData(body) as Prisma.DeviceUncheckedUpdateInput, include })
    .catch(uniqueError);
  res.json(device);
});

// 장비를 지우면 그 장비의 IP 할당도 함께 해제된다(스키마의 onDelete: Cascade).
// 스캔이 자동으로 부르는 일은 없고, 담당자가 화면에서 직접 눌러야만 실행된다.
router.delete("/devices/:id", async (req, res) => {
  await prisma.device.delete({ where: { id: idParam(req.params.id) } }).catch(uniqueError);
  res.status(204).end();
});

// ---------- IP 할당 ----------
// ip 를 생략하면 서브넷에서 비어 있는 가장 낮은 주소를 자동으로 준다.
router.post("/devices/:id/allocations", async (req, res) => {
  const body = z.object({ subnetId: z.number().int(), ip: z.string().trim().optional() }).parse(req.body);
  res.status(201).json(await allocateIp(idParam(req.params.id), body.subnetId, body.ip || undefined));
});

router.delete("/allocations/:id", async (req, res) => {
  await prisma.ipAllocation.delete({ where: { id: idParam(req.params.id) } }).catch(() => {
    throw notFound("없는 할당입니다");
  });
  res.status(204).end();
});
