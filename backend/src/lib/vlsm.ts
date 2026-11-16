// VLSM(가변 길이 서브넷 마스크) 서브넷 설계.
//
// 방법(교과서 방식):
//   1. 필요한 호스트 수가 큰 부서부터 정렬한다.
//   2. 각 부서에 "호스트 수 + 2(네트워크·브로드캐스트)" 를 담을 수 있는 가장 작은 블록을 준다.
//   3. 블록은 앞에서부터 빈틈없이 이어 붙인다.
// 큰 것부터 놓으면 블록 크기가 2의 거듭제곱이라 정렬(alignment)이 저절로 맞는다.
import { type Cidr, blockSize, formatCidr, intToIp, isPrivate, parseCidr, prefixToMask, rangeToCidrs, toBinary, usableRange } from "./ip.js";

export interface VlsmRequest {
  name: string; // 부서 이름
  hosts: number; // 필요한 장비 수
}

export interface VlsmSubnet {
  name: string;
  hostsRequested: number;
  cidr: string; // "10.10.10.0/26"
  network: string;
  prefix: number;
  mask: string; // "255.255.255.192"
  firstHost: string;
  lastHost: string;
  broadcast: string;
  usableHosts: number;
  spareHosts: number; // 요청한 수를 채우고 남는 호스트 주소
  reason: string; // 이 크기가 된 이유(계산 과정)
}

export interface VlsmPlan {
  base: string;
  subnets: VlsmSubnet[];
  usedAddresses: number;
  freeAddresses: number;
  freeBlocks: string[]; // 아직 아무에게도 주지 않은 범위
}

// 호스트 n 대를 담을 수 있는 가장 긴 프리픽스. 50대 -> /26 (62대), 2대 -> /30
export function prefixForHosts(hosts: number): number {
  if (!Number.isInteger(hosts) || hosts < 1) throw new Error("호스트 수는 1 이상의 정수여야 합니다");
  for (let prefix = 30; prefix >= 0; prefix--) {
    if (blockSize(prefix) - 2 >= hosts) return prefix;
  }
  throw new Error("호스트 수가 너무 큽니다");
}

export function describeSubnet(c: Cidr): Omit<VlsmSubnet, "name" | "hostsRequested" | "spareHosts" | "reason"> {
  const r = usableRange(c);
  return {
    cidr: formatCidr(c),
    network: intToIp(c.network),
    prefix: c.prefix,
    mask: prefixToMask(c.prefix),
    firstHost: intToIp(r.first),
    lastHost: intToIp(r.last),
    broadcast: intToIp(c.broadcast),
    usableHosts: r.count,
  };
}

export function planVlsm(baseCidr: string, requests: VlsmRequest[]): VlsmPlan {
  const base = parseCidr(baseCidr);
  if (requests.length === 0) throw new Error("부서를 하나 이상 입력하세요");

  const names = new Set<string>();
  for (const r of requests) {
    if (!r.name.trim()) throw new Error("부서 이름이 비어 있습니다");
    if (names.has(r.name)) throw new Error(`부서 이름이 겹칩니다: ${r.name}`);
    names.add(r.name);
  }

  // 큰 부서부터. 크기가 같으면 입력한 순서를 지킨다(sort 는 안정 정렬).
  const sorted = [...requests].sort((a, b) => b.hosts - a.hosts);

  const subnets: VlsmSubnet[] = [];
  let cursor = base.network; // 다음 블록이 시작할 주소
  for (const req of sorted) {
    const prefix = prefixForHosts(req.hosts);
    if (prefix < base.prefix) {
      throw new Error(`'${req.name}'(${req.hosts}대)는 ${formatCidr(base)} 에 들어가지 않습니다`);
    }
    const size = blockSize(prefix);
    if (cursor + size - 1 > base.broadcast) {
      throw new Error(`주소가 모자랍니다: '${req.name}'(${req.hosts}대)를 놓을 자리가 없습니다`);
    }
    const cidr: Cidr = { network: cursor, broadcast: cursor + size - 1, prefix };
    subnets.push({
      name: req.name,
      hostsRequested: req.hosts,
      ...describeSubnet(cidr),
      spareHosts: size - 2 - req.hosts,
      reason:
        `장비 ${req.hosts}대 + 네트워크·브로드캐스트 2개 = ${req.hosts + 2}개 필요 → ` +
        `이를 담는 가장 작은 2의 거듭제곱은 ${size} → 호스트 비트 ${32 - prefix}개, /${prefix}`,
    });
    cursor += size;
  }

  const usedAddresses = cursor - base.network;
  return {
    base: formatCidr(base),
    subnets,
    usedAddresses,
    freeAddresses: blockSize(base.prefix) - usedAddresses,
    freeBlocks: rangeToCidrs(cursor, base.broadcast).map(formatCidr),
  };
}

// IP 계산기: CIDR 하나를 풀어서 설명한다. "10.10.10.77/26" 처럼 호스트 주소를 넣어도 된다.
export function explainCidr(text: string) {
  const c = parseCidr(text);
  const mask = 2 ** 32 - blockSize(c.prefix);
  return {
    input: text.trim(),
    ...describeSubnet(c),
    totalAddresses: blockSize(c.prefix),
    wildcard: intToIp(blockSize(c.prefix) - 1),
    maskBinary: toBinary(mask),
    networkBinary: toBinary(c.network),
    hostBits: 32 - c.prefix,
    isPrivate: isPrivate(c.network),
  };
}
