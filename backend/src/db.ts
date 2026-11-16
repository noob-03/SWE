import { PrismaClient } from "@prisma/client";

// 앱 전체가 PrismaClient 하나를 같이 쓴다(연결 풀을 하나만 만들기 위해).
export const prisma = new PrismaClient();
