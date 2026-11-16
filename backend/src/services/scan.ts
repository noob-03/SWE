// 스캔 한 번의 흐름: 범위 확인 -> 스캐너 호출 -> 대장과 대조 -> 결과 저장.
// 이 과정은 대장(IpAllocation, Device)을 읽기만 하고 절대 고치지 않는다.
import { prisma } from "../db.js";
import { forbidden, notFound } from "../errors.js";
import { type LedgerEntry, reconcile, summarize } from "../lib/reconcile.js";
import { ipToInt } from "../lib/ip.js";
import { ScanScopeError, findAllowedSubnet } from "../lib/scanScope.js";
import { type ScanFn, callScanner } from "./scannerClient.js";

// subnetId 또는 cidr 로 스캔 대상을 정한다. 어느 쪽이든 대장에 등록된 서브넷이어야 한다.
export async function resolveScanTarget(target: { subnetId?: number; cidr?: string }) {
  if (target.subnetId !== undefined) {
    const subnet = await prisma.subnet.findUnique({ where: { id: target.subnetId } });
    if (!subnet) throw notFound("없는 서브넷입니다");
    return subnet;
  }
  try {
    return findAllowedSubnet(target.cidr ?? "", await prisma.subnet.findMany());
  } catch (e) {
    if (e instanceof ScanScopeError) throw forbidden(e.message);
    throw e;
  }
}

// scanFn 을 바꿔 끼울 수 있게 해서, 테스트에서는 가짜 스캐너로 시험한다.
export async function runScan(subnetId: number, scanFn: ScanFn = callScanner) {
  const subnet = await prisma.subnet.findUnique({ where: { id: subnetId } });
  if (!subnet) throw notFound("없는 서브넷입니다");

  const run = await prisma.scanRun.create({ data: { subnetId } });
  try {
    const reply = await scanFn(`${subnet.network}/${subnet.prefix}`);

    // 스캐너가 범위 밖 주소를 돌려주더라도 저장하지 않는다.
    const observations = reply.hosts.filter((h) => {
      const n = ipToInt(h.ip);
      return n > subnet.networkInt && n < subnet.broadcastInt;
    });

    const allocations = await prisma.ipAllocation.findMany({ where: { subnetId }, include: { device: true } });
    const ledger: LedgerEntry[] = allocations.map((a) => ({
      ip: a.ip,
      deviceId: a.deviceId,
      deviceName: a.device.name,
      mac: a.device.mac,
    }));

    const rows = reconcile(ledger, observations);
    const counts = summarize(rows);

    await prisma.$transaction([
      prisma.scanResult.createMany({ data: rows.map((r) => ({ ...r, ipInt: ipToInt(r.ip), scanRunId: run.id })) }),
      prisma.scanRun.update({
        where: { id: run.id },
        data: {
          status: "DONE",
          finishedAt: new Date(),
          hostsScanned: reply.hostsScanned,
          okCount: counts.OK,
          noResponseCount: counts.NO_RESPONSE,
          unregisteredCount: counts.UNREGISTERED,
          macMismatchCount: counts.MAC_MISMATCH,
        },
      }),
    ]);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    await prisma.scanRun.update({
      where: { id: run.id },
      data: { status: "FAILED", finishedAt: new Date(), error: message.slice(0, 300) },
    });
  }
  return getScan(run.id);
}

export async function getScan(id: number) {
  const run = await prisma.scanRun.findUnique({
    where: { id },
    include: { subnet: true, results: { orderBy: { ipInt: "asc" } } },
  });
  if (!run) throw notFound("없는 스캔입니다");

  // '응답 없음'인 주소는 "몇 번째 연속인지"와 "마지막으로 응답한 때"를 붙여 준다.
  // 한 번 응답이 없는 것과 한 달째 응답이 없는 것은 담당자가 다르게 판단해야 하기 때문이다.
  const silentIps = run.results.filter((r) => r.verdict === "NO_RESPONSE").map((r) => r.ip);
  const past = await prisma.scanResult.findMany({
    where: { ip: { in: silentIps }, scanRun: { subnetId: run.subnetId, status: "DONE", id: { lte: run.id } } },
    orderBy: { scanRunId: "desc" }, // 최근 것부터
    select: { ip: true, verdict: true, scanRun: { select: { finishedAt: true } } },
  });

  const results = run.results.map((r) => {
    if (r.verdict !== "NO_RESPONSE") return { ...r, noResponseStreak: 0, lastSeenAt: null as Date | null };
    const history = past.filter((p) => p.ip === r.ip);
    const firstAlive = history.findIndex((p) => p.verdict !== "NO_RESPONSE");
    return {
      ...r,
      noResponseStreak: firstAlive === -1 ? history.length : firstAlive,
      lastSeenAt: firstAlive === -1 ? null : history[firstAlive].scanRun.finishedAt,
    };
  });
  return { ...run, results };
}
