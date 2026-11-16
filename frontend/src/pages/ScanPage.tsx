import { useState } from "react";
import { Link } from "react-router-dom";
import { type ScanDetail, type ScanResult, type ScanRun, type Subnet, api, formatTime, useLoad } from "../api";
import { ErrorBox, Section, VerdictBadge } from "../ui";

export function ScanPage() {
  const subnets = useLoad<Subnet[]>("/subnets");
  const history = useLoad<ScanRun[]>("/scans");
  const [scan, setScan] = useState<ScanDetail | null>(null);
  const [running, setRunning] = useState<number | "all" | null>(null); // 스캔 중인 서브넷 id
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [onlyDiff, setOnlyDiff] = useState(true);

  async function start(subnetId: number) {
    setError(null);
    setNotice(null);
    setRunning(subnetId);
    try {
      setScan(await api<ScanDetail>("POST", "/scans", { subnetId }));
      history.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(null);
    }
  }
  async function startAll() {
    setError(null);
    setNotice(null);
    setRunning("all");
    try {
      const runs = await api<ScanDetail[]>("POST", "/scans/all");
      // 차이가 가장 많은 서브넷의 결과를 먼저 보여 준다.
      const diffs = (r: ScanRun) => r.noResponseCount + r.unregisteredCount + r.macMismatchCount;
      setScan([...runs].sort((a, b) => diffs(b) - diffs(a))[0]);
      setNotice(`서브넷 ${runs.length}개를 스캔했습니다. 대장과 다른 곳은 모두 ${runs.reduce((n, r) => n + diffs(r), 0)}건입니다. 아래 '스캔 기록'에서 서브넷별 결과를 볼 수 있습니다.`);
      history.reload();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRunning(null);
    }
  }
  async function open(id: number) {
    setError(null);
    setActionError(null);
    try {
      setScan(await api<ScanDetail>("GET", `/scans/${id}`));
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  // 후속 조치(대장을 바꾼다). 끝나면 같은 서브넷을 다시 스캔해서 정리된 것을 확인한다.
  async function followUp(action: () => Promise<unknown>, done: string) {
    if (!scan) return;
    setActionError(null);
    try {
      await action();
      setScan(await api<ScanDetail>("POST", "/scans", { subnetId: scan.subnet.id }));
      setNotice(`${done} 확인을 위해 다시 스캔했습니다.`);
      history.reload();
    } catch (e) {
      setActionError((e as Error).message);
    }
  }
  function register(r: ScanResult) {
    const name = prompt(`${r.ip} (MAC ${r.observedMac ?? "모름"}) 을(를) 대장에 등록합니다.\n누구의 어떤 장비인지 확인하셨나요? 장비 이름을 입력하세요.`);
    if (name?.trim()) followUp(() => api("POST", `/scan-results/${r.id}/register`, { name: name.trim() }), `${name.trim()} 을(를) 등록했습니다.`);
  }
  function acceptMac(r: ScanResult) {
    if (confirm(`${r.deviceName} 의 대장 MAC 을\n${r.ledgerMac} → ${r.observedMac}\n(으)로 바꿉니다. 장비를 교체한 것이 맞는지 확인하셨나요?`)) {
      followUp(() => api("POST", `/scan-results/${r.id}/accept-mac`), `${r.deviceName} 의 MAC 을 고쳤습니다.`);
    }
  }

  const rows = scan?.results.filter((r) => !onlyDiff || r.verdict !== "OK") ?? [];
  const isLatest = scan && history.data?.find((h) => h.subnet.id === scan.subnet.id)?.id === scan.id;

  return (
    <>
      <Section title="스캔 실행">
        <p className="help">
          대장에 등록된 서브넷만 스캔할 수 있습니다. ping 과 ARP 로 살아 있는 주소를 찾아 대장과 비교합니다.
          스캔은 대장을 바꾸지 않습니다.
        </p>
        {subnets.data?.length === 0 && <p className="empty">스캔할 서브넷이 없습니다.</p>}
        <div className="actions">
          {subnets.data && subnets.data.length > 1 && (
            <button disabled={running !== null} onClick={startAll}>{running === "all" ? "전체 스캔 중…" : "전체 스캔"}</button>
          )}
          {subnets.data?.map((s) => (
            <button key={s.id} className="secondary" disabled={running !== null} onClick={() => start(s.id)}>
              {running === s.id ? "스캔 중…" : `${s.name} ${s.cidr}`}
            </button>
          ))}
        </div>
        <ErrorBox message={error ?? subnets.error} />
        {notice && <p className="notice" role="status">{notice}</p>}
      </Section>

      {scan && (
        <Section
          title={`대조 결과: ${scan.subnet.name} ${scan.subnet.network}/${scan.subnet.prefix}`}
          aside={
            <label className="check">
              <input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} /> 대장과 다른 것만
            </label>
          }
        >
          {scan.status === "FAILED" ? (
            <ErrorBox message={`스캔 실패: ${scan.error}`} />
          ) : (
            <>
              <p className="help">
                {formatTime(scan.finishedAt)} · 주소 {scan.hostsScanned}개 검사 · 정상 {scan.okCount} · 응답 없음 {scan.noResponseCount} ·
                미등록 {scan.unregisteredCount} · MAC 불일치 {scan.macMismatchCount}
                {!isLatest && " · 지난 스캔 결과라 후속 조치 단추는 나오지 않습니다"}
              </p>
              <ErrorBox message={actionError} />
              {rows.length === 0 ? (
                <p className="empty">대장과 다른 곳이 없습니다.</p>
              ) : (
                <table>
                  <thead>
                    <tr><th>IP</th><th>판정</th><th>장비(대장)</th><th>ping</th><th>ARP</th><th>실제 MAC</th><th>설명</th><th>할 수 있는 일</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td><code>{r.ip}</code></td>
                        <td><VerdictBadge verdict={r.verdict} /></td>
                        <td>{r.deviceId && r.deviceName ? <Link to={`/devices/${r.deviceId}`}>{r.deviceName}</Link> : ""}</td>
                        <td>{r.pingOk ? "응답" : "없음"}</td>
                        <td>{r.arpOk ? "응답" : "없음"}</td>
                        <td><code>{r.observedMac ?? ""}</code></td>
                        <td className="note">
                          {r.note}
                          {r.verdict === "NO_RESPONSE" && (
                            <strong>
                              <br />
                              {r.noResponseStreak}번 연속 응답 없음 · {r.lastSeenAt ? `마지막 응답 ${formatTime(r.lastSeenAt)}` : "스캔에서 응답한 적 없음"}
                            </strong>
                          )}
                        </td>
                        <td>
                          {r.verdict !== "OK" && (
                            <div className="row-actions">
                              {isLatest && r.verdict === "UNREGISTERED" && <button className="link" onClick={() => register(r)}>대장에 등록</button>}
                              {isLatest && r.verdict === "MAC_MISMATCH" && <button className="link" onClick={() => acceptMac(r)}>대장의 MAC 고치기</button>}
                              <Link to={`/incidents?ip=${r.ip}${r.deviceId ? `&deviceId=${r.deviceId}` : ""}&title=${encodeURIComponent(`${r.ip} ${r.note.split(".")[0]}`)}`}>
                                장애로 기록
                              </Link>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {scan.noResponseCount > 0 && (
                <p className="help">
                  '응답 없음'은 장비가 없다는 뜻이 아닙니다. 꺼져 있거나 응답을 막았을 수 있으니, 담당자에게 확인한 뒤에만 대장에서 지우세요.
                  그래서 이 화면에는 '삭제' 단추가 없습니다.
                </p>
              )}
            </>
          )}
        </Section>
      )}

      <Section title="스캔 기록 (최근 50번)">
        {history.data?.length === 0 && <p className="empty">아직 스캔 기록이 없습니다.</p>}
        {history.data && history.data.length > 0 && (
          <table>
            <thead>
              <tr><th>시각</th><th>서브넷</th><th>상태</th><th>검사</th><th>정상</th><th>응답 없음</th><th>미등록</th><th>MAC 불일치</th><th>걸린 시간</th><th /></tr>
            </thead>
            <tbody>
              {history.data.map((h) => (
                <tr key={h.id} className={scan?.id === h.id ? "selected" : ""}>
                  <td>{formatTime(h.startedAt)}</td>
                  <td>{h.subnet.name}</td>
                  <td>{h.status === "DONE" ? "완료" : h.status === "FAILED" ? "실패" : "진행 중"}</td>
                  <td>{h.hostsScanned}</td>
                  <td>{h.okCount}</td>
                  <td>{h.noResponseCount}</td>
                  <td>{h.unregisteredCount}</td>
                  <td>{h.macMismatchCount}</td>
                  <td>{h.finishedAt ? `${((new Date(h.finishedAt).getTime() - new Date(h.startedAt).getTime()) / 1000).toFixed(1)}초` : ""}</td>
                  <td><button className="link" onClick={() => open(h.id)}>결과 보기</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </>
  );
}
