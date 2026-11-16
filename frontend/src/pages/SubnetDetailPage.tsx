import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { type SubnetDetail, TYPE_LABEL, formatTime, useLoad } from "../api";
import { ErrorBox, Section, VerdictBadge } from "../ui";

// 서브넷의 호스트 주소를 하나씩 보여 준다: 누구에게 할당됐는지, 마지막 스캔에서 어땠는지.
export function SubnetDetailPage() {
  const { id } = useParams();
  const { data, error } = useLoad<SubnetDetail>(`/subnets/${id}`);
  const [hideFree, setHideFree] = useState(true);
  if (error) return <ErrorBox message={error} />;
  if (!data) return <p>불러오는 중…</p>;

  // "빈 주소 숨기기": 할당도 없고 스캔에서 응답도 없던 주소는 감춘다.
  const rows = data.addresses.filter((a) => !hideFree || a.device || a.verdict);

  return (
    <Section
      title={`${data.name} ${data.cidr}`}
      aside={
        <label className="check">
          <input type="checkbox" checked={hideFree} onChange={(e) => setHideFree(e.target.checked)} /> 빈 주소 숨기기
        </label>
      }
    >
      <p className="help">
        {data.department.name} · 마스크 <code>{data.mask}</code> · 사용 가능 <code>{data.firstHost} ~ {data.lastHost}</code> ·
        할당 {data.allocated} / {data.usableHosts} · 마지막 스캔 {formatTime(data.lastScanAt)} · <Link to="/scan">스캔하러 가기</Link>
      </p>
      <table>
        <thead>
          <tr><th>IP</th><th>장비</th><th>종류</th><th>대장의 MAC</th><th>마지막 스캔</th></tr>
        </thead>
        <tbody>
          {rows.map((a) => (
            <tr key={a.ip}>
              <td><code>{a.ip}</code></td>
              <td>{a.device?.name ?? <span className="muted-text">(비어 있음)</span>}</td>
              <td>{a.device ? TYPE_LABEL[a.device.type] : ""}</td>
              <td><code>{a.device?.mac ?? ""}</code></td>
              <td>{a.device || a.verdict ? <VerdictBadge verdict={a.verdict} /> : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
