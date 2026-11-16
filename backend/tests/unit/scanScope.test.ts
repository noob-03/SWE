import { describe, expect, it } from "vitest";
import { ScanScopeError, findAllowedSubnet } from "../../src/lib/scanScope.js";

const registered = [
  { id: 1, network: "10.10.10.0", prefix: 26 },
  { id: 2, network: "10.10.10.64", prefix: 27 },
];

describe("스캔 범위 제한", () => {
  it("등록된 서브넷과 정확히 같으면 허용", () => {
    expect(findAllowedSubnet("10.10.10.64/27", registered).id).toBe(2);
  });

  it.each([
    ["8.8.8.0/24", "남의 망"],
    ["192.168.0.0/24", "등록 안 된 사설망"],
    ["10.10.10.0/24", "등록된 서브넷을 포함하는 더 큰 범위"],
    ["10.10.10.0/27", "등록된 서브넷의 일부"],
    ["10.10.10.96/28", "등록되지 않은 이웃 범위"],
    ["0.0.0.0/0", "전체 인터넷"],
    ["10.10.10.5/26", "호스트 비트가 섞인 표기"],
    ["10.10.10.0", "프리픽스 없음"],
    ["evil.example.com", "주소가 아님"],
    ["", "빈 값"],
  ])("%s (%s) 는 거부", (cidr) => {
    expect(() => findAllowedSubnet(cidr, registered)).toThrow(ScanScopeError);
  });

  it("등록된 서브넷이 없으면 아무것도 스캔할 수 없다", () => {
    expect(() => findAllowedSubnet("10.10.10.0/26", [])).toThrow(ScanScopeError);
  });
});
