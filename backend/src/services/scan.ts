// 스캔 한 번의 흐름: 범위 확인 -> 스캐너 호출 -> 대장과 대조 -> 결과 저장.
// 이 과정은 대장(IpAllocation, Device)을 읽기만 하고 절대 고치지 않는다.
import { prisma } from "../db.js";
import { conflict, forbidden, notFound } from "../errors.js";
import { type LedgerEntry, reconcile, summarize } from "../lib/reconcile.js";
import { ipToInt, normalizeMac } from "../lib/ip.js";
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

  // 같은 서브넷을 동시에 두 번 스캔하지 않는다(단추 연타나 여러 창에서의 요청으로 스캔이 쌓이는 것을 막는다).
  // "진행 중인 스캔이 있는지 확인"과 "새 스캔 기록 만들기"를 서브넷 행 잠금 안에서 해야 둘 사이에 끼어들 틈이 없다.
  const run = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM Subnet WHERE id = ${subnetId} FOR UPDATE`;
    const running = await tx.scanRun.findFirst({ where: { subnetId, status: "RUNNING" } });
    if (running) throw conflict(`${subnet.name} 은(는) 이미 스캔 중입니다. 끝난 뒤 다시 시도하세요`);
    return tx.scanRun.create({ data: { subnetId } });
  });
  try {
    const reply = await scanFn(`${subnet.network}/${subnet.prefix}`);

    // 스캐너가 범위 밖 주소를 돌려주더라도 저장하지 않는다.
    // MAC 은 대장과 같은 표기로 맞춘다(표기만 달라서 "불일치"로 나오는 일을 막는다). 형식이 틀리면 모르는 것으로 둔다.
    const observations = reply.hosts
      .filter((h) => {
        const n = ipToInt(h.ip);
        return n > subnet.networkInt && n < subnet.broadcastInt;
      })
      .map((h) => ({ ip: h.ip, pingOk: h.pingOk === true, arpOk: h.arpOk === true, mac: safeMac(h.mac) }));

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

// 서버가 스캔 도중에 꺼지면 RUNNING 인 기록이 남아 그 서브넷을 영영 스캔할 수 없게 된다.
// 그래서 서버를 켤 때, 오래된(기본 5분) RUNNING 기록을 실패로 정리한다.
export async function failStaleScans(olderThanMs = 5 * 60_000) {
  const { count } = await prisma.scanRun.updateMany({
    where: { status: "RUNNING", startedAt: { lt: new Date(Date.now() - olderThanMs) } },
    data: { status: "FAILED", finishedAt: new Date(), error: "서버가 스캔 도중에 중단되어 결과를 받지 못했습니다" },
  });
  return count;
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
  return { ...run, results, changes: await changesSincePrevious(run) };
}

// 바로 앞 스캔과 비교해 달라진 주소만 뽑는다: 새로 나타남, 판정이 바뀜, 실제 MAC 이 바뀜.
// 사라진 주소(앞에서는 응답, 지금은 결과에 없음)는 대장에 없던 장비가 꺼진 경우다.
async function changesSincePrevious(run: { id: number; subnetId: number; status: string; results: { ip: string; ipInt: number; verdict: string; observedMac: string | null }[] }) {
  if (run.status !== "DONE") return null;
  const previous = await prisma.scanRun.findFirst({
    where: { subnetId: run.subnetId, status: "DONE", id: { lt: run.id } },
    orderBy: { id: "desc" },
    include: { results: true },
  });
  if (!previous) return null; // 비교할 앞 스캔이 없다

  const before = new Map(previous.results.map((r) => [r.ip, r]));
  const now = new Map(run.results.map((r) => [r.ip, r]));
  const items: { ip: string; ipInt: number; kind: "APPEARED" | "DISAPPEARED" | "VERDICT_CHANGED" | "MAC_CHANGED"; before: string | null; after: string | null }[] = [];

  for (const r of run.results) {
    const b = before.get(r.ip);
    if (!b) items.push({ ip: r.ip, ipInt: r.ipInt, kind: "APPEARED", before: null, after: r.verdict });
    else if (b.verdict !== r.verdict) items.push({ ip: r.ip, ipInt: r.ipInt, kind: "VERDICT_CHANGED", before: b.verdict, after: r.verdict });
    else if (b.observedMac && r.observedMac && b.observedMac !== r.observedMac) items.push({ ip: r.ip, ipInt: r.ipInt, kind: "MAC_CHANGED", before: b.observedMac, after: r.observedMac });
  }
  for (const b of previous.results) {
    if (!now.has(b.ip)) items.push({ ip: b.ip, ipInt: b.ipInt, kind: "DISAPPEARED", before: b.verdict, after: null });
  }
  items.sort((a, b) => a.ipInt - b.ipInt);
  return { previousScanId: previous.id, previousFinishedAt: previous.finishedAt, items };
}

function safeMac(mac: unknown): string | null {
  try {
    return typeof mac === "string" ? normalizeMac(mac) : null;
  } catch {
    return null;
  }
}
