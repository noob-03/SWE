// 여러 화면에서 같이 쓰는 작은 부품들
import type { ReactNode } from "react";
import { VERDICT_LABEL, type Verdict } from "./api";

export function VerdictBadge({ verdict }: { verdict: Verdict | null }) {
  if (!verdict) return <span className="badge muted">스캔 전</span>;
  return <span className={`badge ${verdict}`}>{VERDICT_LABEL[verdict]}</span>;
}

export function ErrorBox({ message }: { message: string | null }) {
  return message ? <p className="error" role="alert">{message}</p> : null;
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="card">
      <div className="card-head">
        <h2>{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

// 목록을 처음 불러오는 동안 보여 주는 한 줄
export function Loading({ when }: { when: boolean }) {
  return when ? <p className="empty" role="status">불러오는 중…</p> : null;
}
