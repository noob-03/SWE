# API 명세

기본 주소는 `http://127.0.0.1:4000/api`. 요청과 응답은 모두 JSON 이다(CSV 내려받기 제외).
실패하면 `{ "error": "이유" }` 와 함께 아래 상태 코드를 돌려준다.

| 코드 | 뜻 |
| --- | --- |
| 400 | 입력이 잘못됨 (잘못된 IP·CIDR·MAC, 빠진 값) |
| 403 | 대장에 등록되지 않은 범위를 스캔하려 함 |
| 404 | 없는 대상 |
| 409 | 대장의 규칙과 충돌 (IP·MAC·이름 중복, 서브넷 겹침, 남은 주소 없음 등) |

우리 화면이 아닌 출처(`Origin`)나 내 컴퓨터가 아닌 호스트 이름으로 온 요청은 403 이다(`ALLOWED_ORIGINS`).

대장을 바꾸는 요청에 `x-actor` 헤더(이름을 `encodeURIComponent` 한 값)를 붙이면 변경 이력에 작업자로 남는다.

## 현황

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/dashboard` | 서브넷별 사용량과 마지막 스캔, 장비 구성, 최근 장애·변경 |

## 부서·서브넷

| 메서드 | 경로 | 본문 | 설명 |
| --- | --- | --- | --- |
| GET | `/departments` | | 부서 목록 |
| POST | `/departments` | `{ name }` | 부서 등록 |
| GET | `/subnets` | | 서브넷 목록(마스크, 범위, 할당 수 포함) |
| POST | `/subnets` | `{ departmentId, name, cidr, note? }` | 서브넷 등록. 기존 서브넷과 겹치면 409 |
| GET | `/subnets/:id` | | 호스트 주소별 할당과 마지막 스캔 판정 |
| DELETE | `/subnets/:id` | | 할당이 남아 있으면 409 |
| POST | `/vlsm/plan` | `{ base, departments: [{ name, hosts }] }` | VLSM 계산만 한다(저장 안 함) |
| POST | `/vlsm/apply` | 위와 같음 | 계산 결과를 부서·서브넷으로 등록. 하나라도 실패하면 전부 취소 |
| GET | `/calc?cidr=10.10.10.77/26` | | IP 계산기 |

`/vlsm/plan` 응답 예:

```json
{
  "base": "10.10.10.0/24",
  "subnets": [
    {
      "name": "영업부", "hostsRequested": 50, "cidr": "10.10.10.0/26", "mask": "255.255.255.192",
      "firstHost": "10.10.10.1", "lastHost": "10.10.10.62", "broadcast": "10.10.10.63",
      "usableHosts": 62, "spareHosts": 12,
      "reason": "장비 50대 + 네트워크·브로드캐스트 2개 = 52개 필요 → 이를 담는 가장 작은 2의 거듭제곱은 64 → 호스트 비트 6개, /26"
    }
  ],
  "usedAddresses": 112, "freeAddresses": 144,
  "freeBlocks": ["10.10.10.112/28", "10.10.10.128/25"]
}
```

## 장비·IP 할당

| 메서드 | 경로 | 본문 | 설명 |
| --- | --- | --- | --- |
| GET | `/devices` | | 장비 목록(부서, IP 포함) |
| POST | `/devices` | `{ name, type?, status?, mac?, owner?, vendor?, model?, location?, assetTag?, purchasedAt?, note?, departmentId? }` | 장비 등록 |
| GET | `/devices/:id` | | 상세: 최근 스캔 기록, 마지막 응답 시각, 장애, 변경 이력 |
| PATCH | `/devices/:id` | 바꿀 칸만 | 수정. IP 가 남은 장비를 폐기로 바꾸면 409 |
| DELETE | `/devices/:id` | | 삭제. 그 장비의 IP 할당도 해제된다 |
| POST | `/devices/:id/allocations` | `{ subnetId, ip? }` | IP 할당. `ip` 를 빼면 가장 낮은 빈 주소를 자동으로 준다 |
| DELETE | `/allocations/:id` | | IP 해제 |
| GET | `/devices/export.csv` | | 대장을 CSV 로 내려받기 |
| POST | `/devices/import` | `{ csv, dryRun? }` | CSV 가져오기. `dryRun` 기본값은 `true`(검사만) |

`type`: `PC` `SERVER` `PRINTER` `NETWORK` `OTHER` · `status`: `IN_USE` `STORAGE` `RETIRED` · `purchasedAt`: `"2026-03-02"`

## 스캔·대조

| 메서드 | 경로 | 본문 | 설명 |
| --- | --- | --- | --- |
| POST | `/scans` | `{ subnetId }` 또는 `{ cidr }` | 스캔하고 대조 결과를 돌려준다. 등록되지 않은 `cidr` 는 403, 그 서브넷을 이미 스캔 중이면 409 |
| POST | `/scans/all` | | 등록된 서브넷을 차례로 모두 스캔 |
| GET | `/scans?subnetId=` | | 스캔 기록(최근 50번) |
| GET | `/scans/:id` | | 스캔 한 번의 대조 결과. `changes` 에 바로 앞 스캔과 달라진 주소가 들어 있다 |
| GET | `/scans/:id/export.csv` | | 대조 결과를 CSV 로 내려받기 |
| GET | `/ips/:ip/history` | | 한 IP 의 스캔 이력(최근 30번) |
| POST | `/scan-results/:id/register` | `{ name, type?, owner? }` | 미등록 판정을 대장에 등록(스캔에서 본 MAC 으로 장비를 만들고 그 IP 를 할당) |
| POST | `/scan-results/:id/accept-mac` | | MAC 불일치 판정을 반영(대장의 MAC 을 실제 값으로) |

대조 결과 한 줄:

```json
{
  "ip": "10.10.10.103", "verdict": "NO_RESPONSE", "pingOk": false, "arpOk": false,
  "observedMac": null, "ledgerMac": "02:42:0a:0a:0a:67", "deviceId": 16, "deviceName": "admin-pc3",
  "note": "ping·ARP 모두 응답 없음. …", "noResponseStreak": 4, "lastSeenAt": null
}
```

`verdict`: `OK`(정상) `NO_RESPONSE`(응답 없음) `UNREGISTERED`(미등록) `MAC_MISMATCH`(MAC 불일치)

## 장애·조치

| 메서드 | 경로 | 본문 | 설명 |
| --- | --- | --- | --- |
| GET | `/incidents?status=&deviceId=` | | 장애 목록 |
| POST | `/incidents` | `{ title, severity?, category?, description?, deviceId?, ip?, occurredAt? }` | 장애 기록 |
| GET | `/incidents/stats` | | 건수, 평균 해결 시간, 분류별·심각도별·장비별 건수 |
| GET | `/incidents/:id` | | 장애 한 건과 조치들 |
| POST | `/incidents/:id/actions` | `{ note, actor?, resolve? }` | 조치 추가. `resolve: true` 면 해결 처리까지 |
| PATCH | `/incidents/:id` | `{ status?, title?, severity?, category?, description? }` | 수정. 보낸 칸만 바뀐다. 삭제 API 는 없다 |

`severity`: `LOW` `MEDIUM` `HIGH`

## 변경 이력

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/audit?entity=&limit=` | 최근 변경부터. `entity`: `device` `subnet` `incident` `scan` |

## 스캐너 (컨테이너, `http://127.0.0.1:4100`)

백엔드만 부른다. 화면이나 사용자가 직접 부르지 않는다.

| 메서드 | 경로 | 본문 | 설명 |
| --- | --- | --- | --- |
| GET | `/health` | | 스캐너의 인터페이스와 허용 범위 |
| POST | `/scan` | `{ cidr }` | ping·ARP 스캔. `ALLOWED_CIDRS` 밖이면 403, `Origin` 헤더가 있으면 403, JSON 이 아니면 415, 다른 스캔이 돌고 있으면 429 |
