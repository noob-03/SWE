import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // DB 를 쓰는 통합 테스트가 서로 데이터를 지우지 않도록 파일을 하나씩 순서대로 돌린다.
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
