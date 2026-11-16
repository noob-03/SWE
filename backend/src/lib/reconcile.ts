// 대장 대조: "대장에 적힌 것"과 "스캔에서 본 것"을 IP 별로 비교한다.
//
// 판정은 네 가지뿐이다.
//   OK            대장에 있고, 응답했고, MAC 도 맞다
//   NO_RESPONSE   대장에 있는데 ping 도 ARP 도 응답이 없다 ("응답 없음")
//   UNREGISTERED  응답했는데 대장에 없다 ("미등록")
//   MAC_MISMATCH  대장에 있고 응답했는데 MAC 이 대장과 다르다
//
// 중요한 결정: "없음(삭제 대상)" 이라는 판정은 일부러 만들지 않았다.
// 방화벽으로 ping 을 막은 장비나 잠깐 꺼진 장비를 대장에서 지우면 쓰고 있는 IP 를
// 다른 장비에 다시 나눠 주게 된다. 그래서 이 함수는 "응답 없음"까지만 말하고,
// 대장을 고치는 일은 하지 않는다. 지울지는 담당자가 확인하고 정한다.
import { ipToInt } from "./ip.js";

export type Verdict = "OK" | "NO_RESPONSE" | "UNREGISTERED" | "MAC_MISMATCH";

// 대장의 한 줄: 어떤 IP 가 어떤 장비에 할당되어 있는가
export interface LedgerEntry {
  ip: string;
  deviceId: number;
  deviceName: string;
  mac: string | null; // 대장에 MAC 을 안 적은 장비는 null
}

// 스캔에서 본 한 줄
export interface Observation {
  ip: string;
  pingOk: boolean;
  arpOk: boolean;
  mac: string | null;
}

export interface ReconcileRow {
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

export function reconcile(ledger: LedgerEntry[], observations: Observation[]): ReconcileRow[] {
  const ledgerByIp = new Map(ledger.map((e) => [e.ip, e]));
  // 응답이 하나도 없는 관측은 "못 본 것"과 같으므로 버린다.
  const seenByIp = new Map(observations.filter((o) => o.pingOk || o.arpOk).map((o) => [o.ip, o]));

  const rows: ReconcileRow[] = [];

  // 1) 대장에 있는 IP 를 하나씩 본다.
  for (const entry of ledger) {
    const seen = seenByIp.get(entry.ip);
    const base = { ip: entry.ip, ledgerMac: entry.mac, deviceId: entry.deviceId, deviceName: entry.deviceName };

    if (!seen) {
      rows.push({
        ...base,
        verdict: "NO_RESPONSE",
        pingOk: false,
        arpOk: false,
        observedMac: null,
        note: "ping·ARP 모두 응답 없음. 꺼져 있거나 떠났을 수 있음 - 담당자 확인 전에는 대장에서 지우지 않는다",
      });
      continue;
    }

    const observed = { pingOk: seen.pingOk, arpOk: seen.arpOk, observedMac: seen.mac };
    if (entry.mac && seen.mac && entry.mac !== seen.mac) {
      rows.push({
        ...base,
        ...observed,
        verdict: "MAC_MISMATCH",
        note: `대장의 MAC(${entry.mac})과 실제 MAC(${seen.mac})이 다름. 장비 교체 또는 IP 도용 가능성`,
      });
      continue;
    }

    let note = "";
    if (!seen.pingOk) note = "ping 은 막혀 있지만 ARP 로 살아 있음을 확인(방화벽 가능성)";
    else if (!entry.mac) note = "대장에 MAC 이 없어 MAC 비교는 하지 못함";
    else if (!seen.mac) note = "ARP 응답이 없어 MAC 비교는 하지 못함";
    rows.push({ ...base, ...observed, verdict: "OK", note });
  }

  // 2) 응답했는데 대장에 없는 IP = 미등록 장비
  for (const seen of seenByIp.values()) {
    if (ledgerByIp.has(seen.ip)) continue;
    rows.push({
      ip: seen.ip,
      verdict: "UNREGISTERED",
      pingOk: seen.pingOk,
      arpOk: seen.arpOk,
      observedMac: seen.mac,
      ledgerMac: null,
      deviceId: null,
      deviceName: null,
      note: "대장에 없는 주소가 응답함",
    });
  }

  return rows.sort((a, b) => ipToInt(a.ip) - ipToInt(b.ip));
}

export function summarize(rows: ReconcileRow[]): Record<Verdict, number> {
  const counts: Record<Verdict, number> = { OK: 0, NO_RESPONSE: 0, UNREGISTERED: 0, MAC_MISMATCH: 0 };
  for (const r of rows) counts[r.verdict]++;
  return counts;
}
