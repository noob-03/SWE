import { useState } from "react";
import { Link } from "react-router-dom";
import { type ScanDetail, type ScanRun, type Subnet, api, formatTime, useLoad } from "../api";
import { ErrorBox, Section, VerdictBadge } from "../ui";

export function ScanPage() {
  const subnets = useLoad<Subnet[]>("/subnets");
  const history = useLoad<ScanRun[]>("/scans");
  const [scan, setScan] = useState<ScanDetail | null>(null);
  const [running, setRunning] = useState<number | null>(null); // 스캔 중인 서브넷 id
  const [error, setError] = useState<string | null>(null);
  const [onlyDiff, setOnlyDiff] = useState(true);

  async function start(subnetId: number) {
    setError(null);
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
  async function open(id: number) {
    setError(null);
    try {
      setScan(await api<ScanDetail>("GET", `/scans/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const rows = scan?.results.filter((r) => !onlyDiff || r.verdict !== "OK") ?? [];

  return (
    <>
      <Section title="스캔 실행">
        <p className="help">
          대장에 등록된 서브넷만 스캔할 수 있습니다. ping 과 ARP 로 살아 있는 주소를 찾아 대장과 비교합니다.
          스캔은 대장을 바꾸지 않습니다.
        </p>
        {subnets.data?.length === 0 && <p className="empty">스캔할 서브넷이 없습니다.</p>}
        <div className="actions">
          {subnets.data?.map((s) => (
            <button key={s.id} disabled={running !== null} onClick={() => start(s.id)}>
              {running === s.id ? "스캔 중…" : `${s.name} ${s.cidr} 스캔`}
            </button>
          ))}
        </div>
        <ErrorBox message={error ?? subnets.error} />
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
              </p>
              {rows.length === 0 ? (
                <p className="empty">대장과 다른 곳이 없습니다.</p>
              ) : (
                <table>
                  <thead>
                    <tr><th>IP</th><th>판정</th><th>장비(대장)</th><th>ping</th><th>ARP</th><th>실제 MAC</th><th>설명</th><th /></tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td><code>{r.ip}</code></td>
                        <td><VerdictBadge verdict={r.verdict} /></td>
                        <td>{r.deviceName ?? ""}</td>
                        <td>{r.pingOk ? "응답" : "없음"}</td>
                        <td>{r.arpOk ? "응답" : "없음"}</td>
                        <td><code>{r.observedMac ?? ""}</code></td>
                        <td className="note">{r.note}</td>
                        <td>
                          {r.verdict !== "OK" && (
                            <Link
                              to={`/incidents?ip=${r.ip}${r.deviceId ? `&deviceId=${r.deviceId}` : ""}&title=${encodeURIComponent(`${r.ip} ${r.note.split(".")[0]}`)}`}
                            >
                              장애로 기록
                            </Link>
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
                </p>
              )}
            </>
          )}
        </Section>
      )}

      <Section title="스캔 기록">
        {history.data?.length === 0 && <p className="empty">아직 스캔 기록이 없습니다.</p>}
        {history.data && history.data.length > 0 && (
          <table>
            <thead>
              <tr><th>시각</th><th>서브넷</th><th>상태</th><th>정상</th><th>응답 없음</th><th>미등록</th><th>MAC 불일치</th><th /></tr>
            </thead>
            <tbody>
              {history.data.map((h) => (
                <tr key={h.id}>
                  <td>{formatTime(h.startedAt)}</td>
                  <td>{h.subnet.name}</td>
                  <td>{h.status === "DONE" ? "완료" : h.status === "FAILED" ? "실패" : "진행 중"}</td>
                  <td>{h.okCount}</td>
                  <td>{h.noResponseCount}</td>
                  <td>{h.unregisteredCount}</td>
                  <td>{h.macMismatchCount}</td>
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
