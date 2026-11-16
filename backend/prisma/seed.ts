// npm run db:seed : 대장을 비우고 실습망 예시 데이터로 채운다. (기존 데이터는 지워진다)
// 장애 이력은 화면을 채워 보기 위한 지어낸 예시다.
import type { Severity } from "@prisma/client";
import { prisma } from "../src/db.js";
import { resetToLabLedger } from "../src/labLedger.js";

await resetToLabLedger(prisma);

const daysAgo = (days: number, hour = 9, minute = 0) => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(hour, minute, 0, 0);
  return d;
};
const hoursAfter = (d: Date, hours: number) => new Date(d.getTime() + hours * 3_600_000);

interface Sample {
  title: string;
  device?: string;
  ip?: string;
  severity: Severity;
  category: string;
  description: string;
  at: Date;
  resolvedAfterHours?: number; // 없으면 미해결
  actions: [afterHours: number, actor: string, note: string][];
}

const SAMPLES: Sample[] = [
  { title: "영업부 프린터 인쇄 불가", device: "sales-printer", ip: "10.10.10.20", severity: "MEDIUM", category: "하드웨어", description: "오전부터 인쇄 작업이 대기열에 쌓이기만 함", at: daysAgo(34, 9, 20), resolvedAfterHours: 1.5,
    actions: [[0.5, "전산 담당", "프린터 전원 재시작, 변화 없음"], [1.5, "전산 담당", "PC 쪽 대기열 삭제 후 정상 인쇄 확인"]] },
  { title: "영업부 PC 두 대 IP 충돌 경고", device: "sales-pc2", ip: "10.10.10.12", severity: "HIGH", category: "네트워크", description: "sales-pc2 에 'IP 주소 충돌' 알림. 엑셀 대장에는 한 대만 적혀 있었음", at: daysAgo(30, 14, 5), resolvedAfterHours: 3,
    actions: [[1, "전산 담당", "ARP 표로 같은 IP 를 쓰는 다른 MAC 확인 → 개인 노트북에 수동으로 넣은 주소였음"], [3, "전산 담당", "노트북의 수동 IP 제거. 재발 방지를 위해 IP 는 대장에서만 할당하기로 공지"]] },
  { title: "개발 서버 디스크 사용률 90% 초과", device: "dev-server", ip: "10.10.10.80", severity: "HIGH", category: "소프트웨어", description: "빌드 산출물이 쌓여 디스크가 거의 참", at: daysAgo(27, 11, 0), resolvedAfterHours: 5,
    actions: [[2, "김개발", "30일 지난 빌드 산출물 삭제, 사용률 61%"], [5, "김개발", "주 1회 자동 정리 작업 등록"]] },
  { title: "총무부 PC 네트워크 끊김", device: "admin-pc1", ip: "10.10.10.101", severity: "MEDIUM", category: "네트워크", description: "간헐적으로 인터넷이 끊긴다는 신고", at: daysAgo(22, 10, 30), resolvedAfterHours: 26,
    actions: [[1, "전산 담당", "ping 손실 확인. 랜선 접촉 불량 의심"], [26, "전산 담당", "랜선 교체 후 하루 동안 손실 없음"]] },
  { title: "NAS 백업 실패 알림", device: "dev-nas", ip: "10.10.10.81", severity: "MEDIUM", category: "소프트웨어", description: "야간 백업 작업이 이틀 연속 실패", at: daysAgo(18, 8, 40), resolvedAfterHours: 4,
    actions: [[4, "이개발", "백업 계정 비밀번호 만료가 원인. 갱신 후 수동 백업 성공"]] },
  { title: "영업부 PC 부팅 불가", device: "sales-pc3", ip: "10.10.10.13", severity: "MEDIUM", category: "하드웨어", description: "전원은 들어오나 화면이 나오지 않음", at: daysAgo(15, 9, 5), resolvedAfterHours: 50,
    actions: [[1, "전산 담당", "메모리 재장착, 변화 없음. 예비 노트북(spare-laptop-01) 임시 지급"], [50, "전산 담당", "제조사 수리(메인보드 교체) 후 복귀, 예비 노트북 회수"]] },
  { title: "총무부 복합기 스캔 전송 실패", device: "admin-printer", ip: "10.10.10.105", severity: "LOW", category: "소프트웨어", description: "스캔한 문서가 공유 폴더에 저장되지 않음", at: daysAgo(11, 15, 10), resolvedAfterHours: 2,
    actions: [[2, "전산 담당", "공유 폴더 경로가 바뀐 것을 복합기 주소록에 반영"]] },
  { title: "개발부 스위치 포트 불량", device: "dev-gw", ip: "10.10.10.65", severity: "HIGH", category: "네트워크", description: "7번 포트에 연결된 장비가 링크가 올라오지 않음", at: daysAgo(8, 13, 30), resolvedAfterHours: 1,
    actions: [[1, "전산 담당", "9번 포트로 옮겨 연결 복구. 7번 포트는 사용 금지 표시"]] },
  { title: "admin-pc3 장기간 응답 없음", device: "admin-pc3", ip: "10.10.10.103", severity: "LOW", category: "확인 필요", description: "스캔에서 계속 응답 없음으로 나옴. 사용자가 장기 출장 중인지 확인 필요", at: daysAgo(3, 10, 0),
    actions: [[2, "전산 담당", "총무부에 문의함. 박총무 출장 복귀일 확인 중 - 그때까지 IP 는 회수하지 않음"]] },
  { title: "영업부망에 대장에 없는 장비", ip: "10.10.10.30", severity: "MEDIUM", category: "확인 필요", description: "스캔에서 미등록 장비 발견. 누구 것인지 모름", at: daysAgo(1, 16, 20), actions: [] },
];

for (const s of SAMPLES) {
  const device = s.device ? await prisma.device.findUniqueOrThrow({ where: { name: s.device } }) : null;
  const resolvedAt = s.resolvedAfterHours === undefined ? null : hoursAfter(s.at, s.resolvedAfterHours);
  await prisma.incident.create({
    data: {
      title: s.title,
      description: s.description,
      severity: s.severity,
      category: s.category,
      ip: s.ip,
      deviceId: device?.id,
      occurredAt: s.at,
      createdAt: s.at,
      status: resolvedAt ? "RESOLVED" : "OPEN",
      resolvedAt,
      actions: { create: s.actions.map(([h, actor, note]) => ({ actor, note, createdAt: hoursAfter(s.at, h) })) },
    },
  });
}

await prisma.auditLog.create({ data: { actor: "시스템", action: "예시 데이터", entity: "device", summary: "실습망 예시 대장과 장애 이력을 넣음" } });
console.log(`예시 대장을 넣었습니다: 장비 ${await prisma.device.count()}대, IP ${await prisma.ipAllocation.count()}개, 장애 ${SAMPLES.length}건`);
await prisma.$disconnect();
