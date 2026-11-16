import { Link } from "react-router-dom";
import { type Dashboard, SEVERITY_LABEL, STATUS_LABEL, TYPE_LABEL, formatTime, useLoad } from "../api";
import { ErrorBox, Section } from "../ui";

export function DashboardPage() {
  const { data, error } = useLoad<Dashboard>("/dashboard");
  if (error) return <ErrorBox message={error} />;
  if (!data) return <p>불러오는 중…</p>;

  const usable = data.subnets.reduce((sum, s) => sum + s.usable, 0);
  const allocated = data.subnets.reduce((sum, s) => sum + s.allocated, 0);
  // 서브넷마다 마지막 스캔의 차이를 더한다.
  const diff = { noResponse: 0, unregistered: 0, macMismatch: 0 };
  for (const s of data.subnets) {
    if (!s.lastScan) continue;
    diff.noResponse += s.lastScan.noResponseCount;
    diff.unregistered += s.lastScan.unregisteredCount;
    diff.macMismatch += s.lastScan.macMismatchCount;
  }
  const diffTotal = diff.noResponse + diff.unregistered + diff.macMismatch;
  const neverScanned = data.subnets.filter((s) => !s.lastScan).length;

  return (
    <>
      <div className="stats">
        <div className="stat"><b>{data.subnets.length}</b>서브넷</div>
        <div className="stat"><b>{data.deviceCount}</b>등록 장비</div>
        <div className="stat"><b>{allocated}<small> / {usable}</small></b>할당된 IP</div>
        <Link to="/scan" className="stat"><b className={diffTotal > 0 ? "warn-text" : ""}>{diffTotal}</b>대장과 다른 곳</Link>
        <Link to="/incidents" className="stat"><b className={data.openIncidents > 0 ? "warn-text" : ""}>{data.openIncidents}</b>미해결 장애</Link>
      </div>

      <Section title="서브넷별 현황">
        {data.subnets.length === 0 && (
          <p className="empty">등록된 서브넷이 없습니다. <Link to="/subnets">서브넷 설계</Link>에서 시작하세요.</p>
        )}
        {neverScanned > 0 && data.subnets.length > 0 && (
          <p className="help">아직 스캔하지 않은 서브넷이 {neverScanned}개 있습니다. <Link to="/scan">스캔하러 가기</Link></p>
        )}
        <div className="subnet-cards">
          {data.subnets.map((s) => {
            const scan = s.lastScan;
            const diffs = scan ? scan.noResponseCount + scan.unregisteredCount + scan.macMismatchCount : 0;
            return (
              <Link to={`/subnets/${s.id}`} className="subnet-card" key={s.id}>
                <div className="subnet-card-title">
                  <strong>{s.name}</strong>
                  <code>{s.cidr}</code>
                </div>
                <div className="bar" aria-hidden="true">
                  <div style={{ width: `${(s.allocated / s.usable) * 100}%` }} />
                </div>
                <p>할당 {s.allocated} / {s.usable}개 ({Math.round((s.allocated / s.usable) * 100)}%) · 남은 주소 {s.usable - s.allocated}개</p>
                {scan ? (
                  <p className={diffs > 0 ? "warn-text" : "ok-text"}>
                    {diffs > 0
                      ? `대장과 다른 곳 ${diffs}건 (응답 없음 ${scan.noResponseCount}, 미등록 ${scan.unregisteredCount}, MAC 불일치 ${scan.macMismatchCount})`
                      : "대장과 일치"}
                    <br />
                    <small>마지막 스캔 {formatTime(scan.finishedAt)}</small>
                  </p>
                ) : (
                  <p className="muted-text">아직 스캔하지 않음</p>
                )}
              </Link>
            );
          })}
        </div>
      </Section>

      <div className="two-col">
        <Section title="장비 구성">
          <table>
            <tbody>
              {data.devicesByType.map((g) => (
                <tr key={g.type}><td>{TYPE_LABEL[g.type]}</td><td className="num">{g.count}대</td></tr>
              ))}
            </tbody>
          </table>
          <p className="help">
            {data.devicesByStatus.map((g) => `${STATUS_LABEL[g.status]} ${g.count}대`).join(" · ")}
          </p>
        </Section>

        <Section title="최근 장애" aside={<Link to="/incidents">전체 보기</Link>}>
          {data.recentIncidents.length === 0 && <p className="empty">기록된 장애가 없습니다.</p>}
          <ul className="plain-list">
            {data.recentIncidents.map((i) => (
              <li key={i.id}>
                <span className={`badge ${i.status}`}>{i.status === "OPEN" ? "미해결" : "해결"}</span> {i.title}
                <br />
                <small className="muted-text">{[i.device?.name ?? i.ip, `심각도 ${SEVERITY_LABEL[i.severity]}`, formatTime(i.occurredAt)].filter(Boolean).join(" · ")}</small>
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section title="최근 대장 변경" aside={<Link to="/audit">전체 보기</Link>}>
        {data.recentChanges.length === 0 && <p className="empty">아직 변경 기록이 없습니다.</p>}
        <ul className="plain-list">
          {data.recentChanges.map((l) => (
            <li key={l.id}>
              <strong>{l.action}</strong> {l.summary}
              <br />
              <small className="muted-text">{formatTime(l.createdAt)} · {l.actor ?? "(이름 없음)"}</small>
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
