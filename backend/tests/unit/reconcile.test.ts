import { describe, expect, it } from "vitest";
import { type LedgerEntry, type Observation, reconcile, summarize } from "../../src/lib/reconcile.js";

const ledger: LedgerEntry[] = [
  { ip: "10.0.0.11", deviceId: 1, deviceName: "pc1", mac: "aa:aa:aa:aa:aa:11" },
  { ip: "10.0.0.12", deviceId: 2, deviceName: "pc2-방화벽", mac: "aa:aa:aa:aa:aa:12" },
  { ip: "10.0.0.13", deviceId: 3, deviceName: "pc3-꺼짐", mac: "aa:aa:aa:aa:aa:13" },
  { ip: "10.0.0.14", deviceId: 4, deviceName: "nas-교체됨", mac: "aa:aa:aa:aa:aa:14" },
  { ip: "10.0.0.15", deviceId: 5, deviceName: "mac-모름", mac: null },
];
const seen: Observation[] = [
  { ip: "10.0.0.11", pingOk: true, arpOk: true, mac: "aa:aa:aa:aa:aa:11" },
  { ip: "10.0.0.12", pingOk: false, arpOk: true, mac: "aa:aa:aa:aa:aa:12" }, // ping 막힘
  { ip: "10.0.0.14", pingOk: true, arpOk: true, mac: "bb:bb:bb:bb:bb:14" }, // MAC 다름
  { ip: "10.0.0.15", pingOk: true, arpOk: true, mac: "cc:cc:cc:cc:cc:15" },
  { ip: "10.0.0.99", pingOk: true, arpOk: true, mac: "dd:dd:dd:dd:dd:99" }, // 대장에 없음
];

describe("reconcile", () => {
  const rows = reconcile(ledger, seen);
  const verdictOf = (ip: string) => rows.find((r) => r.ip === ip)?.verdict;

  it("정상 장비는 OK", () => expect(verdictOf("10.0.0.11")).toBe("OK"));

  it("ping 을 막았어도 ARP 가 응답하면 OK (응답 없음이 아니다)", () => {
    const row = rows.find((r) => r.ip === "10.0.0.12")!;
    expect(row.verdict).toBe("OK");
    expect(row.note).toMatch(/ARP/);
  });

  it("ping·ARP 모두 없으면 '응답 없음'", () => expect(verdictOf("10.0.0.13")).toBe("NO_RESPONSE"));

  it("MAC 이 다르면 MAC 불일치", () => expect(verdictOf("10.0.0.14")).toBe("MAC_MISMATCH"));

  it("대장에 MAC 이 없으면 비교하지 않고 OK", () => expect(verdictOf("10.0.0.15")).toBe("OK"));

  it("대장에 없는 응답은 미등록", () => {
    const row = rows.find((r) => r.ip === "10.0.0.99")!;
    expect(row.verdict).toBe("UNREGISTERED");
    expect(row.deviceId).toBeNull();
    expect(row.observedMac).toBe("dd:dd:dd:dd:dd:99");
  });

  it("대장의 모든 IP 와 응답한 모든 IP 가 결과에 한 번씩만 나온다", () => {
    expect(rows.map((r) => r.ip)).toEqual(["10.0.0.11", "10.0.0.12", "10.0.0.13", "10.0.0.14", "10.0.0.15", "10.0.0.99"]);
  });

  it("요약", () => {
    expect(summarize(rows)).toEqual({ OK: 3, NO_RESPONSE: 1, UNREGISTERED: 1, MAC_MISMATCH: 1 });
  });

  it("응답이 없는 장비를 '없음'으로 표시하지 않는다: 판정은 네 가지뿐이고 대장 줄은 그대로 남는다", () => {
    const none = reconcile(ledger, []); // 아무도 응답하지 않은 스캔
    expect(none).toHaveLength(ledger.length);
    expect(none.every((r) => r.verdict === "NO_RESPONSE")).toBe(true);
    expect(none.every((r) => r.deviceId !== null)).toBe(true);
  });

  it("pingOk·arpOk 가 모두 false 인 관측은 못 본 것으로 친다", () => {
    const r = reconcile([], [{ ip: "10.0.0.50", pingOk: false, arpOk: false, mac: null }]);
    expect(r).toEqual([]);
  });

  it("IP 는 숫자 순서로 정렬된다 (문자열 순서가 아님)", () => {
    const r = reconcile([], [
      { ip: "10.0.0.100", pingOk: true, arpOk: false, mac: null },
      { ip: "10.0.0.9", pingOk: true, arpOk: false, mac: null },
    ]);
    expect(r.map((x) => x.ip)).toEqual(["10.0.0.9", "10.0.0.100"]);
  });
});
