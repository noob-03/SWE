import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";

export const router = Router();

// 변경 이력 조회. 최근 것부터, 종류(entity)로 거를 수 있다.
router.get("/audit", async (req, res) => {
  const query = z
    .object({ entity: z.enum(["device", "subnet", "incident", "scan"]).optional(), limit: z.coerce.number().int().min(1).max(500).default(200) })
    .parse(req.query);
  res.json(await prisma.auditLog.findMany({ where: { entity: query.entity }, orderBy: { id: "desc" }, take: query.limit }));
});
