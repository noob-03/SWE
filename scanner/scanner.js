// 스캐너: 실습망 안에서 ping(ICMP)과 arping(ARP)을 돌려 결과를 JSON 으로 돌려준다.
//
// 왜 컨테이너인가: ARP 는 같은 L2(같은 서브넷) 안에서만 동작한다. 그래서 스캐너를
// 부서망 3개에 모두 붙인 컨테이너로 만들고, 백엔드는 HTTP 로 스캔을 부탁한다.
//
// API
//   GET  /health        -> 스캐너가 가진 인터페이스와 허용 범위
//   POST /scan {cidr}   -> { hosts: [{ ip, pingOk, arpOk, mac }] }  (응답한 주소만)
//
// 외부 패키지 없이 Node 기본 모듈만 쓴다.
const http = require("node:http");
const os = require("node:os");
const { execFile } = require("node:child_process");

const PORT = Number(process.env.PORT || 4100);
const CONCURRENCY = 32; // 동시에 검사할 주소 수
const MIN_PREFIX = 22; // 이보다 큰 범위(/21 등)는 스캔하지 않는다
const MAX_BODY = 1024; // 요청 본문은 {"cidr":"..."} 뿐이라 1KB 면 충분하다
let scanning = false; // 한 번에 스캔 하나만 돌린다

// ---------- IP 계산 ----------
function ipToInt(ip) {
  const p = ip.split(".").map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    throw new Error(`잘못된 IP: ${ip}`);
  }
  return ((p[0] << 24) | (p[1] << 16) | (p[2] << 8) | p[3]) >>> 0;
}
function intToIp(n) {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
}
function parseCidr(cidr) {
  const m = /^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/.exec(String(cidr));
  if (!m) throw new Error(`잘못된 CIDR: ${cidr}`);
  const prefix = Number(m[2]);
  if (prefix < 0 || prefix > 32) throw new Error(`잘못된 프리픽스: ${cidr}`);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const network = (ipToInt(m[1]) & mask) >>> 0;
  const broadcast = (network | (~mask >>> 0)) >>> 0;
  return { network, broadcast, prefix };
}
// inner 가 outer 안에 완전히 들어가는가
function isInside(inner, outer) {
  return inner.network >= outer.network && inner.broadcast <= outer.broadcast;
}

const ALLOWED = (process.env.ALLOWED_CIDRS || "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean)
  .map(parseCidr);

// 스캔할 범위에 직접 붙어 있는 인터페이스를 찾는다 (ARP 는 직접 붙어 있어야 한다).
function findInterface(target) {
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs) {
      if (a.family !== "IPv4" || a.internal) continue;
      const own = parseCidr(a.cidr);
      if (isInside(target, own)) return { name, ip: a.address, mac: a.mac };
    }
  }
  return null;
}

// ---------- ping / arping ----------
function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 4000 }, (err, stdout) => {
      resolve({ ok: !err, out: String(stdout || "") });
    });
  });
}
async function ping(ip) {
  return (await run("ping", ["-c", "1", "-W", "1", ip])).ok;
}
// arping 출력 예: "Unicast reply from 10.10.10.11 [02:42:0a:0a:0a:0b] 0.012ms"
async function arping(ip, iface) {
  const r = await run("arping", ["-c", "1", "-w", "1", "-I", iface, ip]);
  const m = /\[([0-9a-fA-F:]{17})\]/.exec(r.out);
  return m ? m[1].toLowerCase() : null;
}

async function probe(ip, iface) {
  // 스캐너 자기 주소는 ARP 로 물어볼 수 없으므로 인터페이스 정보로 채운다.
  if (ip === iface.ip) return { ip, pingOk: true, arpOk: true, mac: iface.mac };
  const [pingOk, mac] = await Promise.all([ping(ip), arping(ip, iface.name)]);
  return { ip, pingOk, arpOk: mac !== null, mac };
}

async function scan(cidrText) {
  const target = parseCidr(cidrText);
  if (target.prefix < MIN_PREFIX) {
    throw httpError(400, `범위가 너무 큽니다(/${MIN_PREFIX} 이상만 허용)`);
  }
  if (!ALLOWED.some((a) => isInside(target, a))) {
    throw httpError(403, `허용된 실습망 밖의 범위입니다: ${cidrText}`);
  }
  const iface = findInterface(target);
  if (!iface) throw httpError(400, `스캐너가 직접 붙어 있지 않은 망입니다: ${cidrText}`);

  // 네트워크 주소와 브로드캐스트 주소는 빼고 호스트 주소만 검사한다.
  const ips = [];
  for (let n = target.network + 1; n < target.broadcast; n++) ips.push(intToIp(n));

  const startedAt = new Date().toISOString();
  const hosts = [];
  let next = 0;
  async function worker() {
    while (next < ips.length) {
      const r = await probe(ips[next++], iface);
      if (r.pingOk || r.arpOk) hosts.push(r);
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  hosts.sort((a, b) => ipToInt(a.ip) - ipToInt(b.ip));

  return {
    cidr: cidrText,
    interface: iface.name,
    hostsScanned: ips.length,
    startedAt,
    finishedAt: new Date().toISOString(),
    hosts,
  };
}

// ---------- HTTP ----------
function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}
function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
}
function readJson(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    let tooBig = false;
    req.on("data", (c) => {
      if (tooBig) return; // 나머지는 읽기만 하고 버린다
      data += c;
      if (data.length > MAX_BODY) {
        tooBig = true;
        data = "";
        reject(httpError(413, "요청이 너무 큽니다"));
      }
    });
    req.on("end", () => {
      if (tooBig) return;
      try {
        resolve(JSON.parse(data || "{}"));
      } catch {
        reject(httpError(400, "JSON 형식이 아닙니다"));
      }
    });
  });
}

http
  .createServer(async (req, res) => {
    try {
      if (req.method === "GET" && req.url === "/health") {
        const interfaces = Object.entries(os.networkInterfaces()).flatMap(([name, addrs]) =>
          addrs.filter((a) => a.family === "IPv4" && !a.internal).map((a) => ({ name, cidr: a.cidr, mac: a.mac })),
        );
        return send(res, 200, { ok: true, allowed: (process.env.ALLOWED_CIDRS || "").split(","), interfaces });
      }
      if (req.method === "POST" && req.url === "/scan") {
        // 브라우저에서 열린 다른 웹사이트가 이 포트로 몰래 요청을 보내는 것을 막는다.
        //  - 브라우저는 다른 사이트로 보내는 POST 에 Origin 헤더를 붙인다 -> 있으면 거부
        //  - JSON 형식(content-type)을 요구하면 브라우저가 먼저 허락을 구하는데(preflight) 우리는 허락하지 않는다
        if (req.headers.origin) throw httpError(403, "브라우저에서 직접 부를 수 없습니다");
        if (!String(req.headers["content-type"] || "").startsWith("application/json")) {
          throw httpError(415, "content-type 은 application/json 이어야 합니다");
        }
        const body = await readJson(req);
        // 스캔이 겹쳐 쌓이면 망에 패킷이 몰린다. 하나가 끝나기 전에는 다음 것을 받지 않는다.
        if (scanning) throw httpError(429, "다른 스캔이 진행 중입니다. 잠시 뒤 다시 시도하세요");
        scanning = true;
        try {
          return send(res, 200, await scan(body.cidr));
        } finally {
          scanning = false;
        }
      }
      send(res, 404, { error: "없는 경로" });
    } catch (e) {
      send(res, e.status || 400, { error: e.message });
    }
  })
  .listen(PORT, () => console.log(`scanner listening on ${PORT}`));
