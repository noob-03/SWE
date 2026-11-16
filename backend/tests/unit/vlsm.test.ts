// 서브넷 계산은 정답이 있는 문제라서, 손으로 푼 답을 그대로 테스트로 적었다.
import { describe, expect, it } from "vitest";
import { ipToInt, overlaps, parseCidr, isInside } from "../../src/lib/ip.js";
import { explainCidr, planVlsm, prefixForHosts } from "../../src/lib/vlsm.js";

describe("prefixForHosts", () => {
  it.each([
    [1, 30],
    [2, 30],
    [3, 29],
    [6, 29],
    [7, 28],
    [14, 28],
    [15, 27],
    [30, 27],
    [31, 26],
    [62, 26],
    [63, 25],
    [126, 25],
    [127, 24],
    [254, 24],
    [255, 23],
    [1000, 22],
  ])("%d대 -> /%d", (hosts, prefix) => expect(prefixForHosts(hosts)).toBe(prefix));

  it.each([0, -1, 1.5])("%d 는 거부", (n) => expect(() => prefixForHosts(n)).toThrow());
});

describe("planVlsm", () => {
  it("실습망: 10.10.10.0/24 를 영업 50, 개발 25, 총무 10 으로 나눈다", () => {
    const plan = planVlsm("10.10.10.0/24", [
      { name: "총무부", hosts: 10 },
      { name: "영업부", hosts: 50 },
      { name: "개발부", hosts: 25 },
    ]);
    expect(plan.subnets.map((s) => [s.name, s.cidr])).toEqual([
      ["영업부", "10.10.10.0/26"],
      ["개발부", "10.10.10.64/27"],
      ["총무부", "10.10.10.96/28"],
    ]);
    expect(plan.subnets[0]).toMatchObject({
      mask: "255.255.255.192",
      firstHost: "10.10.10.1",
      lastHost: "10.10.10.62",
      broadcast: "10.10.10.63",
      usableHosts: 62,
    });
    expect(plan.usedAddresses).toBe(64 + 32 + 16);
    expect(plan.freeAddresses).toBe(256 - 112);
    expect(plan.freeBlocks).toEqual(["10.10.10.112/28", "10.10.10.128/25"]);
    expect(plan.subnets[0].spareHosts).toBe(12);
    expect(plan.subnets[0].reason).toContain("52개 필요");
    expect(plan.subnets[0].reason).toContain("/26");
  });

  it("교과서 예제: 192.168.1.0/24, 100·50·25·10 대와 라우터 연결(2대) 3개", () => {
    const plan = planVlsm("192.168.1.0/24", [
      { name: "A", hosts: 100 },
      { name: "B", hosts: 50 },
      { name: "C", hosts: 25 },
      { name: "D", hosts: 10 },
      { name: "WAN1", hosts: 2 },
      { name: "WAN2", hosts: 2 },
      { name: "WAN3", hosts: 2 },
    ]);
    expect(plan.subnets.map((s) => s.cidr)).toEqual([
      "192.168.1.0/25",
      "192.168.1.128/26",
      "192.168.1.192/27",
      "192.168.1.224/28",
      "192.168.1.240/30",
      "192.168.1.244/30",
      "192.168.1.248/30",
    ]);
  });

  it("딱 맞게 채우는 경우: /24 를 /25 두 개로", () => {
    const plan = planVlsm("172.16.0.0/24", [
      { name: "A", hosts: 126 },
      { name: "B", hosts: 126 },
    ]);
    expect(plan.subnets.map((s) => s.cidr)).toEqual(["172.16.0.0/25", "172.16.0.128/25"]);
    expect(plan.freeAddresses).toBe(0);
  });

  it("주소가 모자라면 오류", () => {
    expect(() =>
      planVlsm("10.0.0.0/24", [
        { name: "A", hosts: 126 },
        { name: "B", hosts: 126 },
        { name: "C", hosts: 2 },
      ]),
    ).toThrow(/모자랍니다/);
  });

  it("한 부서가 전체보다 크면 오류", () => {
    expect(() => planVlsm("10.0.0.0/24", [{ name: "A", hosts: 255 }])).toThrow(/들어가지 않습니다/);
  });

  it("부서 이름이 겹치거나 비면 오류", () => {
    expect(() => planVlsm("10.0.0.0/24", [{ name: "A", hosts: 2 }, { name: "A", hosts: 2 }])).toThrow(/겹칩니다/);
    expect(() => planVlsm("10.0.0.0/24", [{ name: " ", hosts: 2 }])).toThrow();
    expect(() => planVlsm("10.0.0.0/24", [])).toThrow();
  });

  it("성질 검사: 어떤 입력이든 결과는 서로 겹치지 않고, 전체 범위 안에 있고, 요청한 호스트 수를 담는다", () => {
    // 고정된 씨앗으로 만든 난수라 매번 같은 입력으로 시험한다.
    let seed = 42;
    const rand = (max: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return (seed % max) + 1;
    };
    for (let round = 0; round < 200; round++) {
      const requests = Array.from({ length: rand(8) }, (_, i) => ({ name: `d${i}`, hosts: rand(120) }));
      let plan;
      try {
        plan = planVlsm("10.20.0.0/22", requests);
      } catch {
        continue; // 주소가 모자란 입력은 넘어간다
      }
      const base = parseCidr("10.20.0.0/22");
      const cidrs = plan.subnets.map((s) => parseCidr(s.cidr));
      plan.subnets.forEach((s, i) => {
        expect(s.usableHosts).toBeGreaterThanOrEqual(s.hostsRequested);
        expect(isInside(cidrs[i], base)).toBe(true);
        expect(ipToInt(s.network) % 2 ** (32 - s.prefix)).toBe(0); // 블록 경계에 맞게 놓였는가
        for (let j = i + 1; j < cidrs.length; j++) expect(overlaps(cidrs[i], cidrs[j])).toBe(false);
      });
    }
  });
});

describe("explainCidr (IP 계산기)", () => {
  it("호스트 주소를 넣어도 그 주소가 속한 서브넷을 설명한다", () => {
    expect(explainCidr("10.10.10.77/26")).toMatchObject({
      cidr: "10.10.10.64/26",
      mask: "255.255.255.192",
      wildcard: "0.0.0.63",
      firstHost: "10.10.10.65",
      lastHost: "10.10.10.126",
      broadcast: "10.10.10.127",
      totalAddresses: 64,
      usableHosts: 62,
      hostBits: 6,
      maskBinary: "11111111.11111111.11111111.11000000",
      isPrivate: true,
    });
  });
  it("공인 주소", () => expect(explainCidr("8.8.8.0/24").isPrivate).toBe(false));
});
