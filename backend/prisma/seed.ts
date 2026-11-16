// npm run db:seed : 대장을 비우고 실습망 예시 데이터로 채운다. (기존 데이터는 지워진다)
import { prisma } from "../src/db.js";
import { resetToLabLedger } from "../src/labLedger.js";

await resetToLabLedger(prisma);
const device = await prisma.device.findUniqueOrThrow({ where: { name: "sales-printer" } });
await prisma.incident.create({
  data: {
    title: "영업부 프린터 인쇄 불가",
    description: "오전부터 인쇄 작업이 대기열에 쌓이기만 함",
    deviceId: device.id,
    ip: "10.10.10.20",
    actions: { create: [{ note: "프린터 전원 재시작, 대기열 삭제 후 정상 인쇄 확인", actor: "전산 담당" }] },
    status: "RESOLVED",
    resolvedAt: new Date(),
  },
});
console.log("실습망 예시 대장을 넣었습니다.");
await prisma.$disconnect();
