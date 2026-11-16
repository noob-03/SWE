// 백엔드 API 호출과 응답 타입을 한곳에 모았다.
import { useCallback, useEffect, useRef, useState } from "react";

export type Verdict = "OK" | "NO_RESPONSE" | "UNREGISTERED" | "MAC_MISMATCH";
export type DeviceType = "PC" | "SERVER" | "PRINTER" | "NETWORK" | "OTHER";

export interface Department {
  id: number;
  name: string;
}
export interface SubnetInfo {
  cidr: string;
  mask: string;
  firstHost: string;
  lastHost: string;
  broadcast: string;
  usableHosts: number;
}
export interface Subnet extends SubnetInfo {
  id: number;
  name: string;
  department: Department;
  allocated: number;
}
export interface SubnetDetail extends Subnet {
  lastScanAt: string | null;
  addresses: {
    ip: string;
    allocationId: number | null;
    device: { id: number; name: string; type: DeviceType; mac: string | null } | null;
    verdict: Verdict | null;
  }[];
}
export interface VlsmPlan {
  base: string;
  usedAddresses: number;
  freeAddresses: number;
  freeBlocks: string[];
  subnets: (SubnetInfo & { name: string; hostsRequested: number; spareHosts: number; reason: string })[];
}
export interface CidrInfo extends SubnetInfo {
  input: string;
  totalAddresses: number;
  wildcard: string;
  maskBinary: string;
  networkBinary: string;
  hostBits: number;
  isPrivate: boolean;
}
export type DeviceStatus = "IN_USE" | "STORAGE" | "RETIRED";
export interface Device {
  id: number;
  name: string;
  type: DeviceType;
  status: DeviceStatus;
  mac: string | null;
  owner: string | null;
  vendor: string | null;
  model: string | null;
  location: string | null;
  assetTag: string | null;
  purchasedAt: string | null;
  note: string | null;
  department: Department | null;
  allocations: { id: number; ip: string; subnet: { name: string } }[];
}
export interface AuditLog {
  id: number;
  createdAt: string;
  actor: string | null;
  action: string;
  entity: "device" | "subnet" | "incident" | "scan";
  entityId: number | null;
  summary: string;
}
export interface DeviceDetail extends Device {
  macIsLocal: boolean | null;
  lastSeenAt: string | null;
  scanResults: (ScanResult & { scanRun: { id: number; finishedAt: string | null } })[];
  incidents: Incident[];
  auditLogs: AuditLog[];
}
export interface ImportResult {
  total: number;
  created: number;
  ok: boolean;
  rows: { line: number; name: string; errors: string[] }[];
}
export type Severity = "LOW" | "MEDIUM" | "HIGH";
export interface IncidentStats {
  total: number;
  open: number;
  resolved: number;
  avgResolveHours: number | null;
  byCategory: { name: string; count: number }[];
  bySeverity: { name: Severity; count: number }[];
  byDevice: { name: string; count: number }[];
}
export interface ScanRun {
  id: number;
  status: "RUNNING" | "DONE" | "FAILED";
  startedAt: string;
  finishedAt: string | null;
  hostsScanned: number;
  error: string | null;
  okCount: number;
  noResponseCount: number;
  unregisteredCount: number;
  macMismatchCount: number;
  subnet: { id: number; name: string; network: string; prefix: number };
}
export interface ScanResult {
  id: number;
  ip: string;
  verdict: Verdict;
  pingOk: boolean;
  arpOk: boolean;
  observedMac: string | null;
  ledgerMac: string | null;
  deviceId: number | null;
  deviceName: string | null;
  note: string;
  noResponseStreak?: number; // '응답 없음'이 몇 번째 연속인지
  lastSeenAt?: string | null; // 마지막으로 응답한 스캔 시각
}
export interface ScanChange {
  ip: string;
  kind: "APPEARED" | "DISAPPEARED" | "VERDICT_CHANGED" | "MAC_CHANGED";
  before: string | null;
  after: string | null;
}
export interface ScanDetail extends ScanRun {
  results: ScanResult[];
  // 바로 앞 스캔과 달라진 점. 앞 스캔이 없으면 null
  changes: { previousScanId: number; previousFinishedAt: string | null; items: ScanChange[] } | null;
}
export interface Incident {
  id: number;
  title: string;
  severity: Severity;
  category: string | null;
  description: string | null;
  ip: string | null;
  status: "OPEN" | "RESOLVED";
  occurredAt: string;
  resolvedAt: string | null;
  device: { id: number; name: string } | null;
  actions: { id: number; note: string; actor: string | null; createdAt: string }[];
}
export interface Dashboard {
  deviceCount: number;
  openIncidents: number;
  devicesByType: { type: DeviceType; count: number }[];
  devicesByStatus: { status: DeviceStatus; count: number }[];
  recentIncidents: (Omit<Incident, "device" | "actions"> & { device: { name: string } | null })[];
  recentChanges: AuditLog[];
  subnets: { id: number; name: string; department: string; cidr: string; usable: number; allocated: number; lastScan: ScanRun | null }[];
}

// 작업자 이름. 로그인 기능이 없어서 화면 왼쪽 아래에 적은 이름을 브라우저에 기억해 둔다.
// 저장소를 못 쓰는 브라우저(사생활 보호 모드 등)에서도 화면은 동작해야 하므로 try 로 감싼다.
export function getActor(): string {
  try {
    return localStorage.getItem("actor") ?? "";
  } catch {
    return "";
  }
}
export function setActor(name: string) {
  try {
    localStorage.setItem("actor", name);
  } catch {
    /* 기억하지 못해도 괜찮다 */
  }
}

// 요청을 보내고, 실패하면 서버가 준 오류 문장을 그대로 던진다.
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  // 헤더에는 한글을 그대로 넣을 수 없어 encodeURIComponent 로 바꿔 보낸다(변경 이력에 남는 이름).
  if (getActor()) headers["x-actor"] = encodeURIComponent(getActor());
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({ error: `서버 응답을 읽을 수 없습니다 (${res.status})` }));
  if (!res.ok) throw new Error(data.error ?? `요청 실패 (${res.status})`);
  return data as T;
}

// 화면이 열릴 때 GET 으로 데이터를 불러오는 훅. reload() 로 다시 불러온다.
// loading 은 "아직 한 번도 못 받았다"는 뜻이다(다시 불러올 때는 이전 화면을 그대로 둔다).
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(path !== null);
  // 요청마다 번호를 매겨, 늦게 도착한 옛 응답이 새 응답을 덮어쓰지 않게 한다.
  // (예: 거르기 조건을 빠르게 두 번 바꿨을 때 첫 번째 응답이 나중에 오는 경우)
  const latest = useRef(0);
  const reload = useCallback(() => {
    if (path === null) return;
    const ticket = ++latest.current;
    api<T>("GET", path)
      .then((d) => {
        if (ticket !== latest.current) return;
        setData(d);
        setError(null);
      })
      .catch((e: Error) => ticket === latest.current && setError(e.message))
      .finally(() => ticket === latest.current && setLoading(false));
  }, [path]);
  useEffect(reload, [reload]);
  return { data, error, loading, reload };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  OK: "정상",
  NO_RESPONSE: "응답 없음",
  UNREGISTERED: "미등록",
  MAC_MISMATCH: "MAC 불일치",
};
export const TYPE_LABEL: Record<DeviceType, string> = {
  PC: "PC",
  SERVER: "서버",
  PRINTER: "프린터",
  NETWORK: "네트워크 장비",
  OTHER: "기타",
};
export const STATUS_LABEL: Record<DeviceStatus, string> = { IN_USE: "사용 중", STORAGE: "보관", RETIRED: "폐기" };
export const SEVERITY_LABEL: Record<Severity, string> = { LOW: "낮음", MEDIUM: "보통", HIGH: "높음" };
export const formatDate = (iso: string | null) => (iso ? iso.slice(0, 10) : "");
export const formatTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ko-KR") : "-");
