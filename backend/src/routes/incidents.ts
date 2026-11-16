import { IncidentStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { asBadRequest, idParam, notFound } from "../errors.js";
import { intToIp, ipToInt } from "../lib/ip.js";

export const router = Router();

const include = { device: true, actions: { orderBy: { createdAt: "asc" as const } } };

router.get("/incidents", async (req, res) => {
  const query = z
    .object({ status: z.nativeEnum(IncidentStatus).optional(), deviceId: z.coerce.number().int().optional() })
    .parse(req.query);
  res.json(await prisma.incident.findMany({ where: query, orderBy: { occurredAt: "desc" }, include }));
});

router.post("/incidents", async (req, res) => {
  const body = z
    .object({
      title: z.string().trim().min(1).max(100),
      description: z.string().trim().optional(),
      deviceId: z.number().int().nullish(),
      ip: z.string().trim().nullish(),
      occurredAt: z.coerce.date().optional(),
    })
    .parse(req.body);
  if (body.deviceId && !(await prisma.device.findUnique({ where: { id: body.deviceId } }))) throw notFound("없는 장비입니다");
  const ip = body.ip ? asBadRequest(() => intToIp(ipToInt(body.ip!))) : null;
  res.status(201).json(await prisma.incident.create({ data: { ...body, ip }, include }));
});

router.get("/incidents/:id", async (req, res) => {
  const incident = await prisma.incident.findUnique({ where: { id: idParam(req.params.id) }, include });
  if (!incident) throw notFound("없는 장애 기록입니다");
  res.json(incident);
});

// 조치 기록 추가. resolve: true 면 조치를 남기면서 장애를 '해결'로 바꾼다.
// 조치와 상태 변경은 한 트랜잭션이라 둘 중 하나만 되는 일은 없다.
router.post("/incidents/:id/actions", async (req, res) => {
  const id = idParam(req.params.id);
  const body = z
    .object({ note: z.string().trim().min(1), actor: z.string().trim().max(50).optional(), resolve: z.boolean().default(false) })
    .parse(req.body);
  if (!(await prisma.incident.findUnique({ where: { id } }))) throw notFound("없는 장애 기록입니다");

  await prisma.$transaction(async (tx) => {
    await tx.incidentAction.create({ data: { incidentId: id, note: body.note, actor: body.actor || null } });
    if (body.resolve) await tx.incident.update({ where: { id }, data: { status: "RESOLVED", resolvedAt: new Date() } });
  });
  res.status(201).json(await prisma.incident.findUnique({ where: { id }, include }));
});

// 해결한 장애를 다시 여는 경우 등
router.patch("/incidents/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const body = z.object({ status: z.nativeEnum(IncidentStatus) }).parse(req.body);
  if (!(await prisma.incident.findUnique({ where: { id } }))) throw notFound("없는 장애 기록입니다");
  res.json(
    await prisma.incident.update({
      where: { id },
      data: { status: body.status, resolvedAt: body.status === "RESOLVED" ? new Date() : null },
      include,
    }),
  );
});
