// 실습망 시험: 진짜 스캐너 컨테이너로 Docker 실습망을 스캔해서 보고서의 성공 기준을 확인한다.
// 먼저 저장소 루트에서 `docker compose up -d` 로 실습망을 띄워야 한다.
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/db.js";
import { resetToLabLedger } from "../../src/labLedger.js";

const api = request(app);
type Row = { ip: string; verdict: string; pingOk: boolean; arpOk: boolean };
const rows: Row[] = [];
let allocationsBefore = 0;

beforeAll(async () => {
  await resetToLabLedger(prisma);
  allocationsBefore = await prisma.ipAllocation.count();
  for (const cidr of ["10.10.10.0/26", "10.10.10.64/27", "10.10.10.96/28"]) {
    const res = await api.post("/api/scans").send({ cidr });
    expect(res.body.status, res.body.error).toBe("DONE");
    rows.push(...res.body.results);
  }
});
afterAll(() => prisma.$disconnect());

const ipsWith = (verdict: string) => rows.filter((r) => r.verdict === verdict).map((r) => r.ip);

describe("실습망 스캔과 대장 대조", () => {
  it("미등록 장비 탐지 100%: 대장에 없는 장비 2대를 모두, 그리고 그 2대만 찾는다", () => {
    expect(ipsWith("UNREGISTERED")).toEqual(["10.10.10.30", "10.10.10.90"]);
  });

  it("MAC 불일치: dev-nas 만 걸린다", () => {
    expect(ipsWith("MAC_MISMATCH")).toEqual(["10.10.10.81"]);
  });

  it("응답 없음: 컨테이너가 없는 admin-pc3 만 걸린다", () => {
    expect(ipsWith("NO_RESPONSE")).toEqual(["10.10.10.103"]);
  });

  it("ping 을 막은 장비 2대는 ARP 로 확인되어 '응답 없음'이 아니다", () => {
    for (const ip of ["10.10.10.14", "10.10.10.102"]) {
      expect(rows.find((r) => r.ip === ip)).toMatchObject({ verdict: "OK", pingOk: false, arpOk: true });
    }
  });

  it("대장의 주소 20개 중 MAC 불일치 1개와 응답 없음 1개를 뺀 18개는 모두 OK", () => {
    expect(allocationsBefore).toBe(20);
    expect(ipsWith("OK")).toHaveLength(18);
  });

  it("'없음' 오표시 0건: 스캔 뒤에도 대장의 할당은 하나도 지워지지 않았다", async () => {
    expect(await prisma.ipAllocation.count()).toBe(allocationsBefore);
    expect(await prisma.ipAllocation.findUnique({ where: { ip: "10.10.10.103" } })).not.toBeNull();
  });

  it("스캐너를 직접 불러도 실습망 밖은 거부하고, 브라우저에서 온 요청과 겹치는 스캔도 거부한다", async () => {
    const url = `${process.env.SCANNER_URL}/scan`;
    const post = (body: string, headers: Record<string, string>) => fetch(url, { method: "POST", body, headers });
    const json = { "content-type": "application/json" };

    expect((await post('{"cidr":"8.8.8.0/24"}', json)).status).toBe(403);
    expect((await post('{"cidr":"10.10.10.0/24"}', json)).status).toBe(403); // 실습망 세 개를 합친 더 큰 범위
    expect((await post('{"cidr":"10.10.10.0/26"}', { ...json, origin: "https://evil.example" })).status).toBe(403);
    expect((await post('{"cidr":"10.10.10.0/26"}', { "content-type": "text/plain" })).status).toBe(415);
    expect((await post("x".repeat(5000), json)).status).toBe(413);

    // 두 스캔을 동시에 보내면 하나만 받아들인다.
    const both = await Promise.all([post('{"cidr":"10.10.10.0/26"}', json), post('{"cidr":"10.10.10.64/27"}', json)]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
  });

  it("실습망 밖의 범위는 스캔을 거부한다", async () => {
    for (const cidr of ["8.8.8.0/24", "192.168.0.0/24", "10.10.10.0/24", "172.17.0.0/16"]) {
      expect((await api.post("/api/scans").send({ cidr })).status, cidr).toBe(403);
    }
  });
});
