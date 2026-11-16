import { type FormEvent, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { type Department, type DeviceDetail, STATUS_LABEL, TYPE_LABEL, api, formatDate, formatTime, useLoad } from "../api";
import { ErrorBox, Section, VerdictBadge } from "../ui";
import { AuditTable } from "./AuditPage";
import { DeviceFields, type DeviceForm, EMPTY_DEVICE, toBody } from "./DevicesPage";

// 장비 한 대의 모든 것: 기본 정보, IP, 스캔에서 본 기록, 장애 이력, 변경 이력
export function DeviceDetailPage() {
  const { id } = useParams();
  const { data: d, error, reload } = useLoad<DeviceDetail>(`/devices/${id}`);
  const departments = useLoad<Department[]>("/departments");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<DeviceForm>(EMPTY_DEVICE);
  const [saveError, setSaveError] = useState<string | null>(null);

  // 수정 폼을 열 때 지금 값으로 채운다.
  useEffect(() => {
    if (!d || !editing) return;
    setForm({
      name: d.name, type: d.type, status: d.status, mac: d.mac ?? "", owner: d.owner ?? "",
      departmentId: d.department ? String(d.department.id) : "", vendor: d.vendor ?? "", model: d.model ?? "",
      location: d.location ?? "", assetTag: d.assetTag ?? "", purchasedAt: formatDate(d.purchasedAt), note: d.note ?? "",
    });
  }, [d, editing]);

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaveError(null);
    try {
      await api("PATCH", `/devices/${id}`, toBody(form));
      setEditing(false);
      reload();
    } catch (e) {
      setSaveError((e as Error).message);
    }
  }

  if (error) return <ErrorBox message={error} />;
  if (!d) return <p>불러오는 중…</p>;

  return (
    <>
      <p><Link to="/devices">← 장비 목록</Link></p>
      <Section
        title={d.name}
        aside={<button className="secondary" onClick={() => setEditing(!editing)}>{editing ? "수정 취소" : "정보 수정"}</button>}
      >
        {editing ? (
          <>
            <form className="inline-form" onSubmit={save}>
              <DeviceFields form={form} onChange={setForm} departments={departments.data ?? []} />
              <button type="submit">저장</button>
            </form>
            <ErrorBox message={saveError} />
          </>
        ) : (
          <table className="kv">
            <tbody>
              <tr><th>종류 / 상태</th><td>{TYPE_LABEL[d.type]} · <span className={`badge status-${d.status}`}>{STATUS_LABEL[d.status]}</span></td></tr>
              <tr><th>부서 / 사용자</th><td>{d.department?.name ?? "(부서 없음)"} · {d.owner ?? "(사용자 없음)"}</td></tr>
              <tr><th>위치</th><td>{d.location ?? "-"}</td></tr>
              <tr><th>제조사 / 모델</th><td>{d.vendor ?? "-"} / {d.model ?? "-"}</td></tr>
              <tr><th>자산번호 / 도입일</th><td>{d.assetTag ?? "-"} / {formatDate(d.purchasedAt) || "-"}</td></tr>
              <tr>
                <th>MAC</th>
                <td>
                  <code>{d.mac ?? "(모름)"}</code>
                  {d.macIsLocal && <span className="muted-text"> · 로컬 관리 주소(가상머신·컨테이너 또는 임의 MAC)</span>}
                </td>
              </tr>
              <tr>
                <th>IP</th>
                <td>
                  {d.allocations.length === 0 && <span className="muted-text">할당된 IP 없음</span>}
                  {d.allocations.map((a) => <div key={a.id}><code>{a.ip}</code> <span className="muted-text">{a.subnet.name}</span></div>)}
                </td>
              </tr>
              <tr><th>마지막 응답</th><td>{d.lastSeenAt ? formatTime(d.lastSeenAt) : d.scanResults.length > 0 ? "스캔에서 응답한 적 없음" : "아직 스캔 기록 없음"}</td></tr>
              <tr><th>비고</th><td>{d.note ?? "-"}</td></tr>
            </tbody>
          </table>
        )}
      </Section>

      <Section title="스캔에서 본 기록 (최근 30번)">
        {d.scanResults.length === 0 ? (
          <p className="empty">이 장비의 IP 에 대한 스캔 기록이 없습니다.</p>
        ) : (
          <table>
            <thead><tr><th>시각</th><th>IP</th><th>판정</th><th>ping</th><th>ARP</th><th>실제 MAC</th></tr></thead>
            <tbody>
              {d.scanResults.map((r) => (
                <tr key={r.id}>
                  <td>{formatTime(r.scanRun.finishedAt)}</td>
                  <td><code>{r.ip}</code></td>
                  <td><VerdictBadge verdict={r.verdict} /></td>
                  <td>{r.pingOk ? "응답" : "없음"}</td>
                  <td>{r.arpOk ? "응답" : "없음"}</td>
                  <td><code>{r.observedMac ?? ""}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      <Section title={`장애 이력 (${d.incidents.length}건)`} aside={<Link to={`/incidents?deviceId=${d.id}`}>이 장비의 장애 기록하기</Link>}>
        {d.incidents.length === 0 && <p className="empty">기록된 장애가 없습니다.</p>}
        <ul className="plain-list">
          {d.incidents.map((i) => (
            <li key={i.id}>
              <span className={`badge ${i.status}`}>{i.status === "OPEN" ? "미해결" : "해결"}</span> {i.title}
              <br />
              <small className="muted-text">{formatTime(i.occurredAt)} · 조치 {i.actions.length}건</small>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="변경 이력">
        {d.auditLogs.length === 0 ? <p className="empty">변경 기록이 없습니다.</p> : <AuditTable logs={d.auditLogs} />}
      </Section>
    </>
  );
}
