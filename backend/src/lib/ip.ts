// IPv4 주소 계산 모음. DB 나 네트워크를 쓰지 않는 순수 함수라서 테스트하기 쉽다.
// IP 는 계산할 때 32비트 부호 없는 정수(0 ~ 4294967295)로 바꿔서 다룬다.

export interface Cidr {
  network: number; // 네트워크 주소 (정수)
  broadcast: number; // 브로드캐스트 주소 (정수)
  prefix: number; // 프리픽스 길이 (/24 의 24)
}

export function ipToInt(ip: string): number {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) throw new Error(`잘못된 IP 주소: ${ip}`);
  let n = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part) || Number(part) > 255) throw new Error(`잘못된 IP 주소: ${ip}`);
    n = n * 256 + Number(part); // 비트 연산(<<) 은 부호가 생기므로 곱셈으로 쌓는다
  }
  return n;
}

export function intToIp(n: number): string {
  return [Math.floor(n / 16777216) % 256, Math.floor(n / 65536) % 256, Math.floor(n / 256) % 256, n % 256].join(".");
}

// 프리픽스가 가리키는 주소 개수. /24 -> 256, /30 -> 4
export function blockSize(prefix: number): number {
  return 2 ** (32 - prefix);
}

// "10.10.10.77/26" -> { network: 10.10.10.64, broadcast: 10.10.10.127, prefix: 26 }
// 호스트 비트가 섞여 있어도 네트워크 주소로 내려서 계산한다.
export function parseCidr(text: string): Cidr {
  const m = /^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/.exec(text.trim());
  if (!m) throw new Error(`잘못된 CIDR 표기: ${text}`);
  const prefix = Number(m[2]);
  if (prefix > 32) throw new Error(`잘못된 프리픽스: ${text}`);
  const size = blockSize(prefix);
  const network = Math.floor(ipToInt(m[1]) / size) * size;
  return { network, broadcast: network + size - 1, prefix };
}

export function formatCidr(c: Pick<Cidr, "network" | "prefix">): string {
  return `${intToIp(c.network)}/${c.prefix}`;
}

export function prefixToMask(prefix: number): string {
  return intToIp(2 ** 32 - blockSize(prefix));
}

// 장비에 줄 수 있는 주소 범위: 네트워크 주소와 브로드캐스트 주소를 뺀다.
// /31, /32 는 호스트를 둘 수 없는 것으로 본다(이 프로젝트 범위 밖).
export function usableRange(c: Cidr): { first: number; last: number; count: number } {
  const count = Math.max(0, blockSize(c.prefix) - 2);
  return { first: c.network + 1, last: c.broadcast - 1, count };
}

export function contains(c: Cidr, ip: number): boolean {
  return ip >= c.network && ip <= c.broadcast;
}

// 두 범위가 한 주소라도 겹치는가
export function overlaps(a: Cidr, b: Cidr): boolean {
  return a.network <= b.broadcast && b.network <= a.broadcast;
}

// inner 가 outer 안에 완전히 들어가는가
export function isInside(inner: Cidr, outer: Cidr): boolean {
  return inner.network >= outer.network && inner.broadcast <= outer.broadcast;
}

// MAC 주소를 "aa:bb:cc:dd:ee:ff" 한 가지 모양으로 맞춘다.
// "AA-BB-CC-DD-EE-FF", "aabb.ccdd.eeff" 같은 표기도 받는다.
export function normalizeMac(text: string): string {
  const hex = text.trim().toLowerCase().replace(/[:\-.]/g, "");
  if (!/^[0-9a-f]{12}$/.test(hex)) throw new Error(`잘못된 MAC 주소: ${text}`);
  return hex.match(/../g)!.join(":");
}
