import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db.js";
import { asBadRequest, conflict, idParam, notFound } from "../errors.js";
import { intToIp } from "../lib/ip.js";
import { describeSubnet, planVlsm } from "../lib/vlsm.js";
import { createSubnet, createSubnetTx } from "../services/subnets.js";

export const router = Router();

// ---------- 부서 ----------
router.get("/departments", async (_req, res) => {
  res.json(await prisma.department.findMany({ orderBy: { id: "asc" } }));
});

router.post("/departments", async (req, res) => {
  const body = z.object({ name: z.string().trim().min(1).max(50) }).parse(req.body);
  const exists = await prisma.department.findUnique({ where: { name: body.name } });
  if (exists) throw conflict(`이미 있는 부서입니다: ${body.name}`);
  res.status(201).json(await prisma.department.create({ data: body }));
});

// ---------- 서브넷 ----------
type SubnetRow = { networkInt: number; broadcastInt: number; prefix: number };
const details = (s: SubnetRow) => describeSubnet({ network: s.networkInt, broadcast: s.broadcastInt, prefix: s.prefix });

router.get("/subnets", async (_req, res) => {
  const subnets = await prisma.subnet.findMany({
    orderBy: { networkInt: "asc" },
    include: { department: true, _count: { select: { allocations: true } } },
  });
  res.json(subnets.map((s) => ({ ...s, ...details(s), allocated: s._count.allocations })));
});

router.post("/subnets", async (req, res) => {
  const body = z
    .object({
      departmentId: z.number().int(),
      name: z.string().trim().min(1).max(50),
      cidr: z.string(),
      note: z.string().max(200).optional(),
    })
    .parse(req.body);
  if (!(await prisma.department.findUnique({ where: { id: body.departmentId } }))) throw notFound("없는 부서입니다");
  res.status(201).json(await createSubnet(body));
});

// 서브넷 상세: 호스트 주소를 하나씩 늘어놓고, 대장의 할당과 마지막 스캔 결과를 붙인다.
router.get("/subnets/:id", async (req, res) => {
  const subnet = await prisma.subnet.findUnique({
    where: { id: idParam(req.params.id) },
    include: { department: true, allocations: { include: { device: true } } },
  });
  if (!subnet) throw notFound("없는 서브넷입니다");

  const lastScan = await prisma.scanRun.findFirst({
    where: { subnetId: subnet.id, status: "DONE" },
    orderBy: { id: "desc" },
    include: { results: true },
  });
  const allocationByIp = new Map(subnet.allocations.map((a) => [a.ipInt, a]));
  const scanByIp = new Map((lastScan?.results ?? []).map((r) => [r.ipInt, r]));

  const addresses = [];
  for (let n = subnet.networkInt + 1; n < subnet.broadcastInt; n++) {
    const a = allocationByIp.get(n);
    const s = scanByIp.get(n);
    addresses.push({
      ip: intToIp(n),
      allocationId: a?.id ?? null,
      device: a ? { id: a.device.id, name: a.device.name, type: a.device.type, mac: a.device.mac } : null,
      verdict: s?.verdict ?? null,
    });
  }
  const { allocations: _unused, ...rest } = subnet;
  res.json({ ...rest, ...details(subnet), lastScanAt: lastScan?.finishedAt ?? null, addresses });
});

router.delete("/subnets/:id", async (req, res) => {
  const id = idParam(req.params.id);
  const count = await prisma.ipAllocation.count({ where: { subnetId: id } });
  if (count > 0) throw conflict(`할당된 IP 가 ${count}개 있어 지울 수 없습니다. 먼저 할당을 해제하세요`);
  await prisma.subnet.delete({ where: { id } }).catch(() => {
    throw notFound("없는 서브넷입니다");
  });
  res.status(204).end();
});

// ---------- VLSM 설계 ----------
const vlsmBody = z.object({
  base: z.string(),
  departments: z.array(z.object({ name: z.string().trim().max(50), hosts: z.number().int() })),
});

// 계산만 한다(저장하지 않음). 화면에서 미리 보기로 쓴다.
router.post("/vlsm/plan", (req, res) => {
  const body = vlsmBody.parse(req.body);
  res.json(asBadRequest(() => planVlsm(body.base, body.departments)));
});

// 설계를 대장에 적용한다: 부서(없으면 만든다)와 서브넷을 한 트랜잭션으로 넣는다.
// 하나라도 실패하면(예: 기존 서브넷과 겹침) 전부 취소된다.
router.post("/vlsm/apply", async (req, res) => {
  const body = vlsmBody.parse(req.body);
  const plan = asBadRequest(() => planVlsm(body.base, body.departments));
  const created = await prisma.$transaction(
    async (tx) => {
      const out = [];
      for (const s of plan.subnets) {
        const dept = await tx.department.upsert({ where: { name: s.name }, update: {}, create: { name: s.name } });
        out.push(await createSubnetTx(tx, { departmentId: dept.id, name: `${s.name}망`, cidr: s.cidr }));
      }
      return out;
    },
    { isolationLevel: "Serializable" },
  );
  res.status(201).json({ plan, created });
});
