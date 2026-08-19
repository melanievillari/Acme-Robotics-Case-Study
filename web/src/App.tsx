import { useCallback, useEffect, useState } from "react";
import {
  api,
  setActiveUser,
  type AuthorityMatrix,
  type User,
} from "./api.js";
import { OverridesTab } from "./tabs/OverridesTab.js";
import { MatrixTab } from "./tabs/MatrixTab.js";
import { AuditTab } from "./tabs/AuditTab.js";

export type Notify = (msg: string, kind?: "ok" | "error") => void;

type Tab = "overrides" | "matrix" | "audit";

export function App() {
  const [users, setUsers] = useState<User[]>([]);
  const [activeId, setActiveId] = useState<string>("");
  const [matrix, setMatrix] = useState<AuthorityMatrix | null>(null);
  const [tab, setTab] = useState<Tab>("overrides");
  const [toast, setToast] = useState<{ msg: string; kind: "ok" | "error" } | null>(
    null,
  );
  // Bumping this integer is how tabs ask the shell (and each other) to refetch.
  const [version, setVersion] = useState(0);

  const notify: Notify = useCallback((msg, kind = "ok") => {
    setToast({ msg, kind });
    setTimeout(() => setToast(null), 3200);
  }, []);

  const bump = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    api.listUsers().then((u) => {
      setUsers(u);
      if (u.length > 0) {
        const first = u[0]!;
        setActiveId(first.id);
        setActiveUser(first.id);
      }
    });
  }, []);

  useEffect(() => {
    if (!activeId) return;
    setActiveUser(activeId);
    api.getMatrix("acme").then(setMatrix);
  }, [activeId, version]);

  const me = users.find((u) => u.id === activeId) ?? null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <h1>RoboFlex · Route Override Authority</h1>
          <p>Configurable authority matrix + audit trail — prototype</p>
        </div>
        <div className="userbox">
          <label htmlFor="user">Acting as</label>
          <select
            id="user"
            value={activeId}
            onChange={(e) => setActiveId(e.target.value)}
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </div>
      </header>

      <nav className="tabs">
        <button
          className={tab === "overrides" ? "active" : ""}
          onClick={() => setTab("overrides")}
        >
          Route overrides
        </button>
        <button
          className={tab === "matrix" ? "active" : ""}
          onClick={() => setTab("matrix")}
        >
          Authority matrix
        </button>
        <button
          className={tab === "audit" ? "active" : ""}
          onClick={() => setTab("audit")}
        >
          Audit trail
        </button>
      </nav>

      {me && matrix && tab === "overrides" && (
        <OverridesTab me={me} matrix={matrix} notify={notify} version={version} onChange={bump} />
      )}
      {me && matrix && tab === "matrix" && (
        <MatrixTab me={me} matrix={matrix} notify={notify} onChange={bump} />
      )}
      {me && tab === "audit" && <AuditTab version={version} />}

      {toast && <div className={`toast ${toast.kind}`}>{toast.msg}</div>}
    </div>
  );
}
