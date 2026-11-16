// 화면 전체 흐름 시험: 진짜 브라우저로 화면을 눌러 보며 "화면 → API → DB → 스캐너"가 이어져 있는지 확인한다.
//
// 준비: docker compose up -d, 백엔드(npm run dev), 프런트엔드(npm run dev)를 켜고
//       backend 에서 npm run db:seed 로 예시 대장을 새로 넣은 뒤 실행한다. (대장 내용을 바꾸는 시험이다)
// 실행: cd e2e && npm install && npx playwright install chromium && node ui-check.cjs
//       화면 캡처는 docs/screenshots/ 에 저장된다.
const path = require("node:path");
const { chromium } = require("playwright");

const URL = process.env.APP_URL || "http://localhost:5173";
const SHOTS = path.join(__dirname, "..", "docs", "screenshots");
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1320, height: 860 }, deviceScaleFactor: 2 });
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  let promptAnswer = "sales-guest-laptop";
  page.on("dialog", (d) => (d.type() === "prompt" ? d.accept(promptAnswer) : d.accept()));
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const api = (p) => page.evaluate((u) => fetch(u).then((r) => r.json()), `/api${p}`);

  // 1. 현황: 화면의 숫자가 DB(API)와 같은가
  await page.goto(URL + "/");
  await page.getByText("서브넷별 현황").waitFor();
  await page.getByLabel("작업자 이름").fill("이준영");
  const dash = await api("/dashboard");
  const stats = await page.locator(".stat b").allInnerTexts();
  check("현황: 서브넷·장비 수가 DB 와 같다", stats[0] === String(dash.subnets.length) && stats[1] === String(dash.deviceCount), stats.slice(0, 2).join(", "));

  // 2. 서브넷 설계: VLSM 계산
  await page.goto(URL + "/subnets");
  await page.getByRole("button", { name: "계산하기" }).click();
  await page.getByText("이 설계를 대장에 등록").waitFor();
  const plan = await page.locator("section").first().locator("tbody").nth(1).innerText();
  check("서브넷 설계: 50·25·10대 → /26·/27·/28", ["10.10.10.0/26", "10.10.10.64/27", "10.10.10.96/28"].every((c) => plan.includes(c)));
  await page.getByText("계산 과정 보기").click();
  await page.getByRole("button", { name: "풀어 보기" }).click();
  await page.locator("table.kv").waitFor();
  check("IP 계산기: 10.10.10.77/26 → 10.10.10.64/26", (await page.locator("table.kv").innerText()).includes("10.10.10.64/26"));
  await shot("02-subnets");
  await page.getByRole("button", { name: "이 설계를 대장에 등록" }).click();
  await page.locator(".error").first().waitFor();
  check("서브넷 설계: 이미 등록된 범위와 겹치면 거부", (await page.locator(".error").first().innerText()).includes("겹칩니다"));

  // 3. 장비 등록과 IP 할당
  await page.goto(URL + "/devices");
  await page.locator("section").first().getByLabel("이름").fill("e2e-laptop");
  await page.locator("section").first().getByLabel("MAC 주소").fill("AA-BB-CC-00-0E-2E");
  await page.getByRole("button", { name: "등록", exact: true }).click();
  const row = page.locator("tr", { hasText: "e2e-laptop" });
  await row.waitFor();
  check("장비 등록: MAC 표기를 맞춰 저장", (await row.innerText()).includes("aa:bb:cc:00:0e:2e"));
  await row.getByRole("button", { name: "IP 할당" }).click();
  await row.getByRole("button", { name: "할당", exact: true }).click();
  await row.locator(".ip-line").waitFor();
  const autoIp = await row.locator(".ip-line code").innerText();
  check("IP 자동 할당: 가장 낮은 빈 주소", autoIp === "10.10.10.3", autoIp);
  await row.getByRole("button", { name: "IP 할당" }).click();
  await row.getByLabel("IP 주소").fill("10.10.10.11");
  await row.getByRole("button", { name: "할당", exact: true }).click();
  await page.locator(".error").waitFor();
  check("IP 중복 할당: 이미 쓰는 주소는 거부", (await page.locator(".error").innerText()).includes("이미 다른 장비에 할당"));
  await page.reload();
  await page.locator("tr", { hasText: "e2e-laptop" }).waitFor();
  check("새로고침 뒤에도 데이터가 남아 있다", (await page.locator("tr", { hasText: "e2e-laptop" }).innerText()).includes("10.10.10.3"));
  await page.getByLabel("검색").fill("창고");
  await page.waitForTimeout(300);
  check("장비 검색: '창고' → 3대", (await page.locator("h2", { hasText: "장비 목록" }).innerText()).includes("(3 /"));
  await page.getByLabel("검색").fill("");
  await shot("03-devices");

  // 4. 스캔과 대장 대조
  await page.goto(URL + "/scan");
  await page.getByRole("button", { name: "전체 스캔" }).click();
  await page.locator(".progress").waitFor();
  check("스캔: 진행 상태를 보여 준다", (await page.locator(".progress").innerText()).includes("번째"));
  await page.locator(".notice").waitFor({ timeout: 90000 });
  // 실습망에 심어 둔 4건(미등록 2, MAC 불일치 1, 응답 없음 1) + 방금 등록한 e2e-laptop(실제로는 없는 장비라 응답 없음) = 5건
  check("전체 스캔: 대장과 다른 곳 5건", (await page.locator(".notice").innerText()).includes("모두 5건"));

  await page.getByRole("button", { name: /개발부망/ }).click();
  await page.getByText(/대조 결과: 개발부망/).waitFor();
  await page.waitForFunction(() => !document.querySelector("button[disabled]"));
  let rows = await page.locator("section").nth(1).locator("tbody").first().locator("tr").allInnerTexts();
  check("개발부망: MAC 불일치 1건(dev-nas)과 미등록 1건(.90)", rows.length === 2 && rows[0].includes("MAC 불일치") && rows[0].includes("dev-nas") && rows[1].includes("미등록") && rows[1].includes("10.10.10.90"));
  await shot("04-scan");
  await page.getByRole("button", { name: "대장의 MAC 고치기" }).click();
  await page.getByText(/MAC 을 고쳤습니다/).waitFor({ timeout: 30000 });
  rows = await page.locator("section").nth(1).locator("tbody").first().locator("tr").allInnerTexts();
  check("MAC 고치기 뒤 다시 스캔하면 미등록 1건만 남는다", rows.length === 1 && rows[0].includes("10.10.10.90"));
  check("앞 스캔과 달라진 점: dev-nas 가 MAC 불일치 → 정상", (await page.locator("details.steps").innerText()).includes("10.10.10.81"));

  await page.getByRole("button", { name: /영업부망/ }).click();
  await page.getByText(/대조 결과: 영업부망/).waitFor();
  await page.waitForFunction(() => !document.querySelector("button[disabled]"));
  await page.getByRole("button", { name: "대장에 등록" }).click();
  await page.getByText(/등록했습니다/).waitFor({ timeout: 30000 });
  rows = await page.locator("section").nth(1).locator("tbody").first().locator("tr").allInnerTexts();
  check("미등록 장비(.30)를 등록하면 목록에서 빠지고, 실제로 없는 e2e-laptop 만 '응답 없음'으로 남는다", rows.length === 1 && rows[0].includes("e2e-laptop") && rows[0].includes("응답 없음"));

  await page.getByRole("button", { name: /총무부망/ }).click();
  await page.getByText(/대조 결과: 총무부망/).waitFor();
  await page.waitForFunction(() => !document.querySelector("button[disabled]"));
  const silent = await page.locator("section").nth(1).locator("tbody").first().innerText();
  check("총무부망: admin-pc3 는 '응답 없음'이고 연속 횟수가 나온다", silent.includes("응답 없음") && silent.includes("admin-pc3") && /\d번 연속/.test(silent));
  check("'응답 없음'에는 대장을 바꾸는 단추가 없다", !silent.includes("대장에 등록") && !silent.includes("삭제"));
  const ledger = await api("/devices");
  check("스캔 뒤에도 admin-pc3 의 IP 는 대장에 그대로다", ledger.find((d) => d.name === "admin-pc3").allocations[0].ip === "10.10.10.103");
  await shot("05-scan-noresponse");

  // 5. 서브넷 상세(주소 지도)
  await page.goto(URL + "/subnets");
  await page.getByRole("link", { name: "개발부망" }).click();
  await page.locator(".addr-map").waitFor();
  check("주소 지도: 미등록 주소(.90)가 표시된다", (await page.locator(".addr-map .cell.UNREGISTERED").innerText()) === "90");
  await shot("06-subnet-map");

  // 6. 장애·조치 이력
  await page.goto(URL + "/scan");
  await page.getByRole("button", { name: /개발부망/ }).click();
  await page.getByText(/대조 결과: 개발부망/).waitFor();
  await page.waitForFunction(() => !document.querySelector("button[disabled]"));
  await page.getByRole("link", { name: "장애로 기록" }).first().click();
  check("스캔 결과 → 장애 기록: IP 가 미리 채워진다", (await page.getByLabel("IP", { exact: true }).inputValue()) === "10.10.10.90");
  await page.getByRole("button", { name: "기록", exact: true }).click();
  const card = page.locator(".incident", { hasText: "10.10.10.90" }).first();
  await card.waitFor();
  await card.getByLabel("조치 내용").fill("개발부에 문의: 외부 협력사 노트북으로 확인, 반출 처리");
  await card.getByRole("button", { name: "조치하고 해결 처리" }).click();
  await card.locator(".badge.RESOLVED").waitFor();
  check("장애: 조치를 남기고 해결 처리", (await card.innerText()).includes("외부 협력사"));
  await page.getByLabel("장애 검색").fill("프린터");
  await page.waitForTimeout(300);
  check("장애 검색: '프린터'", (await page.locator(".incident").count()) >= 1 && (await page.locator(".incident").allInnerTexts()).every((t) => /프린터|복합기/.test(t)));
  await page.getByLabel("장애 검색").fill("");
  await shot("07-incidents");

  // 7. 장비 상세, 변경 이력
  await page.goto(URL + "/devices");
  await page.getByRole("link", { name: "dev-nas", exact: true }).click();
  await page.getByText("스캔에서 본 기록").waitFor();
  check("장비 상세: MAC 수정이 변경 이력에 작업자와 함께 남았다", /이준영[\s\S]*MAC 수정/.test(await page.locator("section").last().innerText()));
  await shot("08-device-detail");
  await page.goto(URL + "/audit");
  await page.locator("tbody tr").first().waitFor();
  check("변경 이력: 기록이 쌓였다", (await page.locator("tbody tr").count()) >= 5);
  await shot("09-audit");

  // 8. 현황(스캔 뒤) + 좁은 화면
  await page.goto(URL + "/");
  await page.getByText("최근 대장 변경").waitFor();
  await page.waitForTimeout(300);
  const after = await api("/dashboard");
  const shown = await page.locator(".stat b").allInnerTexts();
  const diffTotal = after.subnets.reduce((n, s) => n + (s.lastScan ? s.lastScan.noResponseCount + s.lastScan.unregisteredCount + s.lastScan.macMismatchCount : 0), 0);
  check("현황: '대장과 다른 곳'과 '미해결 장애'가 DB 와 같다", shown[3] === String(diffTotal) && shown[4] === String(after.openIncidents), `${shown[3]}, ${shown[4]}`);
  await shot("01-dashboard");
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(300);
  check("좁은 화면(390px)에서 가로로 넘치지 않는다", (await page.evaluate(() => document.documentElement.scrollWidth)) <= 390);

  check("브라우저 스크립트 오류 없음", pageErrors.length === 0, pageErrors.join(" | "));
  await browser.close();

  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length}개 중 ${results.length - failed}개 통과, ${failed}개 실패`);
  process.exit(failed ? 1 : 0);
})().catch((e) => {
  console.error("시험이 중단됨:", e);
  process.exit(1);
});
