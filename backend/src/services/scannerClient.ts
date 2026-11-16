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
  // 스캐너의 응답도 믿지 않고 모양을 확인한다(잘못된 응답이 DB 까지 가지 않도록).
  if (!Array.isArray(body.hosts) || typeof body.hostsScanned !== "number") throw new Error("스캐너 응답의 형식이 올바르지 않습니다");
  return body;
};
