// 진단에서 찾은 문제를 고친 뒤, 다시 생기지 않도록 붙인 시험
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/db.js";
import { clearAll } from "../../src/labLedger.js";
import { parseCsv } from "../../src/lib/csv.js";
import { failStaleScans, runScan } from "../../src/services/scan.js";

const api = request(app);
beforeEach(() => clearAll(prisma));
afterAll(() => prisma.$disconnect());

async function makeSubnet(cidr = "10.10.10.0/28") {
  const dept = await api.post("/api/departments").send({ name: "시험부" });
  return (await api.post("/api/subnets").send({ departmentId: dept.body.id, name: "시험부망", cidr })).body as { id: number };
}
const host = (ip: string, mac: string) => ({ ip, mac, pingOk: true, arpOk: true });
const scanWith = (subnetId: number, hosts: ReturnType<typeof host>[]) => runScan(subnetId, async () => ({ hostsScanned: 14, hosts }));

describe("다른 웹사이트에서 온 요청 차단", () => {
  it("우리 화면이 아닌 출처(Origin)의 요청은 403 이고 아무것도 바뀌지 않는다", async () => {
    await makeSubnet();
    const res = await api.post("/api/scans/all").set("Origin", "https://evil.example");
    expect(res.status).toBe(403);
    expect((await api.delete("/api/subnets/1").set("Origin", "https://evil.example")).status).toBe(403);
    expect(await prisma.scanRun.count()).toBe(0);
    expect(await prisma.subnet.count()).toBe(1);
  });

  it("우리 화면의 출처와, Origin 이 없는 요청(curl·테스트)은 통과한다", async () => {
    expect((await api.get("/api/subnets").set("Origin", "http://localhost:5173")).status).toBe(200);
    expect((await api.get("/api/subnets")).status).toBe(200);
  });

  it("호스트 이름이 내 컴퓨터가 아니면 403 (DNS 리바인딩 방지)", async () => {
    expect((await api.get("/api/subnets").set("Host", "evil.example")).status).toBe(403);
    expect((await api.get("/api/subnets").set("Host", "localhost:4000")).status).toBe(200);
  });

  it("허용 헤더(CORS)를 내주지 않는다", async () => {
    const res = await api.options("/api/devices").set("Origin", "http://localhost:5173").set("Access-Control-Request-Method", "DELETE");
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("스캔 동시 실행 방지", () => {
  it("같은 서브넷을 스캔하는 중에 또 요청하면 409 이고, 끝난 뒤에는 다시 된다", async () => {
    const subnet = await makeSubnet();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const slow = runScan(subnet.id, async () => {
      await gate; // 스캐너가 아직 응답하지 않은 상태를 흉내 낸다
      return { hostsScanned: 14, hosts: [] };
    });
    await new Promise((r) => setTimeout(r, 200));

    await expect(runScan(subnet.id, async () => ({ hostsScanned: 14, hosts: [] }))).rejects.toThrow(/이미 스캔 중/);
    expect((await api.post("/api/scans").send({ subnetId: subnet.id })).status).toBe(409);

    release();
    expect((await slow).status).toBe("DONE");
    expect((await scanWith(subnet.id, [])).status).toBe("DONE");
    expect(await prisma.scanRun.count()).toBe(2);
  });

  it("서버가 스캔 도중 꺼져 남은 RUNNING 기록은 실패로 정리되어 다시 스캔할 수 있다", async () => {
    const subnet = await makeSubnet();
    await prisma.scanRun.create({ data: { subnetId: subnet.id, startedAt: new Date(Date.now() - 10 * 60_000) } });
    await expect(scanWith(subnet.id, [])).rejects.toThrow(/이미 스캔 중/);
    expect(await failStaleScans()).toBe(1);
    expect((await scanWith(subnet.id, [])).status).toBe("DONE");
  });
});

describe("스캐너 응답을 그대로 믿지 않는다", () => {
  it("MAC 표기가 달라도(대문자·하이픈) 같은 주소면 정상이다", async () => {
    const subnet = await makeSubnet();
    const d = (await api.post("/api/devices").send({ name: "pc", mac: "aa:bb:cc:dd:ee:01" })).body;
    await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.1" });
    const run = await scanWith(subnet.id, [host("10.10.10.1", "AA-BB-CC-DD-EE-01")]);
    expect(run.results[0]).toMatchObject({ verdict: "OK", observedMac: "aa:bb:cc:dd:ee:01" });
  });

  it("형식이 틀린 응답이면 스캔을 실패로 기록한다", async () => {
    const subnet = await makeSubnet();
    const run = await runScan(subnet.id, async () => ({ hostsScanned: 14, hosts: [{ ip: "엉터리", pingOk: true, arpOk: true, mac: null }] }));
    expect(run.status).toBe("FAILED");
    expect(await prisma.scanResult.count()).toBe(0);
  });
});

describe("미등록 장비 등록은 전부 아니면 전무", () => {
  it("그 사이 IP 가 다른 장비에 할당됐으면 장비도 만들어지지 않는다", async () => {
    const subnet = await makeSubnet();
    const scan = await scanWith(subnet.id, [host("10.10.10.7", "ee:ee:ee:ee:ee:07")]);
    const other = (await api.post("/api/devices").send({ name: "other" })).body;
    await api.post(`/api/devices/${other.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.7" });

    const res = await api.post(`/api/scan-results/${scan.results[0].id}/register`).send({ name: "late" });
    expect(res.status).toBe(409);
    expect(await prisma.device.findUnique({ where: { name: "late" } })).toBeNull();
    expect(await prisma.device.count()).toBe(1);
  });
});

describe("앞 스캔과 달라진 점", () => {
  it("새로 나타남·사라짐·판정 바뀜·MAC 바뀜을 구분한다", async () => {
    const subnet = await makeSubnet();
    const d = (await api.post("/api/devices").send({ name: "pc", mac: "aa:aa:aa:aa:aa:01" })).body;
    await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.1" });

    const first = await scanWith(subnet.id, [host("10.10.10.1", "aa:aa:aa:aa:aa:01"), host("10.10.10.5", "ee:ee:ee:ee:ee:05"), host("10.10.10.6", "ee:ee:ee:ee:ee:06")]);
    expect(first.changes).toBeNull(); // 첫 스캔은 비교할 것이 없다

    const second = await scanWith(subnet.id, [host("10.10.10.6", "ff:ff:ff:ff:ff:06"), host("10.10.10.9", "ee:ee:ee:ee:ee:09")]);
    expect(second.changes!.previousScanId).toBe(first.id);
    expect(second.changes!.items.map((c) => [c.ip, c.kind, c.before, c.after])).toEqual([
      ["10.10.10.1", "VERDICT_CHANGED", "OK", "NO_RESPONSE"],
      ["10.10.10.5", "DISAPPEARED", "UNREGISTERED", null],
      ["10.10.10.6", "MAC_CHANGED", "ee:ee:ee:ee:ee:06", "ff:ff:ff:ff:ff:06"],
      ["10.10.10.9", "APPEARED", null, "UNREGISTERED"],
    ]);

    const same = await scanWith(subnet.id, [host("10.10.10.6", "ff:ff:ff:ff:ff:06"), host("10.10.10.9", "ee:ee:ee:ee:ee:09")]);
    expect(same.changes!.items).toEqual([]);
  });
});

describe("그 밖의 보강", () => {
  it("스캔 결과를 CSV 로 내려받는다", async () => {
    const subnet = await makeSubnet();
    const scan = await scanWith(subnet.id, [host("10.10.10.7", "ee:ee:ee:ee:ee:07")]);
    const res = await api.get(`/api/scans/${scan.id}/export.csv`);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(parseCsv(res.text)).toEqual([
      ["IP", "판정", "장비(대장)", "ping", "ARP", "실제 MAC", "대장의 MAC", "설명"],
      ["10.10.10.7", "미등록", "", "응답", "응답", "ee:ee:ee:ee:ee:07", "", "대장에 없는 주소가 응답함"],
    ]);
  });

  it("IP 이력 조회는 잘못된 주소를 400 으로 거부한다", async () => {
    expect((await api.get("/api/ips/999.1.1.1/history")).status).toBe(400);
    expect((await api.get("/api/ips/10.10.10.1/history")).body).toEqual([]);
  });

  it("장애의 심각도·분류·제목을 고칠 수 있고, 상태는 건드리지 않는다", async () => {
    const created = (await api.post("/api/incidents").send({ title: "느림" })).body;
    const edited = (await api.patch(`/api/incidents/${created.id}`).send({ title: "인터넷 느림", severity: "HIGH", category: "네트워크" })).body;
    expect(edited).toMatchObject({ title: "인터넷 느림", severity: "HIGH", category: "네트워크", status: "OPEN", resolvedAt: null });
    expect((await api.patch(`/api/incidents/${created.id}`).send({ severity: "엉터리" })).status).toBe(400);
  });

  it("위험한 문자열은 그대로 글자로 저장된다(SQL·스크립트로 실행되지 않는다)", async () => {
    const name = `x'; DROP TABLE Device; -- <script>alert(1)</script>`;
    const d = (await api.post("/api/devices").send({ name: name.slice(0, 50) })).body;
    expect(d.name).toBe(name.slice(0, 50));
    expect(await prisma.device.count()).toBe(1);
    for (const cidr of ["10.10.10.0/28; rm -rf /", "$(reboot)/24", "10.10.10.0/28 && ping 8.8.8.8"]) {
      expect((await api.post("/api/scans").send({ cidr })).status, cidr).toBe(403);
    }
  });
});
