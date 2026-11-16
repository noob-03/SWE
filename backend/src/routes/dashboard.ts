import { Router } from "express";
import { prisma } from "../db.js";
import { usableRange } from "../lib/ip.js";

export const router = Router();

// 첫 화면용 요약: 서브넷별 사용량과 마지막 스캔의 대조 결과
router.get("/dashboard", async (_req, res) => {
  const [subnets, deviceCount, openIncidents] = await Promise.all([
    prisma.subnet.findMany({
      orderBy: { networkInt: "asc" },
      include: {
        department: true,
        _count: { select: { allocations: true } },
        scanRuns: { where: { status: "DONE" }, orderBy: { id: "desc" }, take: 1 },
      },
    }),
    prisma.device.count(),
    prisma.incident.count({ where: { status: "OPEN" } }),
  ]);

  res.json({
    deviceCount,
    openIncidents,
    subnets: subnets.map((s) => ({
      id: s.id,
      name: s.name,
      department: s.department.name,
      cidr: `${s.network}/${s.prefix}`,
      usable: usableRange({ network: s.networkInt, broadcast: s.broadcastInt, prefix: s.prefix }).count,
      allocated: s._count.allocations,
      lastScan: s.scanRuns[0] ?? null,
    })),
  });
});
