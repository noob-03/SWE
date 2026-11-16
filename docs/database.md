# 데이터 구조

정의는 `backend/prisma/schema.prisma` 에 있다.

```mermaid
erDiagram
    Department ||--o{ Subnet : "가진다"
    Department ||--o{ Device : "소속"
    Subnet ||--o{ IpAllocation : "주소를 내준다"
    Device ||--o{ IpAllocation : "주소를 받는다"
    Subnet ||--o{ ScanRun : "스캔된다"
    ScanRun ||--o{ ScanResult : "결과"
    Device ||--o{ Incident : "장애"
    Incident ||--o{ IncidentAction : "조치"

    Department { int id PK
                 string name UK }
    Subnet { int id PK
             string network
             int prefix
             uint networkInt
             uint broadcastInt
             int departmentId FK }
    Device { int id PK
             string name UK
             enum type
             enum status
             string mac UK
             string assetTag UK
             int departmentId FK }
    IpAllocation { int id PK
                   string ip UK
                   uint ipInt
                   int subnetId FK
                   int deviceId FK }
    ScanRun { int id PK
              enum status
              datetime startedAt
              int subnetId FK }
    ScanResult { int id PK
                 string ip
                 enum verdict
                 bool pingOk
                 bool arpOk
                 string observedMac
                 string ledgerMac
                 int scanRunId FK }
    Incident { int id PK
               string title
               enum severity
               enum status
               int deviceId FK }
    IncidentAction { int id PK
                     string note
                     int incidentId FK }
    AuditLog { int id PK
               string actor
               string action
               string entity
               int entityId
               string summary }
```

## 규칙을 DB 가 지키게 한 곳

| 규칙 | 장치 |
| --- | --- |
| 같은 IP 는 한 번만 할당된다 | `IpAllocation.ip` UNIQUE |
| 같은 MAC·이름·자산번호는 한 장비에만 | `Device.mac`, `name`, `assetTag` UNIQUE |
| 같은 서브넷은 한 번만 등록된다 | `Subnet(network, prefix)` UNIQUE |
| 할당이 남은 서브넷은 지울 수 없다 | `IpAllocation.subnetId` FK (RESTRICT) |
| 장비를 지우면 그 장비의 IP 가 해제된다 | `IpAllocation.deviceId` FK (CASCADE) |
| 장비를 지워도 장애 이력은 남는다 | `Incident.deviceId` FK (SET NULL) |

DB 제약으로 표현할 수 없어 코드에서 지키는 규칙:

| 규칙 | 위치 |
| --- | --- |
| 서브넷끼리 겹치지 않는다 | `services/subnets.ts` (Serializable 트랜잭션 안에서 겹침 검사) |
| IP 는 그 서브넷의 호스트 주소여야 한다 | `services/allocation.ts` |
| 같은 서브넷의 할당은 한 번에 하나씩 | `services/allocation.ts` (`SELECT … FOR UPDATE`) |
| 폐기한 장비는 IP 를 가질 수 없다 | `services/allocation.ts`, `routes/devices.ts` |

## 설계에서 정한 것

- **IP 를 문자열과 정수 두 가지로 저장한다.** 문자열(`ip`)은 사람이 읽고 유일성을 검사하는 데, 정수(`ipInt`)는
  범위 비교와 숫자 순서 정렬에 쓴다. 문자열로 정렬하면 `10.10.10.100` 이 `10.10.10.9` 보다 앞에 온다.
- **스캔 결과는 스냅숏이다.** `ScanResult` 는 장비를 FK 로 참조하지 않고 그때의 장비 이름과 MAC 을 복사해 둔다.
  대장이 나중에 바뀌어도 "그날 무엇을 보고 그렇게 판정했는지"가 남는다.
- **변경 이력은 아무것도 참조하지 않는다.** 장비를 지워도 그 장비를 누가 지웠는지는 남아야 한다.
- **'없음' 판정이 없다.** `Verdict` 열거형에 삭제를 뜻하는 값이 아예 없어서, 스캔이 대장의 줄을 지우는 경로가 없다.
