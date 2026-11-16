import { type FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import {
  type Department, type Device, type DeviceStatus, type DeviceType, type ImportResult, type Subnet,
  STATUS_LABEL, TYPE_LABEL, api, useLoad,
} from "../api";
import { ErrorBox, Loading, Section } from "../ui";

export const EMPTY_DEVICE = {
  name: "", type: "PC" as DeviceType, status: "IN_USE" as DeviceStatus, mac: "", owner: "", departmentId: "",
  vendor: "", model: "", location: "", assetTag: "", purchasedAt: "", note: "",
};
export type DeviceForm = typeof EMPTY_DEVICE;

// 장비 등록과 수정이 같이 쓰는 입력 칸들
export function DeviceFields(props: { form: DeviceForm; onChange: (f: DeviceForm) => void; departments: Department[] }) {
  const { form } = props;
  const set = (patch: Partial<DeviceForm>) => props.onChange({ ...form, ...patch });
  return (
    <>
      <label>이름<input required value={form.name} onChange={(e) => set({ name: e.target.value })} /></label>
      <label>종류
        <select value={form.type} onChange={(e) => set({ type: e.target.value as DeviceType })}>
          {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label>상태
        <select value={form.status} onChange={(e) => set({ status: e.target.value as DeviceStatus })}>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label>MAC 주소<input placeholder="aa:bb:cc:dd:ee:ff" value={form.mac} onChange={(e) => set({ mac: e.target.value })} /></label>
      <label>사용자<input value={form.owner} onChange={(e) => set({ owner: e.target.value })} /></label>
      <label>부서
        <select value={form.departmentId} onChange={(e) => set({ departmentId: e.target.value })}>
          <option value="">(없음)</option>
          {props.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label>제조사<input value={form.vendor} onChange={(e) => set({ vendor: e.target.value })} /></label>
      <label>모델<input value={form.model} onChange={(e) => set({ model: e.target.value })} /></label>
      <label>위치<input value={form.location} onChange={(e) => set({ location: e.target.value })} /></label>
      <label>자산번호<input value={form.assetTag} onChange={(e) => set({ assetTag: e.target.value })} /></label>
      <label>도입일<input type="date" value={form.purchasedAt} onChange={(e) => set({ purchasedAt: e.target.value })} /></label>
      <label className="grow">비고<input value={form.note} onChange={(e) => set({ note: e.target.value })} /></label>
    </>
  );
}
export const toBody = (f: DeviceForm) => ({ ...f, departmentId: f.departmentId ? Number(f.departmentId) : null });

export function DevicesPage() {
  const devices = useLoad<Device[]>("/devices");
  const subnets = useLoad<Subnet[]>("/subnets");
  const departments = useLoad<Department[]>("/departments");
  const [form, setForm] = useState(EMPTY_DEVICE);
  const [formError, setFormError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<number | null>(null); // IP 할당 폼을 펼친 장비
  // 목록 거르기
  const [query, setQuery] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [dept, setDept] = useState("");

  // 요청을 보내고, 성공하면 목록을 새로 고친다. 실패하면 오류 문장을 보여 준다.
  async function run(action: () => Promise<unknown>) {
    setError(null);
    try {
      await action();
      devices.reload();
      subnets.reload();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  }

  async function addDevice(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    try {
      await api("POST", "/devices", toBody(form));
      setForm(EMPTY_DEVICE);
      devices.reload();
    } catch (e) {
      setFormError((e as Error).message);
    }
  }

  // 검색어는 이름·사용자·MAC·IP·위치·자산번호·모델 어디에 있어도 찾는다.
  const q = query.trim().toLowerCase();
  const shown = (devices.data ?? []).filter((d) => {
    if (type && d.type !== type) return false;
    if (status && d.status !== status) return false;
    if (dept && String(d.department?.id ?? "none") !== dept) return false;
    if (!q) return true;
    const haystack = [d.name, d.owner, d.mac, d.location, d.assetTag, d.vendor, d.model, d.note, ...d.allocations.map((a) => a.ip)];
    return haystack.some((v) => v?.toLowerCase().includes(q));
  });

  return (
    <>
      <Section title="장비 등록">
        <form className="inline-form" onSubmit={addDevice}>
          <DeviceFields form={form} onChange={setForm} departments={departments.data ?? []} />
          <button type="submit">등록</button>
        </form>
        <ErrorBox message={formError} />
      </Section>

      <CsvSection onImported={() => { devices.reload(); subnets.reload(); }} />

      <Section title={`장비 목록 (${shown.length}${devices.data && shown.length !== devices.data.length ? ` / ${devices.data.length}` : ""}대)`}>
        <div className="inline-form filters">
          <label className="grow">검색<input type="search" placeholder="이름, 사용자, MAC, IP, 위치, 자산번호" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
          <label>종류
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">전체</option>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>상태
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">전체</option>
              {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>부서
            <select value={dept} onChange={(e) => setDept(e.target.value)}>
              <option value="">전체</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              <option value="none">(부서 없음)</option>
            </select>
          </label>
        </div>
        <Loading when={devices.loading} />
        <ErrorBox message={error ?? devices.error} />
        {devices.data?.length === 0 && <p className="empty">등록된 장비가 없습니다.</p>}
        {devices.data && devices.data.length > 0 && shown.length === 0 && <p className="empty">조건에 맞는 장비가 없습니다.</p>}
        {shown.length > 0 && (
          <table>
            <thead>
              <tr><th>이름</th><th>종류</th><th>상태</th><th>부서</th><th>사용자</th><th>위치</th><th>MAC</th><th>IP</th><th /></tr>
            </thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.id}>
                  <td><Link to={`/devices/${d.id}`}>{d.name}</Link></td>
                  <td>{TYPE_LABEL[d.type]}</td>
                  <td><span className={`badge status-${d.status}`}>{STATUS_LABEL[d.status]}</span></td>
                  <td>{d.department?.name ?? ""}</td>
                  <td>{d.owner ?? ""}</td>
                  <td>{d.location ?? ""}</td>
                  <td><code>{d.mac ?? ""}</code></td>
                  <td>
                    {d.allocations.map((a) => (
                      <div key={a.id} className="ip-line">
                        <code>{a.ip}</code>
                        <button
                          className="link danger"
                          onClick={() => confirm(`${d.name} 의 ${a.ip} 할당을 해제할까요?`) && run(() => api("DELETE", `/allocations/${a.id}`))}
                        >
                          해제
                        </button>
                      </div>
                    ))}
                    {d.status === "RETIRED" ? null : assignFor === d.id ? (
                      <AssignForm
                        subnets={subnets.data ?? []}
                        onCancel={() => setAssignFor(null)}
                        onSubmit={async (subnetId, ip) => {
                          const ok = await run(() => api("POST", `/devices/${d.id}/allocations`, { subnetId, ip }));
                          if (ok) setAssignFor(null);
                        }}
                      />
                    ) : (
                      <button className="link" onClick={() => setAssignFor(d.id)}>IP 할당</button>
                    )}
                  </td>
                  <td>
                    <button
                      className="link danger"
                      onClick={() =>
                        confirm(`${d.name} 을(를) 대장에서 지울까요? 할당된 IP ${d.allocations.length}개도 함께 해제됩니다.`) &&
                        run(() => api("DELETE", `/devices/${d.id}`))
                      }
                    >
                      삭제
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
    </>
  );
}

function AssignForm(props: { subnets: Subnet[]; onSubmit: (subnetId: number, ip: string) => void; onCancel: () => void }) {
  const [subnetId, setSubnetId] = useState(props.subnets[0]?.id ?? 0);
  const [ip, setIp] = useState("");
  if (props.subnets.length === 0) return <span className="muted-text">먼저 서브넷을 등록하세요</span>;
  const subnet = props.subnets.find((s) => s.id === subnetId);
  return (
    <form
      className="assign"
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit(subnetId, ip);
      }}
    >
      <select aria-label="서브넷" value={subnetId} onChange={(e) => setSubnetId(Number(e.target.value))}>
        {props.subnets.map((s) => <option key={s.id} value={s.id}>{s.name} {s.cidr} (남은 {s.usableHosts - s.allocated})</option>)}
      </select>
      <input aria-label="IP 주소" placeholder={subnet ? `비우면 자동 (${subnet.firstHost}~)` : "비우면 자동 할당"} value={ip} onChange={(e) => setIp(e.target.value)} />
      <button type="submit">할당</button>
      <button type="button" className="link" onClick={props.onCancel}>취소</button>
    </form>
  );
}

// 엑셀 대장에서 옮겨 오거나 엑셀로 내보낸다.
function CsvSection({ onImported }: { onImported: () => void }) {
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(dryRun: boolean) {
    setError(null);
    try {
      const r = await api<ImportResult>("POST", "/devices/import", { csv, dryRun });
      setResult(r);
      if (r.created > 0) {
        setCsv("");
        setFileName("");
        onImported();
      }
    } catch (e) {
      setResult(null);
      setError((e as Error).message);
    }
  }
  const failed = result?.rows.filter((r) => r.errors.length > 0) ?? [];

  return (
    <Section title="엑셀(CSV)로 내보내기·가져오기" aside={<a className="button secondary" href="/api/devices/export.csv">대장 내려받기 (CSV)</a>}>
      <details>
        <summary>CSV 파일에서 장비 가져오기</summary>
        <p className="help">
          첫 줄은 머리글입니다. 쓸 수 있는 칸: <code>이름, 종류, 상태, MAC, 사용자, 부서, 제조사, 모델, 위치, 자산번호, 도입일, IP, 비고</code> ('이름'만 필수).
          IP 가 여러 개면 <code>;</code> 로 잇습니다. 내려받은 파일과 같은 모양입니다. 한 줄이라도 틀리면 아무것도 넣지 않습니다.
        </p>
        <div className="actions">
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="CSV 파일"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              setResult(null);
              setError(null);
              setFileName(file?.name ?? "");
              setCsv(file ? await file.text() : "");
            }}
          />
          <button className="secondary" disabled={!csv} onClick={() => send(true)}>미리 검사</button>
          <button disabled={!csv || !result?.ok || result.created > 0} onClick={() => send(false)}>가져오기</button>
        </div>
        <ErrorBox message={error} />
        {result && result.created > 0 && <p className="ok-text">장비 {result.created}대를 등록했습니다.</p>}
        {result && result.created === 0 && result.ok && <p className="ok-text">{fileName}: {result.total}줄 모두 문제없습니다. '가져오기'를 누르면 등록됩니다.</p>}
        {failed.length > 0 && (
          <>
            <p className="warn-text">{result!.total}줄 중 {failed.length}줄에 문제가 있어 아무것도 넣지 않았습니다.</p>
            <table>
              <thead><tr><th>줄</th><th>이름</th><th>문제</th></tr></thead>
              <tbody>
                {failed.map((r) => (
                  <tr key={r.line}><td>{r.line}</td><td>{r.name}</td><td className="note wide">{r.errors.join(" / ")}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </details>
    </Section>
  );
}
