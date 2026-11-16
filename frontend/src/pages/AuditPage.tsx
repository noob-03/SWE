import { useState } from "react";
import { Link } from "react-router-dom";
import { type AuditLog, formatTime, useLoad } from "../api";
import { ErrorBox, Loading, Section } from "../ui";

const ENTITY_LABEL: Record<AuditLog["entity"], string> = { device: "장비·IP", subnet: "서브넷", incident: "장애", scan: "스캔" };

// 누가 언제 대장의 무엇을 바꿨는지 보여 준다.
export function AuditPage() {
  const [entity, setEntity] = useState("");
  const { data, error, loading } = useLoad<AuditLog[]>(`/audit${entity ? `?entity=${entity}` : ""}`);
  return (
    <Section
      title="변경 이력"
      aside={
        <select aria-label="종류" value={entity} onChange={(e) => setEntity(e.target.value)}>
          <option value="">전체</option>
          {Object.entries(ENTITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      }
    >
      <p className="help">대장을 바꾼 작업이 자동으로 기록됩니다. 최근 200건까지 보여 줍니다.</p>
      <Loading when={loading} />
      <ErrorBox message={error} />
      {data?.length === 0 && <p className="empty">기록이 없습니다.</p>}
      {data && data.length > 0 && <AuditTable logs={data} />}
    </Section>
  );
}

export function AuditTable({ logs }: { logs: AuditLog[] }) {
  return (
    <table>
      <thead>
        <tr><th>시각</th><th>작업자</th><th>종류</th><th>작업</th><th>내용</th></tr>
      </thead>
      <tbody>
        {logs.map((l) => (
          <tr key={l.id}>
            <td>{formatTime(l.createdAt)}</td>
            <td>{l.actor ?? <span className="muted-text">(이름 없음)</span>}</td>
            <td>{ENTITY_LABEL[l.entity]}</td>
            <td>{l.action}</td>
            <td className="note wide">
              {l.summary}
              {l.entity === "device" && l.entityId && l.action !== "장비 삭제" && <> · <Link to={`/devices/${l.entityId}`}>장비 보기</Link></>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
