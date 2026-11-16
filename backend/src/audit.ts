// 변경 이력 남기기. 대장을 바꾸는 API 는 성공한 뒤에 audit() 을 한 번 부른다.
import type { Prisma } from "@prisma/client";
import type { Request } from "express";
import { prisma } from "./db.js";

// 작업자 이름은 화면이 x-actor 헤더로 보낸다(로그인 기능이 없어 스스로 적은 이름이다).
// HTTP 헤더에는 한글을 그대로 넣을 수 없어서 화면이 encodeURIComponent 로 바꿔 보낸다.
export function actorOf(req: Request): string | null {
  const raw = req.header("x-actor");
  if (!raw) return null;
  try {
    return decodeURIComponent(raw).trim().slice(0, 50) || null;
  } catch {
    return null;
  }
}

export type Entity = "device" | "subnet" | "incident" | "scan";

export async function audit(
  req: Request,
  action: string,
  entity: Entity,
  entityId: number | null,
  summary: string,
  db: Prisma.TransactionClient = prisma,
) {
  await db.auditLog.create({
    data: { actor: actorOf(req), action, entity, entityId, summary: summary.slice(0, 300) },
  });
}
