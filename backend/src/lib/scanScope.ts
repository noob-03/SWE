// 스캔 범위 규칙: 대장에 등록된 서브넷만 스캔한다.
//
// 허락 없이 남의 망을 스캔하면 공격으로 볼 수 있다. 그래서 스캔 요청은
// "대장에 등록된 서브넷과 정확히 같은 범위"일 때만 통과시키고 나머지는 모두 거부한다.
// (스캐너 컨테이너도 ALLOWED_CIDRS 로 한 번 더 막는다.)
import { formatCidr, parseCidr } from "./ip.js";

export interface RegisteredSubnet {
  id: number;
  network: string;
  prefix: number;
}

export class ScanScopeError extends Error {}

// 스캔해도 되는 범위면 해당 서브넷을 돌려주고, 아니면 ScanScopeError 를 던진다.
export function findAllowedSubnet<T extends RegisteredSubnet>(requestedCidr: string, registered: T[]): T {
  let wanted: string;
  try {
    wanted = formatCidr(parseCidr(requestedCidr));
  } catch {
    throw new ScanScopeError(`잘못된 스캔 범위: ${requestedCidr}`);
  }
  // 사용자가 "10.10.10.5/26" 처럼 호스트 비트를 섞어 보내면 다른 뜻일 수 있으므로 거부한다.
  if (wanted !== requestedCidr.trim()) {
    throw new ScanScopeError(`스캔 범위는 네트워크 주소로 적어야 합니다: ${wanted}`);
  }
  const match = registered.find((s) => `${s.network}/${s.prefix}` === wanted);
  if (!match) {
    throw new ScanScopeError(`대장에 등록되지 않은 범위는 스캔할 수 없습니다: ${wanted}`);
  }
  return match;
}
