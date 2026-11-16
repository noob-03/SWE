import { useState } from "react";
import { Link } from "react-router-dom";
import { type CidrInfo, type Subnet, type VlsmPlan, api, useLoad } from "../api";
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
                <tr><th>부서</th><th>요청</th><th>서브넷</th><th>서브넷 마스크</th><th>사용 가능 범위</th><th>브로드캐스트</th><th>수용</th><th>여유</th></tr>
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
                    <td>{s.spareHosts}대</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="help">
              {plan.base} 중 {plan.usedAddresses}개 주소 사용, {plan.freeAddresses}개 남음
              {plan.freeBlocks.length > 0 && <> · 남은 범위: {plan.freeBlocks.map((b) => <code key={b}>{b} </code>)}</>}
            </p>
            <details className="steps">
              <summary>계산 과정 보기</summary>
              <ol>
                <li>장비 수가 많은 부서부터 놓는다: {plan.subnets.map((s) => `${s.name}(${s.hostsRequested})`).join(" → ")}</li>
                {plan.subnets.map((s) => (
                  <li key={s.cidr}><strong>{s.name}</strong>: {s.reason}. 앞 블록 바로 다음 주소에서 시작 → <code>{s.cidr}</code></li>
                ))}
              </ol>
            </details>
            <div className="actions"><button onClick={apply}>이 설계를 대장에 등록</button></div>
          </>
        )}
      </Section>

      <CidrCalculator />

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

// IP 계산기: CIDR 하나를 넣으면 네트워크 주소, 마스크, 호스트 범위를 풀어 준다. 저장하지 않는다.
function CidrCalculator() {
  const [text, setText] = useState("10.10.10.77/26");
  const [info, setInfo] = useState<CidrInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function calculate() {
    setError(null);
    setInfo(null);
    try {
      setInfo(await api<CidrInfo>("GET", `/calc?cidr=${encodeURIComponent(text)}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Section title="IP 계산기">
      <p className="help">주소와 프리픽스를 넣으면 그 주소가 속한 서브넷을 풀어서 보여 줍니다. 손으로 푼 답을 확인할 때 쓰세요.</p>
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); calculate(); }}>
        <label>주소/프리픽스<input value={text} onChange={(e) => setText(e.target.value)} /></label>
        <button type="submit" className="secondary">풀어 보기</button>
      </form>
      <ErrorBox message={error} />
      {info && (
        <table className="kv">
          <tbody>
            <tr><th>서브넷</th><td><code>{info.cidr}</code> ({info.isPrivate ? "사설 주소" : "공인 주소"})</td></tr>
            <tr><th>서브넷 마스크</th><td><code>{info.mask}</code> · 와일드카드 <code>{info.wildcard}</code></td></tr>
            <tr><th>마스크 (2진수)</th><td><code>{info.maskBinary}</code></td></tr>
            <tr><th>네트워크 (2진수)</th><td><code>{info.networkBinary}</code></td></tr>
            <tr><th>네트워크 주소</th><td><code>{info.cidr.split("/")[0]}</code></td></tr>
            <tr><th>사용 가능 범위</th><td><code>{info.firstHost} ~ {info.lastHost}</code></td></tr>
            <tr><th>브로드캐스트</th><td><code>{info.broadcast}</code></td></tr>
            <tr><th>주소 수</th><td>호스트 비트 {info.hostBits}개 → 2<sup>{info.hostBits}</sup> = {info.totalAddresses}개, 장비에 줄 수 있는 것은 {info.usableHosts}개</td></tr>
          </tbody>
        </table>
      )}
    </Section>
  );
}
