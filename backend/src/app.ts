import express, { type ErrorRequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "./errors.js";
import { router as auditLog } from "./routes/audit.js";
import { router as dashboard } from "./routes/dashboard.js";
import { router as devices } from "./routes/devices.js";
import { router as incidents } from "./routes/incidents.js";
import { router as scans } from "./routes/scans.js";
import { router as subnets } from "./routes/subnets.js";
import { guardBrowserRequests } from "./security.js";

export const app = express();
// 화면은 Vite 프록시를 거쳐 같은 출처로 /api 를 부르므로 CORS 허용 헤더는 필요 없다.
// 오히려 다른 사이트에서 온 요청을 적극적으로 거부한다(security.ts).
app.use(guardBrowserRequests);
app.use(express.json({ limit: "1mb" })); // CSV 가져오기를 위해 조금 넉넉하게

app.use("/api", dashboard, subnets, devices, scans, incidents, auditLog);
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "없는 경로입니다" });
});

// 모든 오류가 모이는 곳. Express 5 는 async 핸들러에서 던진 오류도 여기로 보낸다.
const onError: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
  } else if (err instanceof ZodError) {
    const first = err.issues[0];
    res.status(400).json({ error: `입력이 올바르지 않습니다: ${first.path.join(".")} - ${first.message}` });
  } else if (err instanceof SyntaxError) {
    res.status(400).json({ error: "JSON 형식이 아닙니다" });
  } else {
    console.error(err);
    res.status(500).json({ error: "서버 오류" });
  }
};
app.use(onError);
