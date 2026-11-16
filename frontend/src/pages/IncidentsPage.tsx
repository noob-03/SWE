import { type FormEvent, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { type Device, type Incident, type IncidentStats, type Severity, SEVERITY_LABEL, api, formatTime, useLoad } from "../api";

const CATEGORIES = ["네트워크", "하드웨어", "소프트웨어", "확인 필요"];
import { ErrorBox, Section } from "../ui";

export function IncidentsPage() {
  // 스캔 화면의 "장애로 기록" 링크가 ?ip=…&deviceId=…&title=… 를 붙여 보낸다.
  const [params, setParams] = useSearchParams();
  const incidents = useLoad<Incident[]>("/incidents");
  const devices = useLoad<Device[]>("/devices");
  const stats = useLoad<IncidentStats>("/incidents/stats");
  const [filter, setFilter] = useState<"" | "OPEN" | "RESOLVED">("");
  const reloadAll = () => {
    incidents.reload();
    stats.reload();
  };
  const [form, setForm] = useState({
    severity: "MEDIUM" as Severity,
    category: "",
    title: params.get("title") ?? "",
    description: "",
    ip: params.get("ip") ?? "",
    deviceId: params.get("deviceId") ?? "",
  });
  const [error, setError] = useState<string | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await api("POST", "/incidents", {
        title: form.title,
        severity: form.severity,
        category: form.category || null,
        description: form.description || undefined,
        ip: form.ip || null,
        deviceId: form.deviceId ? Number(form.deviceId) : null,
      });
      setForm({ severity: "MEDIUM", category: "", title: "", description: "", ip: "", deviceId: "" });
      setParams({});
      reloadAll();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <Section title="장애 기록하기">
        <form className="stack-form" onSubmit={create}>
          <label>제목<input required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <div className="row">
            <label>장비
              <select value={form.deviceId} onChange={(e) => setForm({ ...form, deviceId: e.target.value })}>
                <option value="">(선택 안 함)</option>
                {devices.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
            <label>IP<input value={form.ip} onChange={(e) => setForm({ ...form, ip: e.target.value })} /></label>
          </div>
          <div className="row">
            <label>심각도
              <select value={form.severity} onChange={(e) => setForm({ ...form, severity: e.target.value as Severity })}>
                {Object.entries(SEVERITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>분류
              <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="">(미분류)</option>
                {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          </div>
          <label>증상<textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <div className="actions"><button type="submit">기록</button></div>
        </form>
        <ErrorBox message={error} />
      </Section>

      {stats.data && stats.data.total > 0 && (
        <Section title="장애 통계">
          <div className="stats">
            <div className="stat"><b>{stats.data.total}</b>전체</div>
            <div className="stat"><b className={stats.data.open > 0 ? "warn-text" : ""}>{stats.data.open}</b>미해결</div>
            <div className="stat"><b>{stats.data.resolved}</b>해결</div>
            <div className="stat"><b>{stats.data.avgResolveHours ?? "-"}<small> 시간</small></b>평균 해결 시간</div>
          </div>
          <p className="help">
            분류별: {stats.data.byCategory.map((c) => `${c.name} ${c.count}건`).join(" · ")}
            <br />
            심각도별: {stats.data.bySeverity.map((c) => `${SEVERITY_LABEL[c.name]} ${c.count}건`).join(" · ")}
            {stats.data.byDevice.length > 0 && <><br />장애가 많은 장비: {stats.data.byDevice.map((c) => `${c.name} ${c.count}건`).join(" · ")}</>}
          </p>
        </Section>
      )}

      <Section
        title="장애·조치 이력"
        aside={
          <select aria-label="상태로 거르기" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="">전체</option>
            <option value="OPEN">미해결만</option>
            <option value="RESOLVED">해결만</option>
          </select>
        }
      >
        <ErrorBox message={incidents.error} />
        {incidents.data?.length === 0 && <p className="empty">기록된 장애가 없습니다.</p>}
        {incidents.data
          ?.filter((i) => !filter || i.status === filter)
          .map((i) => <IncidentCard key={i.id} incident={i} onChange={reloadAll} />)}
      </Section>
    </>
  );
}

function IncidentCard({ incident: i, onChange }: { incident: Incident; onChange: () => void }) {
  const [note, setNote] = useState("");
  const [actor, setActor] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function send(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      setNote("");
      onChange();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const addAction = (resolve: boolean) => send(() => api("POST", `/incidents/${i.id}/actions`, { note, actor: actor || undefined, resolve }));

  return (
    <article className="incident">
      <header>
        <span className={`badge ${i.status}`}>{i.status === "OPEN" ? "미해결" : "해결"}</span>
        <span className={`badge sev-${i.severity}`}>심각도 {SEVERITY_LABEL[i.severity]}</span>
        {i.category && <span className="badge muted">{i.category}</span>}
        <strong>{i.title}</strong>
        <span className="muted-text">
          {i.device?.name} {i.ip} · 발생 {formatTime(i.occurredAt)}
          {i.resolvedAt && ` · 해결 ${formatTime(i.resolvedAt)}`}
        </span>
      </header>
      {i.description && <p>{i.description}</p>}
      {i.actions.length > 0 && (
        <ol className="timeline">
          {i.actions.map((a) => (
            <li key={a.id}>
              <span className="muted-text">{formatTime(a.createdAt)} {a.actor}</span>
              <br />
              {a.note}
            </li>
          ))}
        </ol>
      )}
      {i.status === "OPEN" ? (
        <form className="assign" onSubmit={(e) => { e.preventDefault(); addAction(false); }}>
          <input aria-label="조치 내용" required placeholder="조치 내용" value={note} onChange={(e) => setNote(e.target.value)} />
          <input aria-label="조치한 사람" className="short" placeholder="조치한 사람" value={actor} onChange={(e) => setActor(e.target.value)} />
          <button type="submit" className="secondary">조치 추가</button>
          <button type="button" disabled={!note.trim()} onClick={() => addAction(true)}>조치하고 해결 처리</button>
        </form>
      ) : (
        <button className="link" onClick={() => send(() => api("PATCH", `/incidents/${i.id}`, { status: "OPEN" }))}>다시 열기</button>
      )}
      <ErrorBox message={error} />
    </article>
  );
}
