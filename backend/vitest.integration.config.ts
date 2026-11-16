// DB 를 쓰는 테스트용 설정. 개발용 DB(ipam)를 건드리지 않도록 ipam_test 를 따로 쓴다.
import { defineConfig } from "vitest/config";

const TEST_DB = process.env.TEST_DATABASE_URL ?? "mysql://root:ipam@127.0.0.1:3307/ipam_test";

export default defineConfig({
  test: {
    env: { DATABASE_URL: TEST_DB, SCANNER_URL: process.env.SCANNER_URL ?? "http://127.0.0.1:4100" },
    globalSetup: "./tests/globalSetup.ts",
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
