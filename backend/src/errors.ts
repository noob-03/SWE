// 사용자에게 보여 줄 오류. status 는 HTTP 상태 코드.
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (m: string) => new HttpError(400, m);
export const forbidden = (m: string) => new HttpError(403, m);
export const notFound = (m: string) => new HttpError(404, m);
export const conflict = (m: string) => new HttpError(409, m);

// 계산 함수(ip.ts, vlsm.ts)가 던지는 일반 Error 를 400 으로 바꿔 준다.
export function asBadRequest<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    throw badRequest(e instanceof Error ? e.message : String(e));
  }
}

// URL 의 :id 를 숫자로 읽는다.
export function idParam(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw badRequest("잘못된 id");
  return n;
}
