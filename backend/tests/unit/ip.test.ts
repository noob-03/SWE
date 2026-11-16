import { describe, expect, it } from "vitest";
import { formatCidr, isLocallyAdministeredMac, isPrivate, rangeToCidrs, toBinary, contains, intToIp, ipToInt, isInside, normalizeMac, overlaps, parseCidr, prefixToMask, usableRange } from "../../src/lib/ip.js";

describe("ipToInt / intToIp", () => {
  it.each([
    ["0.0.0.0", 0],
    ["10.10.10.1", 168430081],
    ["192.168.0.1", 3232235521],
    ["255.255.255.255", 4294967295],
  ])("%s <-> %d", (ip, n) => {
    expect(ipToInt(ip)).toBe(n);
    expect(intToIp(n)).toBe(ip);
  });

  it.each(["256.1.1.1", "1.2.3", "1.2.3.4.5", "a.b.c.d", "1.2.3.-4", ""])("잘못된 주소 %s 는 거부", (bad) => {
    expect(() => ipToInt(bad)).toThrow();
  });
});

describe("parseCidr", () => {
  it("네트워크·브로드캐스트를 계산한다", () => {
    const c = parseCidr("10.10.10.0/26");
    expect(intToIp(c.network)).toBe("10.10.10.0");
    expect(intToIp(c.broadcast)).toBe("10.10.10.63");
  });
  it("호스트 비트가 섞여 있으면 네트워크 주소로 내린다", () => {
    expect(intToIp(parseCidr("10.10.10.77/26").network)).toBe("10.10.10.64");
  });
  it("상위 비트가 1인 주소도 음수가 되지 않는다", () => {
    const c = parseCidr("192.168.255.0/24");
    expect(c.network).toBeGreaterThan(0);
    expect(intToIp(c.broadcast)).toBe("192.168.255.255");
  });
  it.each(["10.0.0.0", "10.0.0.0/33", "10.0.0/24", "abc"])("잘못된 표기 %s 는 거부", (bad) => {
    expect(() => parseCidr(bad)).toThrow();
  });
});

describe("마스크와 사용 가능 범위", () => {
  it.each([
    [24, "255.255.255.0"],
    [26, "255.255.255.192"],
    [27, "255.255.255.224"],
    [28, "255.255.255.240"],
    [30, "255.255.255.252"],
    [16, "255.255.0.0"],
  ])("/%d -> %s", (prefix, mask) => expect(prefixToMask(prefix)).toBe(mask));

  it("/26 은 호스트 62개", () => {
    const r = usableRange(parseCidr("10.10.10.64/26"));
    expect(r.count).toBe(62);
    expect(intToIp(r.first)).toBe("10.10.10.65");
    expect(intToIp(r.last)).toBe("10.10.10.126");
  });
  it("/30 은 호스트 2개", () => expect(usableRange(parseCidr("10.0.0.0/30")).count).toBe(2));
});

describe("포함·겹침", () => {
  const a = parseCidr("10.10.10.0/26");
  it("contains", () => {
    expect(contains(a, ipToInt("10.10.10.63"))).toBe(true);
    expect(contains(a, ipToInt("10.10.10.64"))).toBe(false);
  });
  it("이웃한 서브넷은 겹치지 않는다", () => expect(overlaps(a, parseCidr("10.10.10.64/27"))).toBe(false));
  it("큰 범위와 그 안의 범위는 겹친다", () => expect(overlaps(a, parseCidr("10.10.10.0/24"))).toBe(true));
  it("isInside", () => {
    expect(isInside(a, parseCidr("10.10.10.0/24"))).toBe(true);
    expect(isInside(parseCidr("10.10.10.0/24"), a)).toBe(false);
  });
});

describe("normalizeMac", () => {
  it.each(["AA:BB:CC:DD:EE:FF", "aa-bb-cc-dd-ee-ff", "aabb.ccdd.eeff", " aabbccddeeff "])("%s", (m) =>
    expect(normalizeMac(m)).toBe("aa:bb:cc:dd:ee:ff"),
  );
  it.each(["aa:bb:cc:dd:ee", "zz:bb:cc:dd:ee:ff", ""])("잘못된 MAC %s 는 거부", (m) => expect(() => normalizeMac(m)).toThrow());
});

describe("그 밖의 계산", () => {
  it.each([
    ["10.1.2.3", true],
    ["172.16.0.1", true],
    ["172.31.255.255", true],
    ["172.32.0.1", false],
    ["192.168.100.1", true],
    ["8.8.8.8", false],
  ])("사설 주소 %s -> %s", (ip, expected) => expect(isPrivate(ipToInt(ip))).toBe(expected));

  it("2진수 표기", () => expect(toBinary(ipToInt("255.255.255.192"))).toBe("11111111.11111111.11111111.11000000"));

  it("로컬 관리 MAC", () => {
    expect(isLocallyAdministeredMac("02:42:0a:0a:0a:0b")).toBe(true); // Docker 가 만든 주소
    expect(isLocallyAdministeredMac("00:11:22:33:44:55")).toBe(false);
  });

  it("범위를 CIDR 블록으로 쪼갠다", () => {
    const blocks = rangeToCidrs(ipToInt("10.10.10.112"), ipToInt("10.10.10.255")).map(formatCidr);
    expect(blocks).toEqual(["10.10.10.112/28", "10.10.10.128/25"]);
    expect(rangeToCidrs(ipToInt("10.0.0.0"), ipToInt("10.0.0.255")).map(formatCidr)).toEqual(["10.0.0.0/24"]);
    expect(rangeToCidrs(ipToInt("10.0.0.1"), ipToInt("10.0.0.2")).map(formatCidr)).toEqual(["10.0.0.1/32", "10.0.0.2/32"]);
    expect(rangeToCidrs(5, 4)).toEqual([]);
  });
});
