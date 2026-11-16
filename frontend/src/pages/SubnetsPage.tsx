import { useState } from "react";
import { Link } from "react-router-dom";
import { type Subnet, type VlsmPlan, api, useLoad } from "../api";
import { ErrorBox, Section } from "../ui";

interface Row {
  name: string;
  hosts: string;
}

export function SubnetsPage() {
  const subnets = useLoad<Subnet[]>("/subnets");
  const [base, setBase] = useState("10.10.10.0/24");
  const [rows, setRows] = useState<Row[]>([
    { name: "영업부", hosts: "50" },
    { name: "개발부", hosts: "25" },
    { name: "총무부", hosts: "10" },
  ]);
  const [plan, setPlan] = useState<VlsmPlan | null>(null);
  const [error, setError] = useState<string | null>(null);

  const body = () => ({ base, departments: rows.map((r) => ({ name: r.name, hosts: Number(r.hosts) })) });
  const setRow = (i: number, patch: Partial<Row>) => {
    setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    setPlan(null); // 입력이 바뀌면 이전 계산 결과는 더 이상 맞지 않는다
  };

  async function calculate() {
    setError(null);
    setPlan(null);
    try {
      setPlan(await api<VlsmPlan>("POST", "/vlsm/plan", body()));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function apply() {
    setError(null);
    try {
      await api("POST", "/vlsm/apply", body());
      setPlan(null);
      subnets.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function remove(s: Subnet) {
    if (!confirm(`${s.name}(${s.cidr})을 대장에서 지울까요?`)) return;
    setError(null);
    try {
      await api("DELETE", `/subnets/${s.id}`);
      subnets.reload();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <Section title="서브넷 설계 (VLSM)">
        <p className="help">전체 주소 범위와 부서별 장비 수를 넣으면, 큰 부서부터 알맞은 크기의 서브넷을 나눠 줍니다.</p>
        <label className="field">
          전체 범위 (CIDR)
          <input value={base} onChange={(e) => { setBase(e.target.value); setPlan(null); }} />
        </label>
        <table className="form-table">
          <thead>
            <tr><th>부서 이름</th><th>필요한 장비 수</th><th /></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td><input aria-label="부서 이름" value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} /></td>
                <td><input aria-label="필요한 장비 수" type="number" min={1} value={r.hosts} onChange={(e) => setRow(i, { hosts: e.target.value })} /></td>
                <td><button className="link" onClick={() => { setRows(rows.filter((_, j) => j !== i)); setPlan(null); }}>삭제</button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="actions">
          <button className="secondary" onClick={() => { setRows([...rows, { name: "", hosts: "10" }]); setPlan(null); }}>부서 추가</button>
          <button onClick={calculate}>계산하기</button>
        </div>
        <ErrorBox message={error} />

        {plan && (
          <>
            <table>
              <thead>
                <tr><th>부서</th><th>요청</th><th>서브넷</th><th>서브넷 마스크</th><th>사용 가능 범위</th><th>브로드캐스트</th><th>수용</th></tr>
              </thead>
              <tbody>
                {plan.subnets.map((s) => (
                  <tr key={s.cidr}>
                    <td>{s.name}</td>
                    <td>{s.hostsRequested}대</td>
                    <td><code>{s.cidr}</code></td>
                    <td><code>{s.mask}</code></td>
                    <td><code>{s.firstHost} ~ {s.lastHost}</code></td>
                    <td><code>{s.broadcast}</code></td>
                    <td>{s.usableHosts}대</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="help">{plan.base} 중 {plan.usedAddresses}개 주소 사용, {plan.freeAddresses}개 남음</p>
            <div className="actions"><button onClick={apply}>이 설계를 대장에 등록</button></div>
          </>
        )}
      </Section>

      <Section title="등록된 서브넷">
        <ErrorBox message={subnets.error} />
        {subnets.data?.length === 0 && <p className="empty">아직 등록된 서브넷이 없습니다.</p>}
        {subnets.data && subnets.data.length > 0 && (
          <table>
            <thead>
              <tr><th>이름</th><th>부서</th><th>서브넷</th><th>마스크</th><th>사용 가능 범위</th><th>할당</th><th /></tr>
            </thead>
            <tbody>
              {subnets.data.map((s) => (
                <tr key={s.id}>
                  <td><Link to={`/subnets/${s.id}`}>{s.name}</Link></td>
                  <td>{s.department.name}</td>
                  <td><code>{s.cidr}</code></td>
                  <td><code>{s.mask}</code></td>
                  <td><code>{s.firstHost} ~ {s.lastHost}</code></td>
                  <td>{s.allocated} / {s.usableHosts}</td>
                  <td><button className="link danger" onClick={() => remove(s)}>삭제</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </>
  );
}
