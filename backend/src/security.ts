// 브라우저를 통한 우회 공격을 막는 문지기.
//
// 이 서버는 로그인 기능이 없고 내 컴퓨터(127.0.0.1)에서만 접속을 받는다. 그런데 내가 브라우저로
// 다른 웹사이트를 열면, 그 사이트의 스크립트가 내 브라우저를 시켜 http://127.0.0.1:4000/api 로
// 요청을 보낼 수 있다(예: 몰래 스캔을 돌리거나 장비를 지움). 이것을 두 가지 검사로 막는다.
//
//   1) Origin 검사: 브라우저는 다른 사이트에서 보낸 요청에 "어느 사이트에서 왔는지"(Origin)를 붙인다.
//      우리 화면(ALLOWED_ORIGINS)에서 온 것이 아니면 거부한다.
//   2) Host 검사: 주소창의 이름을 내 컴퓨터로 향하게 속이는 수법(DNS 리바인딩)을 막기 위해,
//      요청이 가리킨 호스트 이름이 localhost / 127.0.0.1 이 아니면 거부한다.
import type { RequestHandler } from "express";

const DEFAULT_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173";

export function allowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? DEFAULT_ORIGINS).split(",").map((s) => s.trim()).filter(Boolean);
}

export const guardBrowserRequests: RequestHandler = (req, res, next) => {
  const host = (req.headers.host ?? "").replace(/:\d+$/, "");
  if (host !== "localhost" && host !== "127.0.0.1") {
    res.status(403).json({ error: "허용되지 않은 호스트 이름입니다" });
    return;
  }
  // Origin 이 없는 요청은 브라우저의 같은 출처 GET 이거나 curl·테스트 같은 도구에서 온 것이다.
  const origin = req.headers.origin;
  if (origin && !allowedOrigins().includes(origin)) {
    res.status(403).json({ error: "허용되지 않은 출처(Origin)의 요청입니다" });
    return;
  }
  next();
};
