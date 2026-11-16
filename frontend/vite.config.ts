import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react()],
  server: {
    // 화면에서 /api 로 보낸 요청을 백엔드(4000번)로 넘긴다.
    proxy: { "/api": "http://127.0.0.1:4000" },
  },
});
