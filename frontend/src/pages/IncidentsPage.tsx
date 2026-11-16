import { type FormEvent, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { type Device, type Incident, api, formatTime, useLoad } from "../api";
import { ErrorBox, Section } from "../ui";

export function IncidentsPage() {
  // 스캔 화면의 "장애로 기록" 링크가 ?ip=…&deviceId=…&title=… 를 붙여 보낸다.
  const [params, setParams] = useSearchParams();
  const incidents = useLoad<Incident[]>("/incidents");
  const devices = useLoad<Device[]>("/devices");
  const [form, setForm] = useState({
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
        description: form.description || undefined,
        ip: form.ip || null,
        deviceId: form.deviceId ? Number(form.deviceId) : null,
      });
      setForm({ title: "", description: "", ip: "", deviceId: "" });
      setParams({});
      incidents.reload();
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
          <label>증상<textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <div className="actions"><button type="submit">기록</button></div>
        </form>
        <ErrorBox message={error} />
      </Section>

      <Section title="장애·조치 이력">
        <ErrorBox message={incidents.error} />
        {incidents.data?.length === 0 && <p className="empty">기록된 장애가 없습니다.</p>}
        {incidents.data?.map((i) => <IncidentCard key={i.id} incident={i} onChange={incidents.reload} />)}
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
