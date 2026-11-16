import { Router } from "express";
import { prisma } from "../db.js";
import { usableRange } from "../lib/ip.js";

export const router = Router();

// 첫 화면용 요약: 서브넷별 사용량과 마지막 스캔의 대조 결과
router.get("/dashboard", async (_req, res) => {
  const [subnets, deviceCount, openIncidents, byType, byStatus, recentIncidents, recentChanges] = await Promise.all([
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
    prisma.device.groupBy({ by: ["type"], _count: true }),
    prisma.device.groupBy({ by: ["status"], _count: true }),
    prisma.incident.findMany({ orderBy: { occurredAt: "desc" }, take: 5, include: { device: { select: { name: true } } } }),
    prisma.auditLog.findMany({ where: { entity: { not: "scan" } }, orderBy: { id: "desc" }, take: 8 }),
  ]);

  res.json({
    deviceCount,
    openIncidents,
    devicesByType: byType.map((g) => ({ type: g.type, count: g._count })),
    devicesByStatus: byStatus.map((g) => ({ status: g.status, count: g._count })),
    recentIncidents,
    recentChanges,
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
