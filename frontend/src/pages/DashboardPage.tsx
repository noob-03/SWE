import { Link } from "react-router-dom";
import { type Dashboard, formatTime, useLoad } from "../api";
import { ErrorBox, Section } from "../ui";

export function DashboardPage() {
  const { data, error } = useLoad<Dashboard>("/dashboard");
  if (error) return <ErrorBox message={error} />;
  if (!data) return <p>불러오는 중…</p>;

  return (
    <>
      <div className="stats">
        <div className="stat"><b>{data.subnets.length}</b>서브넷</div>
        <div className="stat"><b>{data.deviceCount}</b>등록 장비</div>
        <div className="stat"><b>{data.openIncidents}</b>미해결 장애</div>
      </div>

      <Section title="서브넷별 현황">
        {data.subnets.length === 0 && (
          <p className="empty">등록된 서브넷이 없습니다. <Link to="/subnets">서브넷 설계</Link>에서 시작하세요.</p>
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
                <p>할당 {s.allocated} / {s.usable}개</p>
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
    </>
  );
}
