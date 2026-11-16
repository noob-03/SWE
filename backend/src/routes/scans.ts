import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { badRequest, idParam } from "../errors.js";
import { getScan, resolveScanTarget, runScan } from "../services/scan.js";

export const router = Router();

// 스캔 실행. { subnetId } 또는 { cidr } 를 받는다.
// cidr 로 요청해도 대장에 등록된 서브넷과 정확히 같지 않으면 403 으로 거부한다.
router.post("/scans", async (req, res) => {
  const body = z.object({ subnetId: z.number().int().optional(), cidr: z.string().optional() }).parse(req.body);
  if (body.subnetId === undefined && body.cidr === undefined) throw badRequest("subnetId 또는 cidr 가 필요합니다");
  const subnet = await resolveScanTarget(body);
  res.status(201).json(await runScan(subnet.id));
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
