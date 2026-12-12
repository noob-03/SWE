# IP·장비 관리 시스템

작은 회사 전산실에서 엑셀로 관리하던 IP 대장을 대신하는 웹 시스템이다.
소프트웨어 공학 과제 프로젝트이며, **Docker 실습망에서만** 동작을 시험한다.

> 직접 실행해 보려면 **[실행 가이드](실행_가이드.md)** 를 따라 하면 된다 (설치부터 확인까지 약 15~20분).

| 기능 | 내용 |
| --- | --- |
| ① 서브넷 설계 | 전체 범위와 부서별 장비 수를 넣으면 VLSM 으로 서브넷을 나눠 준다 |
| ② 장비 등록·IP 할당 | 장비를 등록하고 IP 를 자동 또는 지정해서 할당한다. 중복 할당은 DB 가 막는다 |
| ③ 스캔·대장 대조 | ping·ARP 로 실습망을 스캔해 대장과 비교한다(응답 없음, 미등록, MAC 불일치) |
| ④ 장애·조치 이력 | 장애를 기록하고 조치를 시간순으로 쌓는다 |

핵심 기능 ①~④ 위에 다음을 더했다.

| 추가 기능 | 내용 |
| --- | --- |
| 변경 이력 | 대장을 바꾼 모든 작업을 작업자 이름과 함께 남긴다 (누가 언제 무엇을 무엇으로) |
| 장비 상세 | 상태(사용 중·보관·폐기), 제조사, 모델, 위치, 자산번호, 도입일. 장비별 스캔 기록·장애·변경 이력 |
| 엑셀(CSV) 내보내기·가져오기 | 기존 엑셀 대장을 옮겨 온다. 한 줄이라도 틀리면 아무것도 넣지 않고 줄마다 이유를 알려 준다 |
| 스캔 후속 조치 | 미등록 장비를 대장에 등록, MAC 불일치를 실제 값으로 수정 (담당자가 눌렀을 때만) |
| 연속 응답 없음 | '응답 없음'이 몇 번째 연속인지, 마지막으로 응답한 때가 언제인지 보여 준다 |
| 전체 스캔 | 등록된 서브넷을 차례로 모두 스캔한다 |
| 계산 과정·IP 계산기 | VLSM 이 왜 그 크기가 됐는지와 남은 범위를 보여 주고, CIDR 하나를 2진수까지 풀어 준다 |
| 주소 지도 | 서브넷의 주소를 칸으로 늘어놓아 빈 곳·할당·스캔 결과를 한눈에 본다 |
| 장애 통계 | 심각도·분류, 평균 해결 시간, 분류별·장비별 건수 |

제외한 것: IPv6, DHCP 연동, SNMP, 실제 회사망 적용.

## 주차별 개발 내역

1주 단위 점증적 개발로 진행했고, 위험이 큰 부분(실습망·스캐너, 서브넷 계산)부터 만들었다.
커밋 메시지 앞의 `[n주차]` 가 그 작업을 한 주다.

| 주차 | 기간 | 개발한 것 | 결과물 |
| --- | --- | --- | --- |
| 1주차 | 10/26 ~ 11/1 | 실습망과 스캐너 프로토타입, IP 계산·VLSM 서브넷 설계, 대장 대조·스캔 범위 규칙 | `docker-compose.yml`, `scanner/`, `backend/src/lib/`, 단위 테스트(`backend/tests/unit/`) |
| 2주차 | 11/2 ~ 11/8 | 대장 데이터 구조, 핵심 기능 ①~④ API (서브넷 설계, 장비·IP 할당, 스캔·대장 대조, 장애·조치 이력) | `backend/prisma/`, `backend/src/routes/`·`services/`, 통합 테스트·실습망 시험 |
| 3주차 | 11/9 ~ 11/15 | 화면, 추가 기능(변경 이력, 장비 상세, CSV, 스캔 후속 조치), 진단에서 찾은 문제 수정, 문서와 발표 자료 | `frontend/`, `e2e/`, `docs/`, `presentation/` |
| 마무리 | 12/11 | 설치 직후 Prisma 클라이언트가 생성되지 않는 문제 수정 | `backend/package.json` |

작업은 위 주차대로 했지만 그때그때 커밋하지 않아, 3주차까지의 작업을 11월 16일에 올렸다.
그래서 커밋 날짜는 실제로 올린 날이고, 작업한 주는 커밋 메시지의 `[n주차]` 로 나타냈다.

## 문서와 발표 자료

| 무엇 | 어디 |
| --- | --- |
| 전체 코드를 설명하는 보고서 (23개 절, 실제 코드 인용) | [docs/IP_장비관리시스템_최종_코드리뷰_보고서.md](docs/IP_장비관리시스템_최종_코드리뷰_보고서.md) |
| 직접 눌러 보며 배우는 학습 가이드 (브라우저로 열기) | [docs/IP_장비관리시스템_작동원리_학습가이드.html](docs/IP_장비관리시스템_작동원리_학습가이드.html) |
| 진단에서 찾은 문제와 고친 내용 | [docs/사전진단_및_수정내역.md](docs/사전진단_및_수정내역.md) |
| 테스트 결과 (실행한 것과 안 한 것) | [docs/테스트_결과보고서.md](docs/테스트_결과보고서.md) |
| API 명세 / 데이터 구조(ERD) | [docs/api.md](docs/api.md) / [docs/database.md](docs/database.md) |
| 최종 발표 자료 (18장, 발표자 노트 포함) | [presentation/IP_장비관리시스템_최종발표.pptx](presentation/IP_장비관리시스템_최종발표.pptx) |
| 15분 발표 대본과 예상 질문 15개 | [docs/IP_장비관리시스템_15분_발표대본.md](docs/IP_장비관리시스템_15분_발표대본.md) |
| 시연 순서 | [docs/시연_시나리오.md](docs/시연_시나리오.md) |
| 화면 캡처 | `docs/screenshots/` |


## 구조

```
docker-compose.yml   실습망: MySQL + 스캐너 + 부서망 3개 + 장비 컨테이너 15개
scanner/             스캐너 컨테이너 (ping·arping 을 돌려 JSON 으로 응답)
backend/             Node.js · Express · Prisma · MySQL
  prisma/schema.prisma   대장 데이터 구조
  src/lib/               계산만 하는 순수 함수 (ip, vlsm, reconcile, scanScope, csv)
  src/services/          DB·스캐너를 쓰는 로직 (IP 할당, 스캔, CSV 가져오기)
  src/audit.ts           변경 이력 남기기
  src/security.ts        다른 웹사이트에서 온 요청 차단
  src/routes/            HTTP API
  tests/                 unit(계산) · integration(API+DB) · lab(진짜 실습망)
frontend/            React · TypeScript (Vite)
e2e/                 브라우저로 화면 전체 흐름을 시험
docs/                보고서, 학습 가이드, API 명세, 발표 대본
presentation/        최종 발표 자료
```

```
브라우저 ──> frontend(5173) ──/api──> backend(4000) ──> MySQL(3307)
                                          │
                                          └──HTTP──> scanner(4100) ──ping/ARP──> 부서망 3개
```

스캐너를 컨테이너로 따로 둔 이유: ARP 는 같은 서브넷 안에서만 동작한다. 그래서 스캐너만
부서망 3개에 모두 붙이고, 백엔드는 HTTP 로 스캔을 부탁한다. Windows 의 Docker Desktop 에서도
스캐너와 장비가 같은 리눅스 VM 안에 있으므로 그대로 동작한다.

## 실행 방법

필요한 것: Docker(Compose 포함), Node.js 22 이상. 개발과 시험은 리눅스에서 했고, Windows 의 Docker Desktop 에서도 실행해 확인했다(2026-12-12).

### 환경변수 (`backend/.env`)

| 이름 | 기본값 | 뜻 |
| --- | --- | --- |
| `DATABASE_URL` | `mysql://root:ipam@127.0.0.1:3307/ipam` | 대장 DB. `docker-compose.yml` 의 db 서비스에 맞춘 값 |
| `SCANNER_URL` | `http://127.0.0.1:4100` | 스캐너 컨테이너 |
| `PORT` | `4000` | 백엔드 포트 |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | API 를 부를 수 있는 화면의 출처. 프런트엔드 주소를 바꾸면 여기도 바꾼다 |

`.env` 는 저장소에 올리지 않는다. DB 비밀번호 `ipam` 은 실습용이다.

```bash
# 1. 실습망과 DB 띄우기 (저장소 루트에서)
docker compose up -d --build

# 2. 백엔드
cd backend
cp .env.example .env        # Windows: copy .env.example .env
npm install
npm run db:migrate          # 테이블 만들기 + DB 접근 코드(Prisma 클라이언트) 생성
npm run db:seed             # 실습망 예시 대장 넣기 (기존 데이터는 지워진다)
npm run dev                 # http://127.0.0.1:4000/api

# 3. 프런트엔드 (다른 터미널에서)
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

끝낼 때는 `docker compose down` (DB 데이터까지 지우려면 `docker compose down -v`).

### 주요 기능 사용법

1. **서브넷 설계** — 전체 범위와 부서별 장비 수를 넣고 '계산하기' → '이 설계를 대장에 등록'. (예시 대장에는 이미 등록되어 있어 겹침 오류가 난다.)
2. **장비·IP 할당** — 장비를 등록하고 목록에서 'IP 할당'. IP 칸을 비우면 가장 낮은 빈 주소를 준다. 엑셀 대장은 CSV 로 가져온다.
3. **스캔·대장 대조** — '전체 스캔' 또는 서브넷 단추. 결과에서 미등록 장비를 등록하거나, MAC 을 고치거나, 장애로 기록한다.
4. **장애·조치 이력** — 장애를 기록하고 조치를 추가한다. '조치하고 해결 처리'로 닫는다.
5. 왼쪽 아래 **작업자 이름**을 적어 두면 변경 이력에 남는다.

### 주의 사항

- **실습망만 스캔한다.** 스캐너의 허용 범위(`ALLOWED_CIDRS`)를 실제 망으로 바꾸지 않는다. 허락 없는 스캔은 공격으로 볼 수 있다.
- `npm run db:seed` 는 대장을 **비우고** 예시 데이터를 넣는다.
- 로그인이 없다. 백엔드·DB·스캐너는 내 컴퓨터(127.0.0.1)에서만 접속을 받도록 되어 있고, 그대로 둔다.
- 스캔 도중 백엔드를 끄면 그 스캔은 다음에 켤 때 '실패'로 정리된다.
- DB 백업: `docker compose exec db mysqldump -pipam ipam > backup.sql`, 복구: `docker compose exec -T db mysql -pipam ipam < backup.sql`

### 실습망 구성

`10.10.10.0/24` 를 VLSM 으로 나눈 것과 같은 모양이다.

| 부서망 | 서브넷 | 장비 |
| --- | --- | --- |
| 영업부 | 10.10.10.0/26 | PC 5, 프린터 1, 미등록 장비 1 |
| 개발부 | 10.10.10.64/27 | PC 2, 서버 2, 미등록 장비 1 |
| 총무부 | 10.10.10.96/28 | PC 2, 프린터 1 (+ 대장에만 있는 PC 1) |

`npm run db:seed` 가 넣는 예시 데이터: 장비 26대(실습망 장비 17대, 스캐너, 창고 보관·폐기 자산 8대),
IP 할당 20개, 장애 이력 10건. 제조사·모델·사용자 이름과 장애 내용은 모두 지어낸 예시다.

예시 대장(`backend/src/labLedger.ts`)은 일부러 실습망과 어긋나게 적어 두었다.

| 상황 | 장비 | 기대하는 판정 |
| --- | --- | --- |
| 대장에 없는 장비가 켜져 있다 | sales-rogue `.30`, dev-rogue `.90` | 미등록 |
| 대장의 MAC 과 실제 MAC 이 다르다 | dev-nas `.81` | MAC 불일치 |
| 대장에는 있는데 장비가 없다 | admin-pc3 `.103` | 응답 없음 |
| ping 을 막았다(방화벽 흉내) | sales-fw-pc `.14`, admin-pc2 `.102` | 정상 (ARP 로 확인) |

## 테스트

```bash
cd backend
npm test            # 계산 로직 단위 테스트 105개 (DB·Docker 불필요)
npm run test:int    # API + DB 통합 테스트 55개 (docker compose 의 db 필요, ipam_test DB 사용)
npm run test:lab    # 진짜 스캐너로 실습망을 스캔하는 시험 8개 (docker compose 전체 필요)
npm run typecheck
```

화면 전체 흐름(27개)은 브라우저로 시험한다. 백엔드·프런트엔드를 켜고 `npm run db:seed` 를 한 뒤:

```bash
cd e2e
npm install
npx playwright install chromium
node ui-check.cjs
```

2026-11-16 기준 195개가 모두 통과했다. 자세한 것은 [테스트 결과 보고서](docs/테스트_결과보고서.md).

보고서의 최소 성공 기준과 그것을 확인하는 테스트:

| 성공 기준 | 확인하는 곳 |
| --- | --- |
| 서브넷 계산 테스트 100% 통과 | `tests/unit/vlsm.test.ts`, `tests/unit/ip.test.ts` |
| IP 중복 할당 0건 | `tests/integration/api.test.ts` 의 "동시에 30개를 요청해도…" 외 |
| 미등록 장비 탐지 100% | `tests/lab/lab.test.ts` (미등록 2대를 모두, 그 2대만 찾는지) |
| 응답 없는 장비의 '없음' 오표시 0건 | `tests/unit/reconcile.test.ts`, `tests/lab/lab.test.ts` |

추가 기능은 `tests/unit/csv.test.ts`, `tests/integration/extras.test.ts` 가, 진단에서 고친 문제는 `tests/integration/hardening.test.ts` 가 확인한다.

## 먼저 확정한 두 가지 규칙

**스캔 범위.** 허락 없이 남의 망을 스캔하면 공격으로 볼 수 있다. 그래서 두 겹으로 막는다.

1. 백엔드는 대장에 등록된 서브넷과 *정확히 같은* 범위만 스캔한다. 더 큰 범위, 일부 범위,
   등록되지 않은 범위는 모두 403 으로 거부한다 (`src/lib/scanScope.ts`).
2. 스캐너 컨테이너도 `ALLOWED_CIDRS`(실습망 3개) 밖의 요청은 거부한다 (`scanner/scanner.js`).

**'응답 없음'은 '없음'이 아니다.** ping 을 막는 장비가 많아서, 응답이 없다고 대장에서 지우면
쓰고 있는 IP 를 다른 장비에 다시 나눠 주게 된다. 그래서

- 대조 판정에는 '없음(삭제)'이 아예 없다. 정상 / 응답 없음 / 미등록 / MAC 불일치 네 가지뿐이다.
- 스캔은 대장을 읽기만 한다. 지우는 것은 담당자가 화면에서 직접 눌렀을 때뿐이다.
- ping 이 막혀도 ARP 가 응답하면 살아 있는 것으로 본다.
- 자동 할당은 마지막 스캔에서 미등록 장비가 쓰고 있던 주소를 피한다.

## 대장을 바꾸는 것은 사람뿐이다

스캔 결과를 보고 대장을 고치는 단추(미등록 장비 등록, MAC 고치기)가 있지만, 스캔이 스스로 누르는 일은 없다.

- 지난 스캔 결과로는 대장을 고칠 수 없다. MAC 을 고치려 할 때 대장의 MAC 이 스캔 때와 달라져 있으면 거부한다.
- '응답 없음'에는 고치는 단추가 없다. 몇 번 연속인지와 마지막 응답 시각만 보여 주고 판단은 담당자가 한다.
- 폐기한 장비에는 IP 를 줄 수 없고, IP 가 남아 있는 장비는 폐기 처리할 수 없다.
- 모든 변경은 변경 이력에 남는다. 로그인 기능이 없어서 작업자 이름은 화면 왼쪽 아래에 스스로 적는 값이다.

## CSV 형식

머리글은 `이름,종류,상태,MAC,사용자,부서,제조사,모델,위치,자산번호,도입일,IP,비고` 이고 '이름'만 필수다.
IP 가 여러 개면 `;` 로 잇는다. 내보낸 파일을 그대로 다시 가져올 수 있는 모양이다.

```csv
이름,종류,상태,MAC,부서,도입일,IP
sales-pc5,PC,사용 중,AA-BB-CC-10-00-05,영업부,2026-03-02,10.10.10.16
spare-monitor,기타,보관,,,2026-01-12,
```

가져오기는 먼저 모든 줄을 검사하고(이름·MAC·자산번호·IP 중복, 없는 부서, 서브넷 밖의 IP 등),
전부 맞을 때만 한 트랜잭션으로 넣는다.

## IP 중복 할당을 막는 방법

`backend/src/services/allocation.ts` 에 있다.

1. **트랜잭션 + 행 잠금**: 할당을 시작할 때 `SELECT … FOR UPDATE` 로 서브넷 행을 잠근다.
   같은 서브넷에 대한 다른 할당은 앞의 것이 끝날 때까지 기다리므로, 두 요청이 같은 "빈 주소"를
   고르는 일이 없다.
2. **유일성 제약**: `IpAllocation.ip` 가 UNIQUE 다. 코드에 실수가 있어도 DB 가 마지막에 거부한다.

## 코드를 읽는 순서

개발한 순서(위험한 것부터)와 같다. 커밋도 이 순서로 나뉘어 있다.

1. `docker-compose.yml`, `scanner/scanner.js` — 실습망과 스캐너
2. `backend/src/lib/ip.ts` → `vlsm.ts` — IP 계산과 서브넷 설계, 그리고 `tests/unit/`
3. `backend/prisma/schema.prisma` — 대장 데이터 구조
4. `backend/src/services/allocation.ts`, `routes/devices.ts` — 장비 등록과 IP 할당
5. `backend/src/lib/scanScope.ts`, `lib/reconcile.ts`, `services/scan.ts` — 스캔과 대장 대조
6. `backend/src/routes/incidents.ts` — 장애·조치 이력
7. `backend/src/audit.ts`, `lib/csv.ts`, `services/deviceCsv.ts`, `routes/scans.ts` 의 후속 조치 — 추가 기능
8. `frontend/src/api.ts` → `pages/` — 화면

## 한계

- Docker 실습망은 스위치·VLAN·DHCP 가 있는 실제 회사망과 다르다. 여기서의 탐지율을 실제 환경의
  성능으로 주장할 수 없다.
- ARP 스캔은 스캐너가 같은 서브넷에 직접 붙어 있을 때만 된다. 라우터 너머의 망은 ping 만 가능하다.
- 로그인·권한 기능이 없다. 백엔드는 내 컴퓨터(127.0.0.1)에서만 접속을 받고, 우리 화면이 아닌 출처의 요청은 거부한다.
