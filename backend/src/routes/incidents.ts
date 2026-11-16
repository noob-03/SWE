import { IncidentStatus, Severity } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { audit } from "../audit.js";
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
      severity: z.nativeEnum(Severity).default("MEDIUM"),
      category: z.string().trim().max(30).nullish(),
      description: z.string().trim().optional(),
      deviceId: z.number().int().nullish(),
      ip: z.string().trim().nullish(),
      occurredAt: z.coerce.date().optional(),
    })
    .parse(req.body);
  if (body.deviceId && !(await prisma.device.findUnique({ where: { id: body.deviceId } }))) throw notFound("없는 장비입니다");
  const ip = body.ip ? asBadRequest(() => intToIp(ipToInt(body.ip!))) : null;
  const incident = await prisma.incident.create({ data: { ...body, category: body.category || null, ip }, include });
  await audit(req, "장애 기록", "incident", incident.id, `장애 기록: ${incident.title}`);
  res.status(201).json(incident);
});

// 장애 통계: 건수, 평균 해결 시간, 분류별·장비별 건수
// 주의: "/incidents/:id" 보다 먼저 등록해야 한다.
router.get("/incidents/stats", async (_req, res) => {
  const all = await prisma.incident.findMany({ include: { device: { select: { name: true } } } });
  const resolved = all.filter((i) => i.resolvedAt);
  const hours = resolved.map((i) => (i.resolvedAt!.getTime() - i.occurredAt.getTime()) / 3_600_000);
  const countBy = (key: (i: (typeof all)[number]) => string | null | undefined) => {
    const counts = new Map<string, number>();
    for (const i of all) {
      const k = key(i);
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
  };
  res.json({
    total: all.length,
    open: all.length - resolved.length,
    resolved: resolved.length,
    avgResolveHours: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null,
    byCategory: countBy((i) => i.category ?? "미분류"),
    bySeverity: countBy((i) => i.severity),
    byDevice: countBy((i) => i.device?.name).slice(0, 5),
  });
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
  await audit(req, body.resolve ? "장애 해결" : "조치 추가", "incident", id, body.note);
  res.status(201).json(await prisma.incident.findUnique({ where: { id }, include }));
});

// 장애 수정: 상태(다시 열기·해결)와 제목·심각도·분류·증상을 고친다. 보낸 칸만 바뀐다.
// 장애 기록을 지우는 API 는 일부러 만들지 않았다(이력은 남기는 것이 목적이다).
router.patch("/incidents/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const body = z
    .object({
      status: z.nativeEnum(IncidentStatus).optional(),
      title: z.string().trim().min(1).max(100).optional(),
      severity: z.nativeEnum(Severity).optional(),
      category: z.string().trim().max(30).nullish(),
      description: z.string().trim().nullish(),
    })
    .parse(req.body);
  const before = await prisma.incident.findUnique({ where: { id } });
  if (!before) throw notFound("없는 장애 기록입니다");

  const { status, category, description, ...rest } = body;
  const incident = await prisma.incident.update({
    where: { id },
    data: {
      ...rest,
      ...(category !== undefined && { category: category || null }),
      ...(description !== undefined && { description: description || null }),
      ...(status && status !== before.status && { status, resolvedAt: status === "RESOLVED" ? new Date() : null }),
    },
    include,
  });
  const action = status && status !== before.status ? (status === "OPEN" ? "장애 다시 열기" : "장애 해결") : "장애 수정";
  await audit(req, action, "incident", id, incident.title);
  res.json(incident);
});
