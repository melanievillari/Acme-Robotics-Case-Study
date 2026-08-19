import { useCallback, useEffect, useState } from "react";
import {
  api,
  type AuthorityMatrix,
  type RouteOverride,
  type User,
} from "../api.js";
import type { Notify } from "../App.js";

interface Props {
  me: User;
  matrix: AuthorityMatrix;
  notify: Notify;
  version: number;
  onChange: () => void;
}

const emptyForm = {
  routeId: "",
  fromDescription: "",
  toDescription: "",
  reason: "",
  reasonCode: "",
};

export function OverridesTab({ me, matrix, notify, version, onChange }: Props) {
  const [overrides, setOverrides] = useState<RouteOverride[]>([]);
  const [form, setForm] = useState(emptyForm);
  const [emergency, setEmergency] = useState(false);

  const canPropose = matrix.permissions.propose.includes(me.role);
  const canAuthorize = matrix.permissions.authorize.includes(me.role);
  const canReject = matrix.permissions.reject.includes(me.role);
  const canEmergency =
    matrix.permissions.full_override.includes(me.role) &&
    matrix.allowEmergencyOverride;

  const load = useCallback(() => {
    api.listOverrides().then(setOverrides);
  }, []);

  useEffect(() => {
    load();
  }, [load, version]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      routeId: form.routeId,
      from: { description: form.fromDescription, waypoints: [] },
      to: { description: form.toDescription, waypoints: [] },
      reason: form.reason || undefined,
      reasonCode: form.reasonCode || undefined,
    };
    try {
      if (emergency) {
        if (!form.reason.trim()) {
          notify("Emergency overrides require a justification.", "error");
          return;
        }
        await api.emergency({ ...payload, reason: form.reason });
        notify("Emergency override applied.", "ok");
      } else {
        await api.propose(payload);
        notify("Override proposed.", "ok");
      }
      setForm(emptyForm);
      onChange();
    } catch (err) {
      notify((err as Error).message, "error");
    }
  }

  async function authorize(id: string) {
    try {
      await api.authorize(id);
      notify("Authorization recorded.", "ok");
      onChange();
    } catch (err) {
      notify((err as Error).message, "error");
    }
  }

  async function reject(id: string) {
    const reason = window.prompt("Reason for rejection (optional):") ?? undefined;
    try {
      await api.reject(id, reason);
      notify("Override rejected.", "ok");
      onChange();
    } catch (err) {
      notify((err as Error).message, "error");
    }
  }

  return (
    <>
      <section className="panel">
        <h2>{emergency ? "🚨 Emergency full override" : "Propose a route override"}</h2>
        <p className="hint">
          Acting as <strong>{me.name}</strong> ({me.role}).{" "}
          {canEmergency && (
            <label style={{ marginLeft: 8 }}>
              <input
                type="checkbox"
                checked={emergency}
                onChange={(e) => setEmergency(e.target.checked)}
              />{" "}
              emergency mode
            </label>
          )}
        </p>
        {!canPropose && !emergency ? (
          <p className="hint">
            Your role cannot propose overrides. Switch to an operator, supervisor
            or safety officer.
          </p>
        ) : (
          <form onSubmit={submit}>
            <div className="row">
              <div className="field grow">
                <label>Route ID</label>
                <input
                  value={form.routeId}
                  onChange={(e) => setForm({ ...form, routeId: e.target.value })}
                  placeholder="route-42"
                  required
                />
              </div>
              <div className="field grow">
                <label>Reason code</label>
                <input
                  value={form.reasonCode}
                  onChange={(e) => setForm({ ...form, reasonCode: e.target.value })}
                  placeholder="OBSTRUCTION"
                />
              </div>
            </div>
            <div className="row">
              <div className="field grow">
                <label>Current route</label>
                <input
                  value={form.fromDescription}
                  onChange={(e) =>
                    setForm({ ...form, fromDescription: e.target.value })
                  }
                  placeholder="Dock A → Line 3"
                  required
                />
              </div>
              <div className="field grow">
                <label>Proposed route</label>
                <input
                  value={form.toDescription}
                  onChange={(e) =>
                    setForm({ ...form, toDescription: e.target.value })
                  }
                  placeholder="Dock A → Line 3 (via bypass)"
                  required
                />
              </div>
            </div>
            <div className="field">
              <label>
                Justification{" "}
                {emergency && <span style={{ color: "var(--red)" }}>(required)</span>}
              </label>
              <textarea
                rows={2}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="Why is this override needed?"
              />
            </div>
            <button className={`primary ${emergency ? "danger" : ""}`} type="submit">
              {emergency ? "Apply emergency override" : "Propose override"}
            </button>
          </form>
        )}
      </section>

      <section className="panel">
        <h2>Overrides ({overrides.length})</h2>
        {overrides.length === 0 && <p className="hint">No overrides yet.</p>}
        {overrides.map((o) => (
          <div key={o.id} className="card">
            <div className="head">
              <div>
                <strong>{o.routeId}</strong>{" "}
                <span className="pill-role">#{o.id}</span>
              </div>
              <span className={`badge ${o.status}`}>{o.status.replace("_", " ")}</span>
            </div>
            <div className="meta">
              {o.from.description} → {o.to.description}
            </div>
            <div className="meta">
              Proposed by {o.proposedByName}
              {o.reasonCode ? ` · ${o.reasonCode}` : ""}
              {o.reason ? ` · “${o.reason}”` : ""}
            </div>
            <div className="meta">
              Authorizations: {o.authorizations.length}/{o.requiredAuthorizations}
              {o.authorizations.length > 0 &&
                ` (${o.authorizations.map((a) => a.userName).join(", ")})`}
            </div>
            {o.status === "proposed" && (
              <div className="row">
                <button
                  className="primary"
                  disabled={!canAuthorize}
                  onClick={() => authorize(o.id)}
                >
                  Authorize
                </button>
                <button
                  className="ghost"
                  disabled={!canReject}
                  onClick={() => reject(o.id)}
                >
                  Reject
                </button>
                {!canAuthorize && (
                  <span className="hint" style={{ alignSelf: "center" }}>
                    Your role cannot authorize.
                  </span>
                )}
              </div>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
