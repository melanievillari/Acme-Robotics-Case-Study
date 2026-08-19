import { useState } from "react";
import {
  api,
  type AuthorityMatrix,
  type OverrideAction,
  type Role,
  type User,
} from "../api.js";
import type { Notify } from "../App.js";

interface Props {
  me: User;
  matrix: AuthorityMatrix;
  notify: Notify;
  onChange: () => void;
}

const ROLES: Role[] = ["operator", "supervisor", "safety_officer", "admin"];
const ACTIONS: OverrideAction[] = ["propose", "authorize", "reject", "full_override"];
const ACTION_LABELS: Record<OverrideAction, string> = {
  propose: "Propose (suggest)",
  authorize: "Authorize",
  reject: "Reject",
  full_override: "Full override (emergency)",
};

export function MatrixTab({ me, matrix, notify, onChange }: Props) {
  const isAdmin = me.role === "admin";
  const [draft, setDraft] = useState<AuthorityMatrix>(matrix);

  function toggle(action: OverrideAction, role: Role) {
    const has = draft.permissions[action].includes(role);
    const next = has
      ? draft.permissions[action].filter((r) => r !== role)
      : [...draft.permissions[action], role];
    setDraft({
      ...draft,
      permissions: { ...draft.permissions, [action]: next },
    });
  }

  async function save() {
    try {
      await api.updateMatrix(
        { orgId: draft.scope.orgId, siteId: draft.scope.siteId },
        {
          permissions: draft.permissions,
          requiredAuthorizations: draft.requiredAuthorizations,
          allowEmergencyOverride: draft.allowEmergencyOverride,
          allowSelfAuthorization: draft.allowSelfAuthorization,
        },
      );
      notify("Authority matrix saved.", "ok");
      onChange();
    } catch (err) {
      notify((err as Error).message, "error");
    }
  }

  return (
    <section className="panel">
      <h2>Authority matrix — org “{draft.scope.orgId}”</h2>
      <p className="hint">
        {isAdmin
          ? "Edit who can do what, then save. Every change is written to the audit trail with a full before/after snapshot."
          : "Read-only: only admins can edit the matrix. Switch to Ada (Admin) to make changes."}
      </p>

      <table className="matrix-grid">
        <thead>
          <tr>
            <th>Action</th>
            {ROLES.map((r) => (
              <th key={r}>{r.replace("_", " ")}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ACTIONS.map((action) => (
            <tr key={action}>
              <td>{ACTION_LABELS[action]}</td>
              {ROLES.map((role) => (
                <td key={role}>
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    checked={draft.permissions[action].includes(role)}
                    onChange={() => toggle(action, role)}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="row" style={{ marginTop: 16 }}>
        <div className="field">
          <label>Required authorizations</label>
          <input
            type="number"
            min={1}
            disabled={!isAdmin}
            value={draft.requiredAuthorizations}
            onChange={(e) =>
              setDraft({
                ...draft,
                requiredAuthorizations: Math.max(1, Number(e.target.value)),
              })
            }
            style={{ width: 80 }}
          />
        </div>
        <div className="field">
          <label>Emergency override enabled</label>
          <input
            type="checkbox"
            disabled={!isAdmin}
            checked={draft.allowEmergencyOverride}
            onChange={(e) =>
              setDraft({ ...draft, allowEmergencyOverride: e.target.checked })
            }
          />
        </div>
        <div className="field">
          <label>Allow self-authorization</label>
          <input
            type="checkbox"
            disabled={!isAdmin}
            checked={draft.allowSelfAuthorization}
            onChange={(e) =>
              setDraft({ ...draft, allowSelfAuthorization: e.target.checked })
            }
          />
        </div>
      </div>

      {isAdmin && (
        <button className="primary" onClick={save}>
          Save matrix
        </button>
      )}
      <p className="hint" style={{ marginTop: 10 }}>
        Last updated {new Date(draft.updatedAt).toLocaleString()} by {draft.updatedBy}.
      </p>
    </section>
  );
}
