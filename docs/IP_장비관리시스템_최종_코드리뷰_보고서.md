# IP·장비 관리 시스템 최종 코드 리뷰 보고서

충북대학교 소프트웨어학부 이준영 · 2026-11-16 기준 · 저장소 `noob-03/SWE`

이 보고서는 "이 시스템의 어느 파일의 어느 함수가 무엇을 왜 그렇게 하는지"를 설명하기 위한 문서다.
코드 인용 위의 `파일:줄` 은 이 보고서를 쓴 시점의 위치다.

## 1. 프로젝트 개요

작은 회사 전산실에서 엑셀로 관리하던 IP 대장을 대신하는 웹 시스템이다. 대장(누가 어떤 IP 를 쓰는가)을 DB 에 두고,
실습망을 실제로 스캔해서 대장과 어긋난 곳을 찾아 준다.

| 구분 | 기능 |
| --- | --- |
| 핵심 ① | 부서별 서브넷 설계 (VLSM) |
| 핵심 ② | 장비 등록과 IP 할당 (중복 방지) |
| 핵심 ③ | ping·ARP 스캔과 대장 대조 (정상 / 응답 없음 / 미등록 / MAC 불일치) |
| 핵심 ④ | 장애·조치 이력 |
| 추가 | 변경 이력, 장비 상세, CSV 가져오기·내보내기, 스캔 후속 조치, 앞 스캔과의 비교, IP 계산기, 주소 지도, 장애 통계 |

규모: 백엔드 약 1,500줄, 스캐너 190줄, 프런트엔드 약 1,650줄, 테스트 약 1,100줄 + 화면 시험 170줄.

## 2. 개발 목적과 문제 정의

엑셀 대장의 문제는 "적어 둔 것"과 "실제 망"이 서로 확인되지 않는다는 데 있다.

| 엑셀 대장에서 생기는 일 | 이 시스템의 답 |
| --- | --- |
| 같은 IP 를 두 사람에게 적어 준다 | DB 의 유일성 제약이 두 번째 할당을 거부한다 (12절) |
| 대장에 없는 장비가 망에 붙어 있다 | 스캔이 '미등록'으로 찾아낸다 (15절) |
| 장비를 바꿨는데 대장은 옛 MAC 이다 | 스캔이 'MAC 불일치'로 찾아낸다 |
| 서브넷을 손으로 나누다 범위가 겹친다 | VLSM 계산과 겹침 검사 (11절) |
| 누가 언제 그 줄을 바꿨는지 모른다 | 변경 이력 (20절) |
| 장애 기록이 메신저와 메모에 흩어진다 | 장애·조치 이력 (16절) |

범위는 Docker 실습망으로 한정했다. IPv6, DHCP 연동, SNMP, 실제 회사망 적용은 처음부터 제외했다.

## 3. 전체 기술 스택

| 층 | 기술 | 고른 이유 |
| --- | --- | --- |
| 화면 | React 19, TypeScript, Vite, react-router | 화면 5~6개짜리 관리 도구에 충분하고, 타입으로 API 응답 모양을 고정할 수 있다 |
| 서버 | Node.js 22, Express 5, zod | Express 5 는 async 핸들러의 오류를 자동으로 오류 처리기로 넘긴다. zod 로 입력을 검증한다 |
| DB 접근 | Prisma 6 | 스키마 파일 하나가 테이블 정의·마이그레이션·타입의 근거가 된다 (10절) |
| DB | MySQL 8.4 | 유일성 제약, 외래 키, 행 잠금(`FOR UPDATE`), 트랜잭션이 이 프로젝트의 핵심 규칙을 지킨다 |
| 스캐너 | Node.js(기본 모듈만), busybox 의 `ping`·`arping` | 외부 패키지 없이 컨테이너 하나로 끝난다 |
| 실습망 | Docker Compose | 부서망 3개와 장비 15대를 파일 하나로 재현한다 |
| 테스트 | Vitest, supertest, Playwright | 계산·API·실습망·화면을 각각 시험한다 |

## 4. 시스템 아키텍처

```mermaid
flowchart LR
    B[브라우저<br/>React 화면] -->|/api 요청| V[Vite 개발 서버<br/>5173 프록시]
    V --> E[Express 서버<br/>127.0.0.1:4000]
    E -->|Prisma| M[(MySQL<br/>대장 DB)]
    E -->|HTTP POST /scan| S[스캐너 컨테이너<br/>4100]
    S -->|ping · arping| N1[영업부망<br/>10.10.10.0/26]
    S --> N2[개발부망<br/>10.10.10.64/27]
    S --> N3[총무부망<br/>10.10.10.96/28]
```

**왜 스캐너가 따로 있는가.** ARP 는 같은 L2 구간(같은 서브넷) 안에서만 오간다. 백엔드가 내 PC 에서 돌면 Docker 부서망의
ARP 를 볼 수 없다. 그래서 스캐너만 세 부서망에 모두 붙인 컨테이너로 만들고, 백엔드는 HTTP 로 "이 범위를 스캔해 달라"고 부탁한다.
`docker-compose.yml` 에서 스캐너가 네트워크 세 개에 주소를 하나씩 갖는 것이 이 때문이다.

**백엔드 안의 층.**

| 층 | 위치 | 하는 일 | DB·네트워크 |
| --- | --- | --- | --- |
| 라우트 | `backend/src/routes/` | 요청을 읽고 검증하고 응답한다 | 간단한 조회만 직접 |
| 서비스 | `backend/src/services/` | 트랜잭션이 필요한 일 (할당, 스캔, 서브넷 등록, CSV 가져오기) | 사용 |
| 계산 | `backend/src/lib/` | IP 계산, VLSM, 대조, 스캔 범위, CSV | 사용하지 않음 (순수 함수) |

계산을 순수 함수로 떼어 놓은 덕분에, 서브넷 계산과 대조 판정은 DB 나 Docker 없이 0.5초 안에 105개 테스트로 확인된다.

## 5. 프로젝트 디렉터리 구조

```
docker-compose.yml        실습망: MySQL + 스캐너 + 부서망 3개 + 장비 컨테이너 15대
scanner/scanner.js        스캐너 (ping·arping → JSON)
backend/
  prisma/schema.prisma    데이터 구조의 근거
  prisma/migrations/      스키마 변경 이력 (SQL)
  prisma/seed.ts          예시 대장 넣기
  src/app.ts              Express 앱 조립, 공통 오류 처리
  src/server.ts           서버 시작 (127.0.0.1 전용)
  src/security.ts         다른 사이트에서 온 요청 차단
  src/audit.ts            변경 이력 남기기
  src/errors.ts           HTTP 오류 도우미
  src/lib/                ip · vlsm · reconcile · scanScope · csv
  src/services/           allocation · scan · scannerClient · subnets · deviceCsv
  src/routes/             dashboard · subnets · devices · scans · incidents · audit
  src/labLedger.ts        실습망에 맞춘 예시 대장
  tests/unit · integration · lab
frontend/src/
  api.ts                  API 호출, 응답 타입, 데이터 불러오기 훅
  main.tsx                메뉴와 화면 경로
  ui.tsx                  공통 부품 (판정 배지, 오류 상자)
  pages/                  화면 8개
e2e/ui-check.cjs          브라우저 전체 흐름 시험
docs/                     이 보고서, API 명세, 데이터 구조, 테스트 결과, 학습 가이드, 발표 자료
```

## 6. 프런트엔드 구조와 주요 컴포넌트

| 파일 | 화면 | 부르는 API |
| --- | --- | --- |
| `pages/DashboardPage.tsx` | 현황 | `GET /dashboard` |
| `pages/SubnetsPage.tsx` | 서브넷 설계, IP 계산기, 서브넷 목록 | `POST /vlsm/plan`, `/vlsm/apply`, `GET /calc`, `GET·DELETE /subnets` |
| `pages/SubnetDetailPage.tsx` | 주소 지도 | `GET /subnets/:id` |
| `pages/DevicesPage.tsx` | 장비 등록·목록·검색, IP 할당, CSV | `GET·POST·DELETE /devices`, `/devices/:id/allocations`, `/devices/import` |
| `pages/DeviceDetailPage.tsx` | 장비 상세·수정 | `GET·PATCH /devices/:id` |
| `pages/ScanPage.tsx` | 스캔, 대조 결과, 후속 조치 | `POST /scans`, `GET /scans/:id`, `/scan-results/:id/…` |
| `pages/IncidentsPage.tsx` | 장애 기록·조치·통계 | `/incidents…` |
| `pages/AuditPage.tsx` | 변경 이력 | `GET /audit` |

모든 화면은 `api.ts` 의 두 함수만으로 서버와 이야기한다.

`frontend/src/api.ts:178-193`

```ts
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  // 헤더에는 한글을 그대로 넣을 수 없어 encodeURIComponent 로 바꿔 보낸다(변경 이력에 남는 이름).
  if (getActor()) headers["x-actor"] = encodeURIComponent(getActor());
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({ error: `서버 응답을 읽을 수 없습니다 (${res.status})` }));
  if (!res.ok) throw new Error(data.error ?? `요청 실패 (${res.status})`);
  return data as T;
}

```

- 서버가 준 오류 문장(`{ error: "…" }`)을 그대로 `Error` 로 던지기 때문에, 화면은 `catch` 해서 `<ErrorBox>` 에 보여 주기만 하면 된다.
  "10.10.10.11 은(는) 이미 다른 장비에 할당되어 있습니다" 같은 문장은 화면이 아니라 서버가 만든다.
- `x-actor` 헤더는 변경 이력에 남을 작업자 이름이다. HTTP 헤더에는 한글을 그대로 넣을 수 없어 `encodeURIComponent` 로 바꾼다.

`frontend/src/api.ts:196-217`

```ts
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(path !== null);
  // 요청마다 번호를 매겨, 늦게 도착한 옛 응답이 새 응답을 덮어쓰지 않게 한다.
  // (예: 거르기 조건을 빠르게 두 번 바꿨을 때 첫 번째 응답이 나중에 오는 경우)
  const latest = useRef(0);
  const reload = useCallback(() => {
    if (path === null) return;
    const ticket = ++latest.current;
    api<T>("GET", path)
      .then((d) => {
        if (ticket !== latest.current) return;
        setData(d);
        setError(null);
      })
      .catch((e: Error) => ticket === latest.current && setError(e.message))
      .finally(() => ticket === latest.current && setLoading(false));
  }, [path]);
  useEffect(reload, [reload]);
  return { data, error, loading, reload };
}
```

`useLoad` 는 "화면이 열리면 GET 으로 불러오고, 바꾼 뒤에는 `reload()` 로 다시 불러온다"는 패턴을 한 번만 적기 위한 훅이다.
`latest` 번호는 진단에서 고친 부분이다(늦게 도착한 옛 응답이 새 응답을 덮어쓰지 않게 한다).

화면에 임시 데이터나 하드코딩된 목록은 없다. 예외는 선택지(장비 종류, 장애 분류)의 한글 이름표뿐이다.

## 7. 백엔드 구조와 주요 모듈

`app.ts` 가 앱을 조립한다. 순서가 곧 요청이 지나가는 순서다.

`backend/src/app.ts:12-21`

```ts
export const app = express();
// 화면은 Vite 프록시를 거쳐 같은 출처로 /api 를 부르므로 CORS 허용 헤더는 필요 없다.
// 오히려 다른 사이트에서 온 요청을 적극적으로 거부한다(security.ts).
app.use(guardBrowserRequests);
app.use(express.json({ limit: "1mb" })); // CSV 가져오기를 위해 조금 넉넉하게

app.use("/api", dashboard, subnets, devices, scans, incidents, auditLog);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "없는 경로입니다" });
});
```

1. `guardBrowserRequests` — 다른 사이트에서 온 요청을 먼저 거른다 (17절).
2. `express.json` — 본문을 JSON 으로 읽는다.
3. 라우터들 — 경로에 맞는 처리기를 실행한다.
4. 어느 것에도 안 맞으면 404.

오류는 한곳으로 모인다.

`backend/src/app.ts:24-37`

```ts
const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
  } else if (err instanceof ZodError) {
    const first = err.issues[0];
    res.status(400).json({ error: `입력이 올바르지 않습니다: ${first.path.join(".")} - ${first.message}` });
  } else if (err instanceof SyntaxError) {
    res.status(400).json({ error: "JSON 형식이 아닙니다" });
  } else {
    console.error(err);
    res.status(500).json({ error: "서버 오류" });
  }
};
app.use(onError);
```

라우트와 서비스는 실패하면 그냥 `throw` 한다. `HttpError` 는 상태 코드와 문장을 가진 오류이고(`errors.ts`), zod 가 던진 검증 오류는 400,
그 밖의 예상하지 못한 오류는 내용을 숨기고 500 "서버 오류"만 돌려준다(내부 정보가 응답으로 새지 않게).

## 8. API 설계와 데이터 전달 과정

전체 목록은 [API 명세](api.md)에 있다. 여기서는 "IP 할당" 한 번이 지나가는 길을 따라간다.

| 단계 | 위치 | 일어나는 일 |
| --- | --- | --- |
| 1 | `DevicesPage.tsx` `AssignForm` | 사용자가 서브넷을 고르고 '할당'을 누른다 (IP 칸은 비워 둠) |
| 2 | `api.ts` `api()` | `POST /api/devices/7/allocations` 본문 `{"subnetId":1,"ip":""}` |
| 3 | Vite 프록시 | `/api` 요청을 `127.0.0.1:4000` 으로 넘긴다 (`vite.config.ts`) |
| 4 | `security.ts` | Origin 이 `http://localhost:5173` 이므로 통과 |
| 5 | `routes/devices.ts` | zod 로 본문 검증, `idParam` 으로 `7` 을 숫자로 |
| 6 | `services/allocation.ts` | 트랜잭션: 서브넷 잠금 → 빈 주소 찾기 → INSERT |
| 7 | `audit.ts` | "10.10.10.3 할당 (자동)" 을 변경 이력에 기록 |
| 8 | 응답 | `201 {"id":21,"ip":"10.10.10.3",…}` |
| 9 | `DevicesPage.tsx` `run()` | `devices.reload()` 로 목록을 다시 불러와 화면에 반영 |

실패하면 6단계에서 `conflict(...)` 가 던져지고 → `onError` 가 `409 {"error":"…"}` 로 바꾸고 → `api()` 가 `Error` 로 던지고 →
`run()` 이 받아 `<ErrorBox>` 에 문장을 보여 준다.

상태 코드는 뜻이 정해져 있다: 400 입력 오류, 403 스캔 범위·출처 거부, 404 없는 대상, 409 대장의 규칙과 충돌.

## 9. 데이터베이스 구조와 ERD

ERD 와 제약 조건 표는 [데이터 구조](database.md)에 있다. 표는 9개다.

| 표 | 한 줄의 뜻 |
| --- | --- |
| `Department` | 부서 |
| `Subnet` | 부서망 (주소를 문자열과 정수 두 가지로 저장) |
| `Device` | 장비 한 대 |
| `IpAllocation` | "이 IP 는 이 장비 것" — 대장의 핵심 |
| `ScanRun` | 스캔 한 번 |
| `ScanResult` | 스캔 한 번에서 주소 하나의 대조 결과 (그때의 장비 이름·MAC 을 복사해 둔 스냅숏) |
| `Incident` / `IncidentAction` | 장애 한 건 / 조치 한 줄 |
| `AuditLog` | 대장을 바꾼 작업 한 번 |

`backend/prisma/schema.prisma:80-93`

```prisma
// "이 IP 는 이 장비 것" 이라는 대장의 한 줄.
model IpAllocation {
  id        Int      @id @default(autoincrement())
  ip        String   @unique @db.VarChar(15) // IP 중복 할당을 DB 가 막는다
  ipInt     Int      @db.UnsignedInt
  createdAt DateTime @default(now())

  subnet   Subnet @relation(fields: [subnetId], references: [id])
  subnetId Int
  device   Device @relation(fields: [deviceId], references: [id], onDelete: Cascade)
  deviceId Int

  @@index([subnetId, ipInt])
}
```

- `ip @unique` 한 줄이 "IP 중복 할당 0건"의 마지막 방어선이다.
- `ipInt` 는 범위 비교와 숫자 순서 정렬에 쓴다. 문자열로 정렬하면 `10.10.10.100` 이 `10.10.10.9` 보다 앞에 온다.
- `onDelete: Cascade` — 장비를 지우면 그 장비의 IP 가 해제된다. 반대로 서브넷 쪽에는 Cascade 가 없어서, 할당이 남은 서브넷은 지워지지 않는다.

## 10. Prisma ORM 의 역할

Prisma 는 이 프로젝트에서 세 가지 일을 한다.

1. **스키마가 곧 테이블 정의다.** `schema.prisma` 를 고치고 마이그레이션을 만들면 `prisma/migrations/` 에 SQL 이 생긴다.
   지금까지 2개(`init`, `device_details_audit`)가 있고, `npm run db:migrate` 가 순서대로 적용한다.
2. **타입을 만들어 준다.** `prisma.device.findMany()` 의 결과는 스키마에서 만들어진 타입이라, 없는 칸을 쓰면 컴파일이 안 된다.
3. **쿼리를 매개변수로 보낸다.** 사용자 입력이 SQL 문자열에 붙지 않으므로 SQL 삽입이 되지 않는다.
   직접 SQL 을 쓰는 두 곳(`FOR UPDATE` 잠금)도 `` tx.$queryRaw`… ${subnetId}` `` 꼴이라 값이 매개변수로 넘어간다.

Prisma 가 해 주지 못해 직접 한 것: 행 잠금(`SELECT … FOR UPDATE`), 서브넷 겹침 검사, 오류 코드(P2002 유일성 위반, P2003 외래 키, P2025 없음)를
사람이 읽을 문장으로 바꾸는 일.

## 11. 서브넷 설계와 VLSM 계산 원리

IP 는 계산할 때 32비트 정수로 바꾼다.

`backend/src/lib/ip.ts:10-19`

```ts
export function ipToInt(ip: string): number {
  const parts = ip.trim().split(".");
  if (parts.length !== 4) throw new Error(`잘못된 IP 주소: ${ip}`);
  let n = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part) || Number(part) > 255) throw new Error(`잘못된 IP 주소: ${ip}`);
    n = n * 256 + Number(part); // 비트 연산(<<) 은 부호가 생기므로 곱셈으로 쌓는다
  }
  return n;
}
```

`<<` 같은 비트 연산을 쓰지 않고 곱셈으로 쌓은 이유: JavaScript 의 비트 연산은 결과를 부호 있는 32비트로 다루기 때문에
`192.168.0.1` 처럼 첫 비트가 1인 주소가 음수가 된다. 테스트 "상위 비트가 1인 주소도 음수가 되지 않는다"가 이것을 지킨다.

`backend/src/lib/ip.ts:32-40`

```ts
export function parseCidr(text: string): Cidr {
  const m = /^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/.exec(text.trim());
  if (!m) throw new Error(`잘못된 CIDR 표기: ${text}`);
  const prefix = Number(m[2]);
  if (prefix > 32) throw new Error(`잘못된 프리픽스: ${text}`);
  const size = blockSize(prefix);
  const network = Math.floor(ipToInt(m[1]) / size) * size;
  return { network, broadcast: network + size - 1, prefix };
}
```

`/26` 이면 블록 크기는 2^(32-26) = 64. 주소를 64로 나눠 내림한 뒤 다시 64를 곱하면 네트워크 주소가 된다
(`10.10.10.77` → 77 ÷ 64 = 1 → 64 → `10.10.10.64`). 브로드캐스트는 거기에 63을 더한 `10.10.10.127`.

VLSM 은 세 줄로 요약된다: 큰 부서부터, 필요한 만큼만 담는 가장 작은 2의 거듭제곱 블록을, 앞에서부터 빈틈없이.

`backend/src/lib/vlsm.ts:39-45`

```ts
export function prefixForHosts(hosts: number): number {
  if (!Number.isInteger(hosts) || hosts < 1) throw new Error("호스트 수는 1 이상의 정수여야 합니다");
  for (let prefix = 30; prefix >= 0; prefix--) {
    if (blockSize(prefix) - 2 >= hosts) return prefix;
  }
  throw new Error("호스트 수가 너무 큽니다");
}
```

`backend/src/lib/vlsm.ts:73-86`

```ts
  const sorted = [...requests].sort((a, b) => b.hosts - a.hosts);

  const subnets: VlsmSubnet[] = [];
  let cursor = base.network; // 다음 블록이 시작할 주소
  for (const req of sorted) {
    const prefix = prefixForHosts(req.hosts);
    if (prefix < base.prefix) {
      throw new Error(`'${req.name}'(${req.hosts}대)는 ${formatCidr(base)} 에 들어가지 않습니다`);
    }
    const size = blockSize(prefix);
    if (cursor + size - 1 > base.broadcast) {
      throw new Error(`주소가 모자랍니다: '${req.name}'(${req.hosts}대)를 놓을 자리가 없습니다`);
    }
    const cidr: Cidr = { network: cursor, broadcast: cursor + size - 1, prefix };
```

| 부서 | 장비 | 필요(+2) | 블록 | 결과 |
| --- | --- | --- | --- | --- |
| 영업부 | 50 | 52 | 64 | `10.10.10.0/26` (호스트 `.1`~`.62`) |
| 개발부 | 25 | 27 | 32 | `10.10.10.64/27` (`.65`~`.94`) |
| 총무부 | 10 | 12 | 16 | `10.10.10.96/28` (`.97`~`.110`) |

**왜 큰 것부터인가.** 블록은 자기 크기의 배수 위치에서만 시작할 수 있다. 큰 블록을 먼저 놓으면 다음 작은 블록의 시작 위치(`cursor`)는
항상 그 블록 크기의 배수가 된다. 작은 것부터 놓으면 중간에 못 쓰는 틈이 생긴다. 성질 검사 테스트가 무작위 입력 200개로
"블록 경계에 맞게 놓였는가"를 확인한다.

**겹침 방지.** 계산이 맞아도 이미 등록된 서브넷과 겹치면 안 된다.

`backend/src/services/subnets.ts:20-26`

```ts
  // 겹침 검사: 두 범위가 겹친다 = 서로의 시작이 상대의 끝보다 앞에 있다
  const clash = await tx.subnet.findFirst({
    where: { networkInt: { lte: cidr.broadcast }, broadcastInt: { gte: cidr.network } },
  });
  if (clash && overlaps(cidr, { network: clash.networkInt, broadcast: clash.broadcastInt, prefix: clash.prefix })) {
    throw conflict(`이미 등록된 서브넷 ${clash.network}/${clash.prefix}(${clash.name})과 겹칩니다`);
  }
```

두 범위가 겹친다는 것은 "A 의 시작 ≤ B 의 끝 이고 B 의 시작 ≤ A 의 끝"과 같다. 이 조건을 그대로 SQL 조건으로 옮겼다.
"확인하고 넣는" 사이에 다른 요청이 끼어들지 못하도록 격리 수준 `Serializable` 로 실행한다.

## 12. IP 할당과 중복 방지 원리

`backend/src/services/allocation.ts:13-23`

```ts
export async function allocateIpTx(tx: Prisma.TransactionClient, deviceId: number, subnetId: number, requestedIp?: string) {
  // 1) 서브넷 행을 잠근다.
  const locked = await tx.$queryRaw<{ id: number }[]>`SELECT id FROM Subnet WHERE id = ${subnetId} FOR UPDATE`;
  if (locked.length === 0) throw notFound("없는 서브넷입니다");

  const subnet = await tx.subnet.findUniqueOrThrow({ where: { id: subnetId } });
  const device = await tx.device.findUnique({ where: { id: deviceId } });
  if (!device) throw notFound("없는 장비입니다");
  if (device.status === "RETIRED") throw conflict(`${device.name} 은(는) 폐기한 장비라 IP 를 줄 수 없습니다`);

  const range = usableRange({ network: subnet.networkInt, broadcast: subnet.broadcastInt, prefix: subnet.prefix });
```

중복을 막는 장치는 두 겹이다.

1. **행 잠금.** `SELECT … FOR UPDATE` 는 그 서브넷 행을 이 트랜잭션이 끝날 때까지 잡아 둔다. 같은 서브넷에 대한 다른 할당은
   이 줄에서 기다린다. 그래서 두 요청이 동시에 "가장 낮은 빈 주소는 `.3`"이라고 판단하는 일이 없다.
2. **유일성 제약.** 잠금 로직에 실수가 있더라도 `IpAllocation.ip` 가 UNIQUE 라서 DB 가 두 번째 INSERT 를 거부한다(P2002 → 409).

잠금만 있고 제약이 없으면 코드의 실수가 조용히 중복을 만든다. 제약만 있고 잠금이 없으면 동시 요청의 대부분이 실패하고 재시도해야 한다.
둘을 같이 써야 "동시에 30개를 요청해도 30개가 서로 다른 주소를 받는다"가 된다(통합 테스트).

자동 할당에는 규칙이 하나 더 있다.

`backend/src/services/allocation.ts:39-47`

```ts
    // 대장에는 비어 있어도 마지막 스캔에서 누군가 응답한 주소(미등록 장비)는 피한다.
    const lastScan = await tx.scanRun.findFirst({ where: { subnetId, status: "DONE" }, orderBy: { id: "desc" } });
    if (lastScan) {
      const alive = await tx.scanResult.findMany({
        where: { scanRunId: lastScan.id, verdict: "UNREGISTERED" },
        select: { ipInt: true },
      });
      for (const r of alive) taken.add(r.ipInt);
    }
```

대장에는 비어 있지만 마지막 스캔에서 누군가 응답한 주소(미등록 장비)는 건너뛴다. 그 주소를 새 장비에 주면 진짜 IP 충돌이 난다.

## 13. ping 과 ARP 의 네트워크 동작 원리

| | ping | ARP |
| --- | --- | --- |
| 계층 | 3계층 (ICMP Echo) | 2계층 (IP → MAC 을 묻는 방송) |
| 묻는 것 | "이 IP, 살아 있나?" | "이 IP 를 가진 장비의 MAC 은?" |
| 닿는 범위 | 라우터를 넘어간다 | 같은 서브넷(같은 방송 구간) 안에서만 |
| 막을 수 있나 | 방화벽이 쉽게 막는다 (Windows 기본값 등) | 막기 어렵다. ARP 에 답하지 않으면 통신 자체를 못 한다 |
| 알 수 있는 것 | 응답 여부 | 응답 여부 + MAC 주소 |

이 차이가 설계를 정했다.

- ping 만 쓰면 방화벽을 켠 PC 가 전부 "없는 장비"로 보인다. 실습망의 `sales-fw-pc` 와 `admin-pc2` 가 그 경우를 흉내 낸다
  (`sysctls: net.ipv4.icmp_echo_ignore_all: 1`). 두 장비는 ping 에는 답하지 않지만 ARP 에는 답한다.
- MAC 불일치를 알려면 MAC 이 필요하고, MAC 은 ARP 로만 얻는다.
- ARP 는 같은 서브넷에서만 되므로 스캐너가 각 부서망에 직접 붙어 있어야 한다. 라우터 너머의 망은 이 방식으로 MAC 을 알 수 없다 (21절).

## 14. 네트워크 스캐너의 내부 구현

`scanner/scanner.js` 는 외부 패키지 없이 Node.js 기본 모듈만 쓴다.

`scanner/scanner.js:83-88`

```js
async function probe(ip, iface) {
  // 스캐너 자기 주소는 ARP 로 물어볼 수 없으므로 인터페이스 정보로 채운다.
  if (ip === iface.ip) return { ip, pingOk: true, arpOk: true, mac: iface.mac };
  const [pingOk, mac] = await Promise.all([ping(ip), arping(ip, iface.name)]);
  return { ip, pingOk, arpOk: mac !== null, mac };
}
```

주소 하나에 대해 ping 과 arping 을 동시에 보낸다. 둘 다 최대 1초를 기다린다(`-W 1`, `-w 1`).

`scanner/scanner.js:77-81`

```js
async function arping(ip, iface) {
  const r = await run("arping", ["-c", "1", "-w", "1", "-I", iface, ip]);
  const m = /\[([0-9a-fA-F:]{17})\]/.exec(r.out);
  return m ? m[1].toLowerCase() : null;
}
```

busybox `arping` 의 출력 `Unicast reply from 10.10.10.11 [02:42:0a:0a:0a:0b]` 에서 대괄호 안의 MAC 을 정규식으로 꺼낸다.
명령은 `execFile` 로 실행한다. `exec` 와 달리 셸을 거치지 않고 인자를 배열로 넘기므로, 인자에 `;` 나 `$()` 가 있어도 명령으로 해석되지 않는다.
게다가 여기 들어가는 `ip` 는 사용자 입력이 아니라 정수에서 다시 만든 문자열이다.

`scanner/scanner.js:90-99`

```js
async function scan(cidrText) {
  const target = parseCidr(cidrText);
  if (target.prefix < MIN_PREFIX) {
    throw httpError(400, `범위가 너무 큽니다(/${MIN_PREFIX} 이상만 허용)`);
  }
  if (!ALLOWED.some((a) => isInside(target, a))) {
    throw httpError(403, `허용된 실습망 밖의 범위입니다: ${cidrText}`);
  }
  const iface = findInterface(target);
  if (!iface) throw httpError(400, `스캐너가 직접 붙어 있지 않은 망입니다: ${cidrText}`);
```

스캔 전에 세 가지를 확인한다: 범위가 너무 크지 않은가(/22 이상), 허용 목록(`ALLOWED_CIDRS`) 안인가, 스캐너가 그 망에 직접 붙어 있는가.
그 뒤 호스트 주소를 모두 만들고(네트워크·브로드캐스트 제외), 작업자 32개가 하나씩 꺼내 검사한다. /26(62개 주소)은 약 2초, /28 은 약 1초가 걸린다.

진단에서 추가한 방어: 브라우저에서 온 요청 거부(Origin), JSON 만 허용, 본문 1KB 제한, 한 번에 스캔 하나(429).

## 15. 스캔 결과와 대장 대조 알고리즘

스캔 한 번의 흐름은 `services/scan.ts` 의 `runScan` 이다.

| 단계 | 코드 | 하는 일 |
| --- | --- | --- |
| 1 | `resolveScanTarget` | 요청한 범위가 대장에 등록된 서브넷과 정확히 같은지 확인 (아니면 403) |
| 2 | `runScan` 앞부분 | 서브넷 잠금 → 진행 중인 스캔이 있으면 409 → `ScanRun` 생성 |
| 3 | `callScanner` | 스캐너에 `POST /scan {cidr}` |
| 4 | `runScan` | 범위 밖 주소 버림, MAC 표기 정규화 |
| 5 | `reconcile` | 대장과 비교해 주소마다 판정 |
| 6 | `$transaction` | `ScanResult` 여러 줄과 `ScanRun` 요약을 함께 저장 |

대조는 순수 함수다.

`backend/src/lib/reconcile.ts:52-78`

```ts
  // 1) 대장에 있는 IP 를 하나씩 본다.
  for (const entry of ledger) {
    const seen = seenByIp.get(entry.ip);
    const base = { ip: entry.ip, ledgerMac: entry.mac, deviceId: entry.deviceId, deviceName: entry.deviceName };

    if (!seen) {
      rows.push({
        ...base,
        verdict: "NO_RESPONSE",
        pingOk: false,
        arpOk: false,
        observedMac: null,
        note: "ping·ARP 모두 응답 없음. 꺼져 있거나 떠났을 수 있음 - 담당자 확인 전에는 대장에서 지우지 않는다",
      });
      continue;
    }

    const observed = { pingOk: seen.pingOk, arpOk: seen.arpOk, observedMac: seen.mac };
    if (entry.mac && seen.mac && entry.mac !== seen.mac) {
      rows.push({
        ...base,
        ...observed,
        verdict: "MAC_MISMATCH",
        note: `대장의 MAC(${entry.mac})과 실제 MAC(${seen.mac})이 다름. 장비 교체 또는 IP 도용 가능성`,
      });
      continue;
    }
```

| 대장 | 스캔 | 판정 |
| --- | --- | --- |
| 있음 | 응답 있음, MAC 같음(또는 비교 불가) | 정상 `OK` |
| 있음 | 응답 있음, MAC 다름 | MAC 불일치 `MAC_MISMATCH` |
| 있음 | ping·ARP 모두 없음 | 응답 없음 `NO_RESPONSE` |
| 없음 | 응답 있음 | 미등록 `UNREGISTERED` |

**'없음' 판정이 없다.** DB 의 `Verdict` 열거형에도, 이 함수에도 "삭제 대상"을 뜻하는 값이 없다. 스캔은 `IpAllocation` 과 `Device` 를 읽기만 한다.
응답이 없다고 대장에서 지우면, 방화벽을 켠 PC 나 출장 중인 사람의 IP 를 다른 장비에 다시 주게 되기 때문이다.
대신 `getScan` 이 "몇 번째 연속 응답 없음인지"와 "마지막으로 응답한 때"를 붙여 주고, 지울지는 담당자가 정한다.

요구 사항에 있던 여섯 상태는 이렇게 대응한다.

| 요구한 상태 | 이 시스템에서 |
| --- | --- |
| 정상 응답 | `OK` |
| 응답 없음 | `NO_RESPONSE` |
| 미등록 | `UNREGISTERED` |
| MAC 불일치 | `MAC_MISMATCH` |
| 스캔 오류 | 주소 단위가 아니라 스캔 단위로 기록한다: `ScanRun.status = FAILED` 와 `error` 문장. 실패한 스캔은 판정을 하나도 남기지 않는다 |
| 확인 필요 | 따로 값을 두지 않았다. '응답 없음'의 연속 횟수와, 장애 분류 '확인 필요'로 담당자가 표시한다 |

**스캔 범위 제한.**

`backend/src/lib/scanScope.ts:17-33`

```ts
export function findAllowedSubnet<T extends RegisteredSubnet>(requestedCidr: string, registered: T[]): T {
  let wanted: string;
  try {
    wanted = formatCidr(parseCidr(requestedCidr));
  } catch {
    throw new ScanScopeError(`잘못된 스캔 범위: ${requestedCidr}`);
  }
  // 사용자가 "10.10.10.5/26" 처럼 호스트 비트를 섞어 보내면 다른 뜻일 수 있으므로 거부한다.
  if (wanted !== requestedCidr.trim()) {
    throw new ScanScopeError(`스캔 범위는 네트워크 주소로 적어야 합니다: ${wanted}`);
  }
  const match = registered.find((s) => `${s.network}/${s.prefix}` === wanted);
  if (!match) {
    throw new ScanScopeError(`대장에 등록되지 않은 범위는 스캔할 수 없습니다: ${wanted}`);
  }
  return match;
}
```

"포함되면 허용"이 아니라 "정확히 같아야 허용"이다. 그래서 등록된 `/26` 을 품는 `/24` 도, 그 일부인 `/27` 도 거부된다.

## 16. 장애와 조치 이력 관리

`Incident` 한 건에 `IncidentAction` 여러 줄이 시간순으로 쌓인다(`routes/incidents.ts`).

- 조치를 남기면서 해결 처리하는 일은 한 트랜잭션이다. 조치만 남고 상태가 안 바뀌는 일이 없다.
- 장비를 지워도 장애는 남는다(`onDelete: SetNull`). 폐기한 장비의 장애 이력이 필요할 수 있다.
- 지우는 API 는 없다. 잘못 쓴 것은 제목·심각도·분류·증상을 고친다.
- 스캔 결과의 '장애로 기록'은 IP·장비·제목을 주소창의 쿼리로 넘겨 양식을 미리 채운다.
- 통계(`/incidents/stats`): 건수, 평균 해결 시간, 분류별·심각도별·장비별 건수.

## 17. 예외 처리와 보안 설계

| 위협·상황 | 대응 | 위치 |
| --- | --- | --- |
| 등록되지 않은 망 스캔 | 등록된 서브넷과 정확히 같은 범위만 허용 + 스캐너의 허용 목록 (2중) | `lib/scanScope.ts`, `scanner.js` |
| 명령어 삽입 | `execFile`(셸 없음) + 주소를 정수에서 다시 만든 문자열만 인자로 사용 | `scanner.js` |
| SQL 삽입 | Prisma 의 매개변수 쿼리, 직접 SQL 은 태그 템플릿 | 전체 |
| XSS | React 가 값을 글자로 출력한다. `dangerouslySetInnerHTML` 은 쓰지 않는다 | `frontend/` |
| 다른 사이트를 통한 요청 | Origin·Host 검사, CORS 허용 없음 | `security.ts` |
| 외부에서의 접속 | 서버·DB·스캐너 포트를 모두 127.0.0.1 에만 연다 | `server.ts`, `docker-compose.yml` |
| 대량·중복 스캔 | 서브넷마다 한 번에 하나(409), 스캐너는 전체에서 하나(429), /22 보다 큰 범위 거부 | `services/scan.ts`, `scanner.js` |
| 엑셀 수식 삽입 | CSV 로 내보낼 때 `=`,`+`,`-`,`@` 로 시작하는 칸 앞에 `'` | `lib/csv.ts` |
| 스캐너의 잘못된 응답 | 모양 확인, 범위 밖 주소 버림, MAC 정규화, 실패는 FAILED 로 기록 | `scannerClient.ts`, `services/scan.ts` |
| 예상하지 못한 오류 | 내용은 서버 로그에만, 응답은 "서버 오류" | `app.ts` |
| 비밀번호 | `.env` 는 저장소에 올리지 않는다(`.gitignore`). 실습용 DB 비밀번호 `ipam` 은 `docker-compose.yml` 에 있다 | - |

`backend/src/security.ts:19-32`

```ts
export const guardBrowserRequests: RequestHandler = (req, res, next) => {
  const host = (req.headers.host ?? "").replace(/:\d+$/, "");
  if (host !== "localhost" && host !== "127.0.0.1") {
    res.status(403).json({ error: "허용되지 않은 호스트 이름입니다" });
    return;
  }
  // Origin 이 없는 요청은 브라우저의 같은 출처 GET 이거나 curl·테스트 같은 도구에서 온 것이다.
  const origin = req.headers.origin;
  if (origin && !allowedOrigins().includes(origin)) {
    res.status(403).json({ error: "허용되지 않은 출처(Origin)의 요청입니다" });
    return;
  }
  next();
};
```

하지 않은 것: 로그인과 권한. 누구나 내 PC 에 앉으면 대장을 바꿀 수 있고, 변경 이력의 작업자 이름은 스스로 적는 값이다 (21절).

## 18. 테스트 방법과 결과

| 종류 | 무엇을 | 수 | 결과 |
| --- | --- | --- | --- |
| 단위 | 계산 로직 (ip, vlsm, reconcile, scanScope, csv) | 105 | 모두 통과 |
| 통합 | API + 진짜 MySQL (스캐너만 가짜로 바꿔 끼움) | 55 | 모두 통과 |
| 실습망 | 진짜 스캐너로 Docker 실습망 스캔 | 8 | 모두 통과 |
| 화면 | 브라우저로 전체 흐름 | 27 | 모두 통과 |

`runScan(subnetId, scanFn = callScanner)` 처럼 스캐너 호출을 인자로 받게 해 둔 덕분에, 통합 테스트는 가짜 스캐너로
"MAC 이 다른 응답", "범위 밖 주소가 섞인 응답", "스캐너가 죽은 경우"를 마음대로 만들 수 있다.

자세한 내용과 실행하지 않은 것은 [테스트 결과 보고서](테스트_결과보고서.md)에 있다.

## 19. 발견한 문제점과 수정 내역

심각도별로 High 1, Medium 4, Low 6 건을 고쳤고 3건은 한계로 남겼다. 가장 큰 것은 `cors()` 를 옵션 없이 쓴 탓에
다른 웹사이트가 내 브라우저를 통해 API 를 부를 수 있었던 문제다. 전체 목록과 원인·수정은
[사전 진단과 수정 내역](사전진단_및_수정내역.md)에 있다.

## 20. 추가 개발 기능

| 기능 | 핵심 코드 | 설계에서 정한 것 |
| --- | --- | --- |
| 변경 이력 | `audit.ts`, `routes/devices.ts` 의 PATCH | 무엇이 무엇에서 무엇으로 바뀌었는지 문장으로 남긴다. 값이 안 바뀐 수정은 남기지 않는다 |
| CSV 가져오기 | `services/deviceCsv.ts` `importDevicesCsv` | 모든 줄을 먼저 검사하고, 전부 맞을 때만 한 트랜잭션으로 넣는다. 기본값은 "미리 검사" |
| 스캔 후속 조치 | `routes/scans.ts` | 사람이 눌렀을 때만 대장을 바꾼다. MAC 반영은 대장의 MAC 이 스캔 때와 같을 때만 |
| 앞 스캔과의 비교 | `services/scan.ts` `changesSincePrevious` | 새로 나타남·사라짐·판정 바뀜·MAC 바뀜 |
| 연속 응답 없음 | `services/scan.ts` `getScan` | 한 번 없는 것과 한 달째 없는 것을 구분한다 |
| 장비 상태 규칙 | `allocation.ts`, `routes/devices.ts` | 폐기 장비는 IP 를 가질 수 없다 |
| IP 계산기·계산 과정 | `lib/vlsm.ts` `explainCidr`, `reason` | 손으로 푼 답을 확인하는 용도 |

## 21. 현재 시스템의 한계

- **실습망은 실제 망이 아니다.** 스위치·VLAN·DHCP·무선이 없다. 여기서의 탐지율 100%는 심어 둔 2대에 대한 것이다.
- **ARP 는 같은 서브넷에서만 된다.** 스캐너가 붙어 있지 않은 망은 MAC 을 알 수 없어 MAC 불일치를 판정하지 못한다.
- **MAC 은 속일 수 있다.** 같은 MAC 으로 위장한 장비는 '정상'으로 보인다. 요즘 기기의 임의 MAC 기능은 반대로 'MAC 불일치'를 만든다.
- **스캔은 한 순간의 사진이다.** 스캔할 때 꺼져 있던 미등록 장비는 못 찾는다.
- **로그인·권한이 없다.** 127.0.0.1 전용이라 한 사람이 자기 PC 에서 쓰는 도구다.
- **변경 이력이 본 작업과 한 트랜잭션이 아니다.**
- **Windows 의 Docker Desktop 에서 확인하지 않았다.**
- **스캔 진행률은 서브넷 단위다.** 큰 서브넷 하나를 스캔하는 동안에는 "스캔 중"만 보인다.

## 22. 향후 발전 방향

1. 로그인과 역할(조회만 / 수정 가능), 변경 이력의 작업자를 로그인 계정으로
2. 정해진 시각에 자동 스캔하고, 앞 스캔과 달라진 점이 있으면 알림
3. 스위치의 MAC 테이블(SNMP)이나 DHCP 임대 목록과 연동해 스캐너가 붙지 않은 망도 확인
4. 변경 이력을 본 작업과 같은 트랜잭션으로
5. 스캐너를 서브넷마다 하나씩 두는 구조(에이전트)로 바꿔 실제 여러 층·여러 건물에 대응

1·3·5 는 보고서의 제외 목록(실제 회사망 적용)에 해당하므로 이번 기간에는 하지 않는다.

## 23. 최종 종합 평가

| 항목 | 점수 | 근거 | 미흡한 점 | 개선 방향 |
| --- | --- | --- | --- | --- |
| 기능 완성도 | 88 | 핵심 4개와 추가 기능이 실습망에서 동작하고 화면 시험 27개가 통과한다 | 주소 단위 진행률, 예약 스캔, 장애 삭제가 없다 | 스캐너를 스트리밍으로, 예약 스캔 추가 |
| 코드 품질 | 80 | 계산·서비스·라우트가 나뉘어 있고 파일마다 이유를 적은 주석이 있다 | 프런트엔드 화면 파일이 길다(최대 292줄). 변경 이력 호출이 라우트마다 흩어져 있다 | 화면을 부품으로 나누기, 이력을 서비스 층으로 |
| 데이터 정합성 | 88 | 유일성 제약·외래 키·행 잠금·트랜잭션. 동시 30건 시험에서 중복 0 | 변경 이력이 같은 트랜잭션이 아니다. 장비 폐기 검사에 작은 틈(확인 후 갱신)이 있다 | 트랜잭션 범위 넓히기 |
| 네트워크 정확성 | 82 | ping 과 ARP 를 구분하고 '응답 없음'을 지우지 않는다. 실습망 결과가 기대와 같다 | 표본이 15대, L2 한 구간뿐이다. 임의 MAC·MAC 위장은 다루지 못한다 | 실제 스위치 환경에서의 시험 |
| 보안 | 65 | 스캔 범위 2중 제한, 삽입 공격 방어, 다른 사이트 요청 차단, 로컬 전용 | 로그인·권한이 없다. 실습용 DB 비밀번호가 고정이다 | 로그인과 역할 |
| UI/UX | 75 | 한글 오류 문장, 확인 창, 검색·거르기, 좁은 화면 대응 | 실제 전산 담당자에게 써 보게 한 적이 없다. 접근성 점검을 하지 않았다 | 친구 시연 2회(계획된 것)에서 관찰 |
| 테스트 | 85 | 195개가 모두 통과하고 성공 기준 4개를 수치로 확인했다 | 프런트엔드 단위 테스트, 부하 시험, Windows 확인이 없다 | Windows 에서 `test:lab` 실행 |
| 문서화 | 88 | README, API 명세, 데이터 구조, 이 보고서, 테스트 결과, 진단 내역, 학습 가이드 | 노션의 주간·결정 기록은 비어 있다 | 주간 기록을 직접 채우기 |
| 발표 완성도 | 평가 보류 | 18장 슬라이드와 대본, 시연 순서가 준비됐다 | 실제로 15분 안에 말해 본 적이 없다 | 시간을 재며 2회 연습, 예상 질문 15개를 자기 말로 답해 보기 |

**종합.** 실습망에서 시연하고 설명할 수 있는 수준으로는 완성됐다. 실제 회사에 놓을 수 있는 수준은 아니고, 가장 큰 간격은
로그인·권한과 실제 스위치 환경에서의 검증이다. 그리고 이 코드의 상당 부분은 AI 의 도움으로 작성됐다.
보고서에서 정한 원칙("내가 설명할 수 있는 코드만 커밋한다")에 비추면, 남은 일은 기능 추가가 아니라
11~15절의 코드를 직접 따라가며 자기 말로 설명해 보는 것이다.
