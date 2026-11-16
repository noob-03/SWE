import { type FormEvent, useState } from "react";
import { type Department, type Device, type DeviceType, type Subnet, TYPE_LABEL, api, useLoad } from "../api";
import { ErrorBox, Section } from "../ui";

const EMPTY = { name: "", type: "PC" as DeviceType, mac: "", owner: "", departmentId: "" };

export function DevicesPage() {
  const devices = useLoad<Device[]>("/devices");
  const subnets = useLoad<Subnet[]>("/subnets");
  const departments = useLoad<Department[]>("/departments");
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<number | null>(null); // IP 할당 폼을 펼친 장비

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
    const ok = await run(() =>
      api("POST", "/devices", { ...form, departmentId: form.departmentId ? Number(form.departmentId) : null }),
    );
    if (ok) setForm(EMPTY);
  }

  return (
    <>
      <Section title="장비 등록">
        <form className="inline-form" onSubmit={addDevice}>
          <label>이름<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>종류
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as DeviceType })}>
              {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>MAC 주소<input placeholder="aa:bb:cc:dd:ee:ff" value={form.mac} onChange={(e) => setForm({ ...form, mac: e.target.value })} /></label>
          <label>사용자<input value={form.owner} onChange={(e) => setForm({ ...form, owner: e.target.value })} /></label>
          <label>부서
            <select value={form.departmentId} onChange={(e) => setForm({ ...form, departmentId: e.target.value })}>
              <option value="">(없음)</option>
              {departments.data?.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </label>
          <button type="submit">등록</button>
        </form>
      </Section>

      <Section title="장비 목록">
        <ErrorBox message={error ?? devices.error} />
        {devices.data?.length === 0 && <p className="empty">등록된 장비가 없습니다.</p>}
        {devices.data && devices.data.length > 0 && (
          <table>
            <thead>
              <tr><th>이름</th><th>종류</th><th>부서</th><th>사용자</th><th>MAC</th><th>IP</th><th /></tr>
            </thead>
            <tbody>
              {devices.data.map((d) => (
                <tr key={d.id}>
                  <td>{d.name}</td>
                  <td>{TYPE_LABEL[d.type]}</td>
                  <td>{d.department?.name ?? ""}</td>
                  <td>{d.owner ?? ""}</td>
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
                    {assignFor === d.id ? (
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
  return (
    <form
      className="assign"
      onSubmit={(e) => {
        e.preventDefault();
        props.onSubmit(subnetId, ip);
      }}
    >
      <select aria-label="서브넷" value={subnetId} onChange={(e) => setSubnetId(Number(e.target.value))}>
        {props.subnets.map((s) => <option key={s.id} value={s.id}>{s.name} {s.cidr}</option>)}
      </select>
      <input aria-label="IP 주소" placeholder="비우면 자동 할당" value={ip} onChange={(e) => setIp(e.target.value)} />
      <button type="submit">할당</button>
      <button type="button" className="link" onClick={props.onCancel}>취소</button>
    </form>
  );
}
