// 실습망에 맞춘 예시 대장. docker-compose.yml 의 장비들과 짝을 이룬다.
// 일부러 어긋나게 적은 곳:
//   - sales-rogue(10.10.10.30), dev-rogue(10.10.10.90) 는 대장에 없다        -> 미등록
//   - dev-nas 의 MAC 을 실제(…:ee)와 다르게(…:51) 적었다                     -> MAC 불일치
//   - admin-pc3(10.10.10.103) 은 대장에만 있고 컨테이너가 없다                -> 응답 없음
// 제조사·모델·사용자 이름은 모두 지어낸 예시 값이다.
import type { DeviceStatus, DeviceType, PrismaClient } from "@prisma/client";
import { intToIp, ipToInt, parseCidr } from "./lib/ip.js";

interface LabDevice {
  name: string;
  type: DeviceType;
  mac?: string;
  ips?: string[];
  owner?: string;
  vendor?: string;
  model?: string;
  location?: string;
  assetTag?: string;
  purchasedAt?: string; // "2024-03-02"
  status?: DeviceStatus;
  note?: string;
}

const pc = (n: number, ip: string, mac: string, owner: string, extra: Partial<LabDevice> = {}): LabDevice => ({
  name: "", // 아래에서 채운다
  type: "PC",
  mac,
  ips: [ip],
  owner,
  vendor: n % 2 ? "한빛컴퓨터" : "대성전자",
  model: n % 2 ? "사무용 데스크톱 15형" : "업무용 노트북 14형",
  ...extra,
});

const LAB: { department: string; cidr: string; devices: LabDevice[] }[] = [
  {
    department: "영업부",
    cidr: "10.10.10.0/26",
    devices: [
      { name: "sales-gw", type: "NETWORK", ips: ["10.10.10.1"], vendor: "누리네트웍스", model: "L3 스위치 24포트", location: "3층 통신실", assetTag: "NW-2022-001", purchasedAt: "2022-03-14", note: "영업부망 게이트웨이" },
      { ...pc(1, "10.10.10.11", "02:42:0a:0a:0a:0b", "김영업"), name: "sales-pc1", location: "3층 A-01", assetTag: "PC-2023-011", purchasedAt: "2023-02-06" },
      { ...pc(2, "10.10.10.12", "02:42:0a:0a:0a:0c", "이영업"), name: "sales-pc2", location: "3층 A-02", assetTag: "PC-2023-012", purchasedAt: "2023-02-06" },
      { ...pc(3, "10.10.10.13", "02:42:0a:0a:0a:0d", "박영업"), name: "sales-pc3", location: "3층 A-03", assetTag: "PC-2024-003", purchasedAt: "2024-05-20" },
      { ...pc(4, "10.10.10.15", "02:42:0a:0a:0a:0f", "정영업"), name: "sales-pc4", location: "3층 A-05", assetTag: "PC-2025-021", purchasedAt: "2025-01-13" },
      { ...pc(5, "10.10.10.14", "02:42:0a:0a:0a:0e", "최영업"), name: "sales-fw-pc", location: "3층 A-04", assetTag: "PC-2024-004", purchasedAt: "2024-05-20", note: "개인 방화벽이 ping 을 막음" },
      { name: "sales-printer", type: "PRINTER", mac: "02:42:0a:0a:0a:14", ips: ["10.10.10.20"], vendor: "새한프린텍", model: "A4 흑백 레이저 복합기", location: "3층 복도", assetTag: "PR-2021-002", purchasedAt: "2021-09-01" },
    ],
  },
  {
    department: "개발부",
    cidr: "10.10.10.64/27",
    devices: [
      { name: "dev-gw", type: "NETWORK", ips: ["10.10.10.65"], vendor: "누리네트웍스", model: "L3 스위치 24포트", location: "4층 통신실", assetTag: "NW-2022-002", purchasedAt: "2022-03-14", note: "개발부망 게이트웨이" },
      { ...pc(1, "10.10.10.71", "02:42:0a:0a:0a:47", "김개발"), name: "dev-pc1", location: "4층 B-01", assetTag: "PC-2024-031", purchasedAt: "2024-08-05", model: "개발용 워크스테이션" },
      { ...pc(2, "10.10.10.72", "02:42:0a:0a:0a:48", "이개발"), name: "dev-pc2", location: "4층 B-02", assetTag: "PC-2024-032", purchasedAt: "2024-08-05" },
      { name: "dev-server", type: "SERVER", mac: "02:42:0a:0a:0a:50", ips: ["10.10.10.80"], owner: "김개발", vendor: "한빛컴퓨터", model: "1U 랙 서버", location: "4층 서버실 R1-U12", assetTag: "SV-2023-001", purchasedAt: "2023-11-27", note: "사내 Git·빌드 서버" },
      { name: "dev-nas", type: "SERVER", mac: "02:42:0a:0a:0a:51", ips: ["10.10.10.81"], owner: "이개발", vendor: "대성전자", model: "4베이 NAS", location: "4층 서버실 R1-U14", assetTag: "SV-2022-004", purchasedAt: "2022-06-09", note: "백업 저장소" },
    ],
  },
  {
    department: "총무부",
    cidr: "10.10.10.96/28",
    devices: [
      { name: "admin-gw", type: "NETWORK", ips: ["10.10.10.97"], vendor: "누리네트웍스", model: "L2 스위치 16포트", location: "2층 통신실", assetTag: "NW-2020-005", purchasedAt: "2020-10-19", note: "총무부망 게이트웨이" },
      { ...pc(1, "10.10.10.101", "02:42:0a:0a:0a:65", "김총무"), name: "admin-pc1", location: "2층 C-01", assetTag: "PC-2022-041", purchasedAt: "2022-04-11" },
      { ...pc(2, "10.10.10.102", "02:42:0a:0a:0a:66", "이총무"), name: "admin-pc2", location: "2층 C-02", assetTag: "PC-2022-042", purchasedAt: "2022-04-11", note: "개인 방화벽이 ping 을 막음" },
      { ...pc(3, "10.10.10.103", "02:42:0a:0a:0a:67", "박총무"), name: "admin-pc3", location: "2층 C-03", assetTag: "PC-2021-019", purchasedAt: "2021-03-02", note: "장기 출장 중" },
      { name: "admin-printer", type: "PRINTER", mac: "02:42:0a:0a:0a:69", ips: ["10.10.10.105"], vendor: "새한프린텍", model: "A3 컬러 복합기", location: "2층 복도", assetTag: "PR-2023-001", purchasedAt: "2023-07-03" },
    ],
  },
];

// IP 가 없는 장비들: 창고에 보관 중이거나 폐기한 자산. 스캔 대조에는 영향을 주지 않는다.
const NO_IP: (LabDevice & { department?: string })[] = [
  { name: "spare-laptop-01", type: "PC", status: "STORAGE", mac: "02:42:0a:ff:00:01", vendor: "대성전자", model: "업무용 노트북 14형", location: "1층 창고", assetTag: "PC-2023-051", purchasedAt: "2023-02-06", note: "신규 입사자용 예비" },
  { name: "spare-laptop-02", type: "PC", status: "STORAGE", mac: "02:42:0a:ff:00:02", vendor: "대성전자", model: "업무용 노트북 14형", location: "1층 창고", assetTag: "PC-2023-052", purchasedAt: "2023-02-06", note: "신규 입사자용 예비" },
  { name: "spare-switch", type: "NETWORK", status: "STORAGE", vendor: "누리네트웍스", model: "L2 스위치 8포트", location: "1층 창고", assetTag: "NW-2019-003", purchasedAt: "2019-05-22", note: "장애 대비 예비품" },
  { name: "loan-laptop", type: "PC", status: "STORAGE", mac: "02:42:0a:ff:00:04", vendor: "한빛컴퓨터", model: "발표용 노트북 13형", location: "2층 총무부 캐비닛", assetTag: "PC-2022-060", purchasedAt: "2022-09-15", note: "회의실 대여용", department: "총무부" },
  { name: "old-sales-pc", type: "PC", status: "RETIRED", vendor: "한빛컴퓨터", model: "사무용 데스크톱", location: "폐기 완료", assetTag: "PC-2017-008", purchasedAt: "2017-03-06", note: "2025-12 폐기, 디스크 파기 확인", department: "영업부" },
  { name: "old-dev-server", type: "SERVER", status: "RETIRED", vendor: "대성전자", model: "타워 서버", location: "폐기 완료", assetTag: "SV-2016-001", purchasedAt: "2016-11-21", note: "dev-server 로 이전 후 폐기", department: "개발부" },
  { name: "old-printer", type: "PRINTER", status: "RETIRED", vendor: "새한프린텍", model: "A4 잉크젯", location: "폐기 완료", assetTag: "PR-2016-004", purchasedAt: "2016-02-15", note: "고장으로 폐기", department: "총무부" },
  { name: "meeting-tv", type: "OTHER", status: "IN_USE", vendor: "대성전자", model: "65형 디스플레이", location: "3층 회의실", assetTag: "ET-2024-002", purchasedAt: "2024-01-08", note: "네트워크에 연결하지 않음" },
];

// 스캐너는 세 부서망에 모두 붙어 있어 IP 가 3개다(인터페이스마다 MAC 이 달라 MAC 은 비워 둔다).
const SCANNER_IPS = ["10.10.10.2", "10.10.10.66", "10.10.10.98"];

// 대장을 비우고 실습망 예시로 다시 채운다.
export async function resetToLabLedger(prisma: PrismaClient) {
  await clearAll(prisma);

  const subnetIdOf = new Map<string, number>();
  const deptIdOf = new Map<string, number>();
  const findSubnetId = (ip: string) => {
    for (const lab of LAB) {
      const c = parseCidr(lab.cidr);
      const n = ipToInt(ip);
      if (n >= c.network && n <= c.broadcast) return subnetIdOf.get(lab.cidr)!;
    }
    throw new Error(`실습망 밖의 주소: ${ip}`);
  };
  const toData = (d: LabDevice, departmentId?: number) => {
    const { ips = [], purchasedAt, ...rest } = d;
    return {
      ...rest,
      departmentId,
      purchasedAt: purchasedAt ? new Date(`${purchasedAt}T00:00:00Z`) : null,
      allocations: { create: ips.map((ip) => ({ ip, ipInt: ipToInt(ip), subnetId: findSubnetId(ip) })) },
    };
  };

  for (const lab of LAB) {
    const c = parseCidr(lab.cidr);
    const dept = await prisma.department.create({ data: { name: lab.department } });
    deptIdOf.set(lab.department, dept.id);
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
    for (const d of lab.devices) await prisma.device.create({ data: toData(d, dept.id) });
  }

  for (const { department, ...d } of NO_IP) {
    await prisma.device.create({ data: toData(d, department ? deptIdOf.get(department) : undefined) });
  }
  await prisma.device.create({
    data: toData({ name: "scanner", type: "OTHER", ips: SCANNER_IPS, location: "실습망", note: "IP 스캐너 컨테이너" }),
  });
}

export async function clearAll(prisma: PrismaClient) {
  // 참조하는 쪽부터 지운다.
  await prisma.auditLog.deleteMany();
  await prisma.incidentAction.deleteMany();
  await prisma.incident.deleteMany();
  await prisma.scanResult.deleteMany();
  await prisma.scanRun.deleteMany();
  await prisma.ipAllocation.deleteMany();
  await prisma.device.deleteMany();
  await prisma.subnet.deleteMany();
  await prisma.department.deleteMany();
}
