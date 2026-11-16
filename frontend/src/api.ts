// 백엔드 API 호출과 응답 타입을 한곳에 모았다.
import { useCallback, useEffect, useState } from "react";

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
  subnets: (SubnetInfo & { name: string; hostsRequested: number })[];
}
export interface Device {
  id: number;
  name: string;
  type: DeviceType;
  mac: string | null;
  owner: string | null;
  note: string | null;
  department: Department | null;
  allocations: { id: number; ip: string; subnet: { name: string } }[];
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
}
export interface ScanDetail extends ScanRun {
  results: ScanResult[];
}
export interface Incident {
  id: number;
  title: string;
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
  subnets: { id: number; name: string; department: string; cidr: string; usable: number; allocated: number; lastScan: ScanRun | null }[];
}

// 요청을 보내고, 실패하면 서버가 준 오류 문장을 그대로 던진다.
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({ error: `서버 응답을 읽을 수 없습니다 (${res.status})` }));
  if (!res.ok) throw new Error(data.error ?? `요청 실패 (${res.status})`);
  return data as T;
}

// 화면이 열릴 때 GET 으로 데이터를 불러오는 훅. reload() 로 다시 불러온다.
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    if (path === null) return;
    api<T>("GET", path)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: Error) => setError(e.message));
  }, [path]);
  useEffect(reload, [reload]);
  return { data, error, reload };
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
export const formatTime = (iso: string | null) => (iso ? new Date(iso).toLocaleString("ko-KR") : "-");
