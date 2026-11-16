// API 와 DB 를 함께 시험한다. 스캐너는 가짜(scanFn)로 바꿔 끼운다.
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { app } from "../../src/app.js";
import { prisma } from "../../src/db.js";
import { clearAll } from "../../src/labLedger.js";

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
