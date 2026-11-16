// 추가 기능 시험: 변경 이력, 장비 상태 규칙, CSV, 스캔 후속 조치, 연속 응답 없음, 통계
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/db.js";
import { clearAll } from "../../src/labLedger.js";
import { parseCsv } from "../../src/lib/csv.js";
import { runScan } from "../../src/services/scan.js";

const api = request(app);
const ACTOR = encodeURIComponent("이준영");

beforeEach(() => clearAll(prisma));
afterAll(() => prisma.$disconnect());

async function makeSubnet(cidr = "10.10.10.0/28", name = "시험부") {
  const dept = await api.post("/api/departments").send({ name });
  const subnet = await api.post("/api/subnets").send({ departmentId: dept.body.id, name: `${name}망`, cidr });
  return subnet.body as { id: number };
}
const scanWith = (subnetId: number, hosts: { ip: string; mac: string; pingOk?: boolean }[]) =>
  runScan(subnetId, async () => ({ hostsScanned: 14, hosts: hosts.map((h) => ({ pingOk: true, arpOk: true, ...h })) }));

describe("변경 이력", () => {
  it("등록·수정·할당·해제·삭제가 작업자 이름과 함께 남는다", async () => {
    const subnet = await makeSubnet();
    const d = (await api.post("/api/devices").set("x-actor", ACTOR).send({ name: "pc1", owner: "김" })).body;
    await api.patch(`/api/devices/${d.id}`).set("x-actor", ACTOR).send({ owner: "박", location: "3층" });
    const a = (await api.post(`/api/devices/${d.id}/allocations`).set("x-actor", ACTOR).send({ subnetId: subnet.id })).body;
    await api.delete(`/api/allocations/${a.id}`).set("x-actor", ACTOR);
    await api.delete(`/api/devices/${d.id}`).set("x-actor", ACTOR);

    const logs = (await api.get("/api/audit?entity=device")).body.reverse();
    expect(logs.map((l: { action: string }) => l.action)).toEqual(["장비 등록", "장비 수정", "IP 할당", "IP 해제", "장비 삭제"]);
    expect(logs.every((l: { actor: string }) => l.actor === "이준영")).toBe(true);
    expect(logs[1].summary).toContain("사용자: 김 → 박");
    expect(logs[1].summary).toContain("위치: (없음) → 3층");
    expect(logs[2].summary).toContain("10.10.10.1");
  });

  it("값이 바뀌지 않은 수정은 이력을 남기지 않고, 실패한 요청도 남기지 않는다", async () => {
    const d = (await api.post("/api/devices").send({ name: "pc1", owner: "김" })).body;
    await api.patch(`/api/devices/${d.id}`).send({ owner: "김" });
    await api.post("/api/devices").send({ name: "pc1" }); // 이름 중복 -> 409
    expect((await api.get("/api/audit")).body).toHaveLength(1);
  });
});

describe("장비 상태 규칙", () => {
  it("폐기한 장비에는 IP 를 줄 수 없다", async () => {
    const subnet = await makeSubnet();
    const d = (await api.post("/api/devices").send({ name: "old", status: "RETIRED" })).body;
    const res = await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id });
    expect(res.status).toBe(409);
  });

  it("IP 가 남아 있는 장비는 폐기 처리할 수 없다. 해제한 뒤에는 된다", async () => {
    const subnet = await makeSubnet();
    const d = (await api.post("/api/devices").send({ name: "pc1" })).body;
    const a = (await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id })).body;
    expect((await api.patch(`/api/devices/${d.id}`).send({ status: "RETIRED" })).status).toBe(409);
    await api.delete(`/api/allocations/${a.id}`);
    expect((await api.patch(`/api/devices/${d.id}`).send({ status: "RETIRED" })).status).toBe(200);
  });

  it("일부만 수정해도 다른 칸은 그대로다", async () => {
    const d = (await api.post("/api/devices").send({ name: "sv", type: "SERVER", status: "STORAGE", assetTag: "A-1", purchasedAt: "2024-03-02" })).body;
    const after = (await api.patch(`/api/devices/${d.id}`).send({ note: "메모" })).body;
    expect(after).toMatchObject({ type: "SERVER", status: "STORAGE", assetTag: "A-1", note: "메모" });
    expect(after.purchasedAt).toContain("2024-03-02");
  });
});

describe("CSV 가져오기·내보내기", () => {
  const HEADER = "이름,종류,상태,MAC,사용자,부서,제조사,모델,위치,자산번호,도입일,IP,비고";

  it("가져온 것을 내보내면 같은 내용이 나온다", async () => {
    await makeSubnet("10.10.10.0/28", "영업부");
    const csv = [
      HEADER,
      'pc-a,PC,사용 중,AA-BB-CC-00-00-01,김영업,영업부,한빛,데스크톱,3층,PC-1,2024-03-02,10.10.10.3,"쉼표, 있는 비고"',
      "sv-a,서버,,,,,,,,,,10.10.10.4;10.10.10.5,",
      "spare,PC,보관,,,,,,창고,PC-2,,,",
    ].join("\n");

    const dry = await api.post("/api/devices/import").send({ csv }); // 기본은 미리 검사
    expect(dry.body).toMatchObject({ ok: true, total: 3, created: 0 });
    expect(await prisma.device.count()).toBe(0);

    const done = await api.post("/api/devices/import").send({ csv, dryRun: false });
    expect(done.status).toBe(201);
    expect(done.body.created).toBe(3);

    const exported = parseCsv((await api.get("/api/devices/export.csv")).text);
    expect(exported[0].join(",")).toBe(HEADER);
    expect(exported[1]).toEqual(["pc-a", "PC", "사용 중", "aa:bb:cc:00:00:01", "김영업", "영업부", "한빛", "데스크톱", "3층", "PC-1", "2024-03-02", "10.10.10.3", "쉼표, 있는 비고"]);
    expect(exported[2][11]).toBe("10.10.10.4;10.10.10.5");
    expect(exported[3][2]).toBe("보관");
  });

  it("한 줄이라도 틀리면 아무것도 넣지 않고 줄마다 이유를 알려 준다", async () => {
    const subnet = await makeSubnet("10.10.10.0/28", "영업부");
    const existing = (await api.post("/api/devices").send({ name: "existing", mac: "aa:aa:aa:aa:aa:aa" })).body;
    await api.post(`/api/devices/${existing.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.1" });

    const csv = [
      "이름,종류,상태,MAC,부서,도입일,IP",
      "good,PC,,,,,10.10.10.2",
      "existing,PC,,,,,", // 이름 중복
      "bad-mac,PC,,zz:zz,,,", // 잘못된 MAC
      "dup-mac,PC,,AA:AA:AA:AA:AA:AA,,,", // MAC 중복
      "bad-type,냉장고,,,,,", // 모르는 종류
      "bad-dept,PC,,,없는부서,,", // 없는 부서
      "bad-date,PC,,,,2024/03/02,", // 날짜 모양
      "used-ip,PC,,,,,10.10.10.1", // 이미 할당된 IP
      "out-ip,PC,,,,,192.168.0.5", // 등록 안 된 서브넷
      "net-ip,PC,,,,,10.10.10.0", // 네트워크 주소
      "same-ip,PC,,,,,10.10.10.2", // 파일 안에서 IP 중복
      "good,PC,,,,,", // 파일 안에서 이름 중복
      "retired,PC,폐기,,,,10.10.10.9", // 폐기 장비에 IP
    ].join("\r\n");

    const res = await api.post("/api/devices/import").send({ csv, dryRun: false });
    expect(res.body.ok).toBe(false);
    expect(res.body.created).toBe(0);
    const failed = res.body.rows.filter((r: { errors: string[] }) => r.errors.length > 0);
    expect(failed.map((r: { line: number }) => r.line)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    expect(await prisma.device.count()).toBe(1); // 맞는 줄(good)도 넣지 않았다
  });

  it.each([["", "빈 파일"], ["이름\n", "머리글만"], ["종류,MAC\nPC,", "이름 칸 없음"], ["이름,전화번호\na,1", "모르는 칸"]])("%j (%s) 는 400", async (csv) => {
    expect((await api.post("/api/devices/import").send({ csv })).status).toBe(400);
  });
});

describe("스캔 결과 후속 조치", () => {
  it("미등록 장비를 대장에 등록하면 다음 스캔에서 정상이 된다", async () => {
    const subnet = await makeSubnet();
    const first = await scanWith(subnet.id, [{ ip: "10.10.10.7", mac: "ee:ee:ee:ee:ee:07" }]);
    const row = first.results[0];
    expect(row.verdict).toBe("UNREGISTERED");

    const res = await api.post(`/api/scan-results/${row.id}/register`).set("x-actor", ACTOR).send({ name: "found-pc" });
    expect(res.status).toBe(201);
    const device = await prisma.device.findUniqueOrThrow({ where: { name: "found-pc" }, include: { allocations: true } });
    expect(device.mac).toBe("ee:ee:ee:ee:ee:07");
    expect(device.allocations.map((a) => a.ip)).toEqual(["10.10.10.7"]);

    const second = await scanWith(subnet.id, [{ ip: "10.10.10.7", mac: "ee:ee:ee:ee:ee:07" }]);
    expect(second.results[0].verdict).toBe("OK");
    // 같은 결과로 한 번 더 등록하려 하면 거부되고, 반쯤 만들어진 장비가 남지 않는다.
    expect((await api.post(`/api/scan-results/${row.id}/register`).send({ name: "again" })).status).toBe(409);
    expect(await prisma.device.count()).toBe(1);
  });

  it("MAC 불일치를 실제 값으로 정리한다. 그 사이 대장이 바뀌었으면 거부한다", async () => {
    const subnet = await makeSubnet();
    const d = (await api.post("/api/devices").send({ name: "nas", mac: "aa:aa:aa:aa:aa:01" })).body;
    await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.1" });
    const scan = await scanWith(subnet.id, [{ ip: "10.10.10.1", mac: "bb:bb:bb:bb:bb:01" }]);
    const row = scan.results[0];
    expect(row.verdict).toBe("MAC_MISMATCH");

    expect((await api.post(`/api/scan-results/${row.id}/accept-mac`).send()).status).toBe(200);
    expect((await prisma.device.findUniqueOrThrow({ where: { id: d.id } })).mac).toBe("bb:bb:bb:bb:bb:01");
    // 이미 반영했으므로 같은 결과를 다시 반영할 수 없다(대장의 MAC 이 스캔 때와 다르다).
    expect((await api.post(`/api/scan-results/${row.id}/accept-mac`).send()).status).toBe(409);
  });

  it("정상·응답 없음 결과에는 후속 조치를 할 수 없다", async () => {
    const subnet = await makeSubnet();
    const d = (await api.post("/api/devices").send({ name: "pc" })).body;
    await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.1" });
    const scan = await scanWith(subnet.id, []);
    expect(scan.results[0].verdict).toBe("NO_RESPONSE");
    expect((await api.post(`/api/scan-results/${scan.results[0].id}/register`).send({ name: "x" })).status).toBe(400);
    expect((await api.post(`/api/scan-results/${scan.results[0].id}/accept-mac`).send()).status).toBe(400);
  });
});

describe("연속 응답 없음", () => {
  it("몇 번째 연속인지와 마지막 응답 시각을 알려 준다", async () => {
    const subnet = await makeSubnet();
    const d = (await api.post("/api/devices").send({ name: "pc", mac: "aa:aa:aa:aa:aa:01" })).body;
    await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.1" });
    const alive = [{ ip: "10.10.10.1", mac: "aa:aa:aa:aa:aa:01" }];

    const never = await scanWith(subnet.id, []);
    expect(never.results[0]).toMatchObject({ noResponseStreak: 1, lastSeenAt: null });

    const seen = await scanWith(subnet.id, alive);
    expect(seen.results[0]).toMatchObject({ verdict: "OK", noResponseStreak: 0 });

    await scanWith(subnet.id, []);
    await scanWith(subnet.id, []);
    const third = await scanWith(subnet.id, []);
    expect(third.results[0].noResponseStreak).toBe(3);
    expect(third.results[0].lastSeenAt).toEqual(seen.finishedAt);

    const detail = (await api.get(`/api/devices/${d.id}`)).body;
    expect(detail.scanResults).toHaveLength(5);
    expect(new Date(detail.lastSeenAt)).toEqual(seen.finishedAt);
    expect(await prisma.ipAllocation.count()).toBe(1); // 몇 번을 응답하지 않아도 지워지지 않는다
  });
});

describe("계산기·통계", () => {
  it("IP 계산기", async () => {
    const res = await api.get("/api/calc").query({ cidr: "192.168.1.130/25" });
    expect(res.body).toMatchObject({ cidr: "192.168.1.128/25", firstHost: "192.168.1.129", usableHosts: 126 });
    expect((await api.get("/api/calc").query({ cidr: "nope" })).status).toBe(400);
  });

  it("장애 통계: 평균 해결 시간과 분류별 건수", async () => {
    const t0 = new Date("2026-11-01T00:00:00Z");
    const mk = (category: string, hours: number | null) =>
      prisma.incident.create({
        data: { title: "x", category, occurredAt: t0, status: hours === null ? "OPEN" : "RESOLVED", resolvedAt: hours === null ? null : new Date(t0.getTime() + hours * 3_600_000) },
      });
    await mk("네트워크", 2);
    await mk("네트워크", 4);
    await mk("하드웨어", null);
    const stats = (await api.get("/api/incidents/stats")).body;
    expect(stats).toMatchObject({ total: 3, open: 1, resolved: 2, avgResolveHours: 3 });
    expect(stats.byCategory[0]).toEqual({ name: "네트워크", count: 2 });
  });
});
