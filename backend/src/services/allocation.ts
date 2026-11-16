// IP 할당. 이 프로젝트의 성공 기준 "IP 중복 할당 0건"을 지키는 곳이다.
//
// 중복을 막는 장치는 두 겹이다.
//   1) 트랜잭션 + 행 잠금: 같은 서브넷에 대한 할당은 한 번에 하나씩만 진행된다.
//      (SELECT ... FOR UPDATE 로 서브넷 행을 잡으면 다른 할당은 앞의 것이 끝날 때까지 기다린다)
//   2) DB 유일성 제약: IpAllocation.ip 가 UNIQUE 라서, 코드에 실수가 있어도 DB 가 거부한다.
import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { asBadRequest, badRequest, conflict, notFound } from "../errors.js";
import { intToIp, ipToInt, usableRange } from "../lib/ip.js";

// 트랜잭션 안에서 쓰는 본체. 다른 작업(예: 미등록 장비 등록)과 한 트랜잭션으로 묶을 때 직접 부른다.
export async function allocateIpTx(tx: Prisma.TransactionClient, deviceId: number, subnetId: number, requestedIp?: string) {
  // 1) 서브넷 행을 잠근다.
  const locked = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM Subnet WHERE id = ${subnetId} FOR UPDATE`;
  if (locked.length === 0) throw notFound("없는 서브넷입니다");

  const subnet = await tx.subnet.findUniqueOrThrow({ where: { id: subnetId } });
  const device = await tx.device.findUnique({ where: { id: deviceId } });
  if (!device) throw notFound("없는 장비입니다");
  if (device.status === "RETIRED") throw conflict(`${device.name} 은(는) 폐기한 장비라 IP 를 줄 수 없습니다`);

  const range = usableRange({ network: subnet.networkInt, broadcast: subnet.broadcastInt, prefix: subnet.prefix });

  let ipInt: number;
  if (requestedIp) {
    // 사용자가 주소를 지정한 경우: 이 서브넷의 호스트 주소인지만 확인한다.
    ipInt = asBadRequest(() => ipToInt(requestedIp));
    if (ipInt < range.first || ipInt > range.last) {
      throw badRequest(
        `${requestedIp} 은(는) ${subnet.network}/${subnet.prefix} 에서 장비에 줄 수 있는 주소가 아닙니다 ` +
          `(${intToIp(range.first)} ~ ${intToIp(range.last)})`,
      );
    }
  } else {
    // 자동 할당: 비어 있는 가장 낮은 주소를 고른다.
    const taken = new Set((await tx.ipAllocation.findMany({ where: { subnetId }, select: { ipInt: true } })).map((a) => a.ipInt));

    // 대장에는 비어 있어도 마지막 스캔에서 누군가 응답한 주소(미등록 장비)는 피한다.
    const lastScan = await tx.scanRun.findFirst({ where: { subnetId, status: "DONE" }, orderBy: { id: "desc" } });
    if (lastScan) {
      const alive = await tx.scanResult.findMany({
        where: { scanRunId: lastScan.id, verdict: "UNREGISTERED" },
        select: { ipInt: true },
      });
      for (const r of alive) taken.add(r.ipInt);
    }

    let free: number | null = null;
    for (let n = range.first; n <= range.last; n++) {
      if (!taken.has(n)) {
        free = n;
        break;
      }
    }
    if (free === null) throw conflict(`${subnet.network}/${subnet.prefix} 에 남은 주소가 없습니다`);
    ipInt = free;
  }

  // 2) 넣는다. 이미 있는 IP 면 UNIQUE 제약 위반(P2002)이 난다.
  return tx.ipAllocation.create({ data: { ip: intToIp(ipInt), ipInt, subnetId, deviceId } });
}

export async function allocateIp(deviceId: number, subnetId: number, requestedIp?: string) {
  try {
    return await prisma.$transaction((tx) => allocateIpTx(tx, deviceId, subnetId, requestedIp));
  } catch (e) {
    throw toAllocationError(e, requestedIp);
  }
}

// UNIQUE 제약 위반(P2002)을 읽기 쉬운 409 오류로 바꾼다.
export function toAllocationError(e: unknown, requestedIp?: string) {
  if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
    return conflict(`${requestedIp ?? "해당 IP"} 은(는) 이미 다른 장비에 할당되어 있습니다`);
  }
  return e;
}
