// 서브넷 등록. 이미 등록된 서브넷과 겹치는 범위는 받지 않는다.
import type { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { asBadRequest, badRequest, conflict } from "../errors.js";
import { type Cidr, intToIp, overlaps, parseCidr } from "../lib/ip.js";

export interface NewSubnet {
  departmentId: number;
  name: string;
  cidr: string;
  note?: string;
}

// 트랜잭션 안에서 쓰는 버전 (VLSM 설계를 한꺼번에 적용할 때도 같이 쓴다)
export async function createSubnetTx(tx: Prisma.TransactionClient, input: NewSubnet) {
  const cidr: Cidr = asBadRequest(() => parseCidr(input.cidr));
  if (cidr.prefix > 30) throw badRequest("/30 보다 작은 서브넷은 등록할 수 없습니다");
  if (cidr.prefix < 16) throw badRequest("/16 보다 큰 서브넷은 등록할 수 없습니다");

  // 겹침 검사: 두 범위가 겹친다 = 서로의 시작이 상대의 끝보다 앞에 있다
  const clash = await tx.subnet.findFirst({
    where: { networkInt: { lte: cidr.broadcast }, broadcastInt: { gte: cidr.network } },
  });
  if (clash && overlaps(cidr, { network: clash.networkInt, broadcast: clash.broadcastInt, prefix: clash.prefix })) {
    throw conflict(`이미 등록된 서브넷 ${clash.network}/${clash.prefix}(${clash.name})과 겹칩니다`);
  }

  return tx.subnet.create({
    data: {
      departmentId: input.departmentId,
      name: input.name,
      network: intToIp(cidr.network),
      prefix: cidr.prefix,
      networkInt: cidr.network,
      broadcastInt: cidr.broadcast,
      note: input.note,
    },
  });
}

export function createSubnet(input: NewSubnet) {
  // Serializable: 동시에 두 요청이 "겹치는 것 없음"을 확인하고 둘 다 넣는 일을 막는다.
  return prisma.$transaction((tx) => createSubnetTx(tx, input), { isolationLevel: "Serializable" });
}
