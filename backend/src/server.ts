import { app } from "./app.js";
import { failStaleScans } from "./services/scan.js";

const port = Number(process.env.PORT ?? 4000);
// 로컬 개발용 도구라 내 컴퓨터(127.0.0.1)에서만 접속을 받는다.
const stale = await failStaleScans();
if (stale > 0) console.log(`중단된 채 남아 있던 스캔 ${stale}건을 실패로 정리했습니다`);
app.listen(port, "127.0.0.1", () => console.log(`API: http://127.0.0.1:${port}/api`));
