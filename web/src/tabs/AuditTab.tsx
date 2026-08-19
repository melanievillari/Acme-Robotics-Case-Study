import { useEffect, useMemo, useState } from "react";
import { api, type AuditEvent } from "../api.js";

const ACTIONS = ["propose", "authorize", "reject", "full_override", "config_update"];
const OUTCOMES = ["allowed", "denied"];

export function AuditTab({ version }: { version: number }) {
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [action, setAction] = useState("");
  const [outcome, setOutcome] = useState("");

  useEffect(() => {
    api.listAudit().then(setEvents);
  }, [version]);

  const filtered = useMemo(
    () =>
      events
        .filter((e) => (action ? e.action === action : true))
        .filter((e) => (outcome ? e.outcome === outcome : true)),
    [events, action, outcome],
  );

  const exportUrl = (format: string) => {
    const params = new URLSearchParams({ format });
    if (action) params.set("action", action);
    if (outcome) params.set("outcome", outcome);
    return `/api/audit/export?${params.toString()}`;
  };

  return (
    <section className="panel">
      <h2>Audit trail ({filtered.length})</h2>
      <div className="row" style={{ marginBottom: 12, alignItems: "flex-end" }}>
        <div className="field">
          <label>Action</label>
          <select value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All</option>
            {ACTIONS.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Outcome</label>
          <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">All</option>
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Export</label>
          <div className="row">
            <a className="ghost" href={exportUrl("csv")}>
              CSV
            </a>
            <a className="ghost" href={exportUrl("json")}>
              JSON
            </a>
          </div>
        </div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Time</th>
            <th>Actor</th>
            <th>Action</th>
            <th>Outcome</th>
            <th>Override</th>
            <th>Reason / detail</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map((e) => (
            <tr key={e.id}>
              <td>{new Date(e.timestamp).toLocaleTimeString()}</td>
              <td>
                {e.actorName}
                <div className="pill-role">{e.actorRole}</div>
              </td>
              <td>{e.action}</td>
              <td>
                <span className={`badge ${e.outcome}`}>{e.outcome}</span>
              </td>
              <td>{e.overrideId ?? "—"}</td>
              <td>
                {e.reasonCode ? <strong>{e.reasonCode} · </strong> : null}
                {e.reason ?? e.detail ?? ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {filtered.length === 0 && <p className="hint">No matching audit events.</p>}
    </section>
  );
}
