// 실습망에 맞춘 예시 대장. docker-compose.yml 의 장비들과 짝을 이룬다.
// 일부러 어긋나게 적은 곳:
//   - sales-rogue(10.10.10.30), dev-rogue(10.10.10.90) 는 대장에 없다        -> 미등록
//   - dev-nas 의 MAC 을 실제(…:ee)와 다르게(…:51) 적었다                     -> MAC 불일치
//   - admin-pc3(10.10.10.103) 은 대장에만 있고 컨테이너가 없다                -> 응답 없음
import type { DeviceType, PrismaClient } from "@prisma/client";
import { parseCidr } from "./lib/ip.js";
import { intToIp, ipToInt } from "./lib/ip.js";

type Row = [name: string, type: DeviceType, mac: string | null, ips: string[], owner?: string];

const LAB: { department: string; cidr: string; devices: Row[] }[] = [
  {
    department: "영업부",
    cidr: "10.10.10.0/26",
    devices: [
      ["sales-gw", "NETWORK", null, ["10.10.10.1"]],
      ["sales-pc1", "PC", "02:42:0a:0a:0a:0b", ["10.10.10.11"], "김영업"],
      ["sales-pc2", "PC", "02:42:0a:0a:0a:0c", ["10.10.10.12"], "이영업"],
      ["sales-pc3", "PC", "02:42:0a:0a:0a:0d", ["10.10.10.13"], "박영업"],
      ["sales-fw-pc", "PC", "02:42:0a:0a:0a:0e", ["10.10.10.14"], "최영업"],
      ["sales-printer", "PRINTER", "02:42:0a:0a:0a:14", ["10.10.10.20"]],
    ],
  },
  {
    department: "개발부",
    cidr: "10.10.10.64/27",
    devices: [
      ["dev-gw", "NETWORK", null, ["10.10.10.65"]],
      ["dev-pc1", "PC", "02:42:0a:0a:0a:47", ["10.10.10.71"], "김개발"],
      ["dev-pc2", "PC", "02:42:0a:0a:0a:48", ["10.10.10.72"], "이개발"],
      ["dev-server", "SERVER", "02:42:0a:0a:0a:50", ["10.10.10.80"]],
      ["dev-nas", "SERVER", "02:42:0a:0a:0a:51", ["10.10.10.81"]],
    ],
  },
  {
    department: "총무부",
    cidr: "10.10.10.96/28",
    devices: [
      ["admin-gw", "NETWORK", null, ["10.10.10.97"]],
      ["admin-pc1", "PC", "02:42:0a:0a:0a:65", ["10.10.10.101"], "김총무"],
      ["admin-pc2", "PC", "02:42:0a:0a:0a:66", ["10.10.10.102"], "이총무"],
      ["admin-pc3", "PC", "02:42:0a:0a:0a:67", ["10.10.10.103"], "박총무"],
      ["admin-printer", "PRINTER", "02:42:0a:0a:0a:69", ["10.10.10.105"]],
    ],
  },
];

// 스캐너는 세 부서망에 모두 붙어 있어 IP 가 3개다(인터페이스마다 MAC 이 달라 MAC 은 비워 둔다).
const SCANNER_IPS = ["10.10.10.2", "10.10.10.66", "10.10.10.98"];

// 대장을 비우고 실습망 예시로 다시 채운다.
export async function resetToLabLedger(prisma: PrismaClient) {
  await clearAll(prisma);

  const subnetIdOf = new Map<string, number>();
  const findSubnetId = (ip: string) => {
    for (const lab of LAB) {
      const c = parseCidr(lab.cidr);
      const n = ipToInt(ip);
      if (n >= c.network && n <= c.broadcast) return subnetIdOf.get(lab.cidr)!;
    }
    throw new Error(`실습망 밖의 주소: ${ip}`);
  };
  const allocations = (ips: string[]) => ips.map((ip) => ({ ip, ipInt: ipToInt(ip), subnetId: findSubnetId(ip) }));

  for (const lab of LAB) {
    const c = parseCidr(lab.cidr);
    const dept = await prisma.department.create({ data: { name: lab.department } });
    const subnet = await prisma.subnet.create({
      data: {
        departmentId: dept.id,
        name: `${lab.department}망`,
        network: intToIp(c.network),
        prefix: c.prefix,
        networkInt: c.network,
        broadcastInt: c.broadcast,
      },
    });
    subnetIdOf.set(lab.cidr, subnet.id);

    for (const [name, type, mac, ips, owner] of lab.devices) {
      await prisma.device.create({
        data: { name, type, mac, owner, departmentId: dept.id, allocations: { create: allocations(ips) } },
      });
    }
  }

  await prisma.device.create({
    data: { name: "scanner", type: "OTHER", note: "IP 스캐너 컨테이너", allocations: { create: allocations(SCANNER_IPS) } },
  });
}

export async function clearAll(prisma: PrismaClient) {
  // 참조하는 쪽부터 지운다.
  await prisma.incidentAction.deleteMany();
  await prisma.incident.deleteMany();
  await prisma.scanResult.deleteMany();
  await prisma.scanRun.deleteMany();
  await prisma.ipAllocation.deleteMany();
  await prisma.device.deleteMany();
  await prisma.subnet.deleteMany();
  await prisma.department.deleteMany();
}
