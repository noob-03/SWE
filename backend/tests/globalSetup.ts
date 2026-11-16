// 테스트를 시작하기 전에 테스트 DB 에 테이블을 만든다(이미 있으면 아무 일도 없다).
import { execSync } from "node:child_process";

export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? "mysql://root:ipam@127.0.0.1:3307/ipam_test";
  execSync("npx prisma migrate deploy", { env: { ...process.env, DATABASE_URL: url }, stdio: "pipe" });
}
