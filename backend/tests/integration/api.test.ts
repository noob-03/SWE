// API 와 DB 를 함께 시험한다. 스캐너는 가짜(scanFn)로 바꿔 끼운다.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/db.js";
import { clearAll } from "../../src/labLedger.js";
import { runScan } from "../../src/services/scan.js";

const api = request(app);

beforeEach(() => clearAll(prisma));
afterAll(() => prisma.$disconnect());

async function makeSubnet(cidr = "10.10.10.0/28", name = "시험부") {
  const dept = await api.post("/api/departments").send({ name });
  const subnet = await api.post("/api/subnets").send({ departmentId: dept.body.id, name: `${name}망`, cidr });
  expect(subnet.status).toBe(201);
  return subnet.body as { id: number };
}
async function makeDevice(name: string, mac?: string) {
  const res = await api.post("/api/devices").send({ name, mac });
  expect(res.status).toBe(201);
  return res.body as { id: number };
}

describe("① 서브넷 설계", () => {
  const body = {
    base: "10.10.10.0/24",
    departments: [
      { name: "영업부", hosts: 50 },
      { name: "개발부", hosts: 25 },
      { name: "총무부", hosts: 10 },
    ],
  };

  it("계획을 미리 보고, 적용하면 부서와 서브넷이 만들어진다", async () => {
    const plan = await api.post("/api/vlsm/plan").send(body);
    expect(plan.body.subnets.map((s: { cidr: string }) => s.cidr)).toEqual(["10.10.10.0/26", "10.10.10.64/27", "10.10.10.96/28"]);
    expect(await prisma.subnet.count()).toBe(0); // plan 은 저장하지 않는다

    expect((await api.post("/api/vlsm/apply").send(body)).status).toBe(201);
    const list = await api.get("/api/subnets");
    expect(list.body.map((s: { cidr: string }) => s.cidr)).toEqual(["10.10.10.0/26", "10.10.10.64/27", "10.10.10.96/28"]);
  });

  it("같은 설계를 두 번 적용하면 겹침으로 거부되고 아무것도 추가되지 않는다", async () => {
    await api.post("/api/vlsm/apply").send(body);
    const again = await api.post("/api/vlsm/apply").send(body);
    expect(again.status).toBe(409);
    expect(await prisma.subnet.count()).toBe(3);
  });

  it("일부만 겹쳐도 전체가 취소된다(트랜잭션)", async () => {
    await makeSubnet("10.10.10.96/28", "기존부"); // 세 번째 서브넷 자리를 미리 차지
    const res = await api.post("/api/vlsm/apply").send(body);
    expect(res.status).toBe(409);
    expect(await prisma.subnet.count()).toBe(1);
    expect(await prisma.department.count()).toBe(1);
  });

  it("겹치는 서브넷은 등록할 수 없다", async () => {
    await makeSubnet("10.10.10.0/26");
    const dept = await prisma.department.findFirstOrThrow();
    for (const cidr of ["10.10.10.0/24", "10.10.10.32/27", "10.10.10.0/26"]) {
      const res = await api.post("/api/subnets").send({ departmentId: dept.id, name: "x", cidr });
      expect(res.status, cidr).toBe(409);
    }
    const ok = await api.post("/api/subnets").send({ departmentId: dept.id, name: "이웃", cidr: "10.10.10.64/26" });
    expect(ok.status).toBe(201);
  });

  it("주소가 모자란 설계는 400", async () => {
    const res = await api.post("/api/vlsm/plan").send({ base: "10.0.0.0/28", departments: [{ name: "A", hosts: 100 }] });
    expect(res.status).toBe(400);
  });
});

describe("② 장비 등록과 IP 할당", () => {
  it("자동 할당은 비어 있는 가장 낮은 주소를 준다", async () => {
    const subnet = await makeSubnet();
    const d1 = await makeDevice("pc1");
    const d2 = await makeDevice("pc2");
    const a1 = await api.post(`/api/devices/${d1.id}/allocations`).send({ subnetId: subnet.id });
    const a2 = await api.post(`/api/devices/${d2.id}/allocations`).send({ subnetId: subnet.id });
    expect([a1.body.ip, a2.body.ip]).toEqual(["10.10.10.1", "10.10.10.2"]);
  });

  it("이미 할당된 IP 를 다시 달라고 하면 409", async () => {
    const subnet = await makeSubnet();
    const d1 = await makeDevice("pc1");
    const d2 = await makeDevice("pc2");
    await api.post(`/api/devices/${d1.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.5" });
    const dup = await api.post(`/api/devices/${d2.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.5" });
    expect(dup.status).toBe(409);
    expect(await prisma.ipAllocation.count()).toBe(1);
  });

  it.each(["10.10.10.0", "10.10.10.15", "10.10.10.16", "192.168.0.1", "abc"])("줄 수 없는 주소 %s 는 400", async (ip) => {
    const subnet = await makeSubnet(); // 10.10.10.0/28: 호스트는 .1 ~ .14
    const d = await makeDevice("pc1");
    const res = await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id, ip });
    expect(res.status).toBe(400);
  });

  it("동시에 30개를 요청해도 IP 중복 할당은 0건이다", async () => {
    const subnet = await makeSubnet("10.10.10.0/27"); // 호스트 30개
    const devices = await Promise.all(Array.from({ length: 30 }, (_, i) => makeDevice(`pc${i}`)));

    const results = await Promise.all(devices.map((d) => api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id })));

    expect(results.map((r) => r.status)).toEqual(Array(30).fill(201));
    const ips = results.map((r) => r.body.ip as string);
    expect(new Set(ips).size).toBe(30); // 전부 서로 다른 주소
    expect(await prisma.ipAllocation.count()).toBe(30);
  });

  it("주소보다 요청이 많으면 남는 요청은 409 이고, 중복은 여전히 없다", async () => {
    const subnet = await makeSubnet("10.10.10.0/29"); // 호스트 6개
    const devices = await Promise.all(Array.from({ length: 10 }, (_, i) => makeDevice(`pc${i}`)));
    const results = await Promise.all(devices.map((d) => api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id })));
    const ok = results.filter((r) => r.status === 201);
    expect(ok).toHaveLength(6);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    expect(new Set(ok.map((r) => r.body.ip)).size).toBe(6);
  });

  it("같은 주소를 동시에 10번 요청하면 한 번만 성공한다", async () => {
    const subnet = await makeSubnet();
    const devices = await Promise.all(Array.from({ length: 10 }, (_, i) => makeDevice(`pc${i}`)));
    const results = await Promise.all(
      devices.map((d) => api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.9" })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(9);
  });

  it("MAC 은 표기를 맞춰 저장하고, 같은 MAC 은 한 장비에만 적을 수 있다", async () => {
    const created = await api.post("/api/devices").send({ name: "pc1", mac: "AA-BB-CC-DD-EE-01" });
    expect(created.body.mac).toBe("aa:bb:cc:dd:ee:01");
    const dup = await api.post("/api/devices").send({ name: "pc2", mac: "aa:bb:cc:dd:ee:01" });
    expect(dup.status).toBe(409);
    expect((await api.post("/api/devices").send({ name: "pc3", mac: "잘못된값" })).status).toBe(400);
  });

  it("할당이 남아 있는 서브넷은 지울 수 없다", async () => {
    const subnet = await makeSubnet();
    const d = await makeDevice("pc1");
    await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id });
    expect((await api.delete(`/api/subnets/${subnet.id}`)).status).toBe(409);
  });
});

describe("③ 스캔과 대장 대조", () => {
  it("등록되지 않은 범위의 스캔 요청은 403 이고 스캔 기록도 남지 않는다", async () => {
    await makeSubnet("10.10.10.0/28");
    for (const cidr of ["8.8.8.0/24", "10.10.10.0/24", "10.10.10.16/28", "10.10.10.3/28"]) {
      const res = await api.post("/api/scans").send({ cidr });
      expect(res.status, cidr).toBe(403);
    }
    expect(await prisma.scanRun.count()).toBe(0);
  });

  it("스캔 결과를 대장과 대조해 저장하고, 대장은 바꾸지 않는다", async () => {
    const subnet = await makeSubnet("10.10.10.0/28");
    const ok = await makeDevice("ok", "aa:aa:aa:aa:aa:01");
    const off = await makeDevice("off", "aa:aa:aa:aa:aa:02");
    const swapped = await makeDevice("swapped", "aa:aa:aa:aa:aa:03");
    await api.post(`/api/devices/${ok.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.1" });
    await api.post(`/api/devices/${off.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.2" });
    await api.post(`/api/devices/${swapped.id}/allocations`).send({ subnetId: subnet.id, ip: "10.10.10.3" });

    const fakeScanner = async () => ({
      hostsScanned: 14,
      hosts: [
        { ip: "10.10.10.1", pingOk: true, arpOk: true, mac: "aa:aa:aa:aa:aa:01" },
        { ip: "10.10.10.3", pingOk: true, arpOk: true, mac: "ff:ff:ff:ff:ff:03" },
        { ip: "10.10.10.9", pingOk: false, arpOk: true, mac: "ee:ee:ee:ee:ee:09" },
        { ip: "172.16.0.1", pingOk: true, arpOk: true, mac: "11:11:11:11:11:11" }, // 범위 밖: 버려야 한다
      ],
    });
    const run = await runScan(subnet.id, fakeScanner);

    expect(run.status).toBe("DONE");
    expect(run.results.map((r) => [r.ip, r.verdict])).toEqual([
      ["10.10.10.1", "OK"],
      ["10.10.10.2", "NO_RESPONSE"],
      ["10.10.10.3", "MAC_MISMATCH"],
      ["10.10.10.9", "UNREGISTERED"],
    ]);
    expect(run).toMatchObject({ okCount: 1, noResponseCount: 1, unregisteredCount: 1, macMismatchCount: 1 });

    // 응답이 없던 장비도, MAC 이 달랐던 장비도 대장에 그대로 남아 있다.
    expect(await prisma.ipAllocation.count()).toBe(3);
    expect((await prisma.device.findUniqueOrThrow({ where: { id: swapped.id } })).mac).toBe("aa:aa:aa:aa:aa:03");
  });

  it("자동 할당은 마지막 스캔에서 미등록 장비가 쓰고 있던 주소를 피한다", async () => {
    const subnet = await makeSubnet("10.10.10.0/28");
    await runScan(subnet.id, async () => ({
      hostsScanned: 14,
      hosts: [{ ip: "10.10.10.1", pingOk: true, arpOk: true, mac: "ee:ee:ee:ee:ee:01" }],
    }));
    const d = await makeDevice("new-pc");
    const res = await api.post(`/api/devices/${d.id}/allocations`).send({ subnetId: subnet.id });
    expect(res.body.ip).toBe("10.10.10.2");
  });

  it("스캐너가 실패하면 FAILED 로 기록하고 대장은 그대로다", async () => {
    const subnet = await makeSubnet();
    const run = await runScan(subnet.id, async () => {
      throw new Error("스캐너 꺼짐");
    });
    expect(run.status).toBe("FAILED");
    expect(run.error).toMatch(/스캐너 꺼짐/);
    expect(run.results).toHaveLength(0);
  });
});

describe("④ 장애·조치 이력", () => {
  it("장애를 등록하고, 조치를 쌓고, 해결로 닫는다", async () => {
    const d = await makeDevice("printer");
    const created = await api.post("/api/incidents").send({ title: "인쇄 불가", deviceId: d.id, ip: "10.10.10.20" });
    expect(created.status).toBe(201);
    expect(created.body.status).toBe("OPEN");

    await api.post(`/api/incidents/${created.body.id}/actions`).send({ note: "케이블 확인", actor: "이준영" });
    const done = await api.post(`/api/incidents/${created.body.id}/actions`).send({ note: "드라이버 재설치", resolve: true });
    expect(done.body.status).toBe("RESOLVED");
    expect(done.body.resolvedAt).not.toBeNull();
    expect(done.body.actions.map((a: { note: string }) => a.note)).toEqual(["케이블 확인", "드라이버 재설치"]);

    expect((await api.get("/api/incidents?status=OPEN")).body).toHaveLength(0);
    expect((await api.get(`/api/incidents?deviceId=${d.id}`)).body).toHaveLength(1);
  });

  it("장비를 지워도 장애 이력은 남는다", async () => {
    const d = await makeDevice("old-pc");
    await api.post("/api/incidents").send({ title: "부팅 불가", deviceId: d.id });
    await api.delete(`/api/devices/${d.id}`);
    const list = await api.get("/api/incidents");
    expect(list.body).toHaveLength(1);
    expect(list.body[0].deviceId).toBeNull();
  });

  it("제목 없는 장애, 없는 장비는 거부", async () => {
    expect((await api.post("/api/incidents").send({ title: "" })).status).toBe(400);
    expect((await api.post("/api/incidents").send({ title: "x", deviceId: 99999 })).status).toBe(404);
  });
});
