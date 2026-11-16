// 스캐너 컨테이너에 HTTP 로 스캔을 부탁한다.
import type { Observation } from "../lib/reconcile.js";

export interface ScannerReply {
  hostsScanned: number;
  hosts: Observation[];
}

export type ScanFn = (cidr: string) => Promise<ScannerReply>;

export const callScanner: ScanFn = async (cidr) => {
  const url = `${process.env.SCANNER_URL ?? "http://127.0.0.1:4100"}/scan`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cidr }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch {
    throw new Error(`스캐너에 연결할 수 없습니다(${url}). docker compose up 으로 실습망을 띄웠는지 확인하세요`);
  }
  const body = (await res.json()) as ScannerReply & { error?: string };
  if (!res.ok) throw new Error(`스캐너 오류: ${body.error ?? res.status}`);
  return body;
};
