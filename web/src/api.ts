// Types mirrored from the server domain. Kept in the client so the UI is fully
// typed; in a larger project these would live in a shared package.
export type Role = "operator" | "supervisor" | "safety_officer" | "admin";
export type OverrideAction = "propose" | "authorize" | "reject" | "full_override";
export type OverrideStatus =
  | "proposed"
  | "authorized"
  | "rejected"
  | "emergency_override";

export interface User {
  id: string;
  name: string;
  role: Role;
  orgId: string;
  siteId: string;
}

export interface AuthorityMatrix {
  id: string;
  scope: { orgId: string; siteId?: string };
  permissions: Record<OverrideAction, Role[]>;
  requiredAuthorizations: number;
  allowEmergencyOverride: boolean;
  allowSelfAuthorization: boolean;
  updatedAt: string;
  updatedBy: string;
}

export interface RoutePlan {
  description: string;
  waypoints: string[];
}

export interface Authorization {
  userId: string;
  userName: string;
  role: Role;
  at: string;
}

export interface RouteOverride {
  id: string;
  scope: { orgId: string; siteId?: string };
  routeId: string;
  from: RoutePlan;
  to: RoutePlan;
  reason?: string;
  reasonCode?: string;
  status: OverrideStatus;
  proposedBy: string;
  proposedByName: string;
  authorizations: Authorization[];
  requiredAuthorizations: number;
  rejectedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditEvent {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  action: OverrideAction | "config_update";
  outcome: "allowed" | "denied";
  scope: { orgId: string; siteId?: string };
  overrideId?: string;
  reason?: string;
  reasonCode?: string;
  detail?: string;
}

/** The currently-selected user id is sent as `x-user-id` on every request. */
let activeUserId: string | null = null;
export function setActiveUser(id: string): void {
  activeUserId = id;
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(init.headers as Record<string, string>),
  };
  if (activeUserId) headers["x-user-id"] = activeUserId;
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.error) message = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  listUsers: () => req<User[]>("/api/users"),
  getMatrix: (orgId = "acme", siteId?: string) =>
    req<AuthorityMatrix>(
      `/api/matrix?orgId=${orgId}${siteId ? `&siteId=${siteId}` : ""}`,
    ),
  updateMatrix: (
    scope: { orgId: string; siteId?: string },
    update: Partial<
      Pick<
        AuthorityMatrix,
        | "permissions"
        | "requiredAuthorizations"
        | "allowEmergencyOverride"
        | "allowSelfAuthorization"
      >
    >,
  ) =>
    req<AuthorityMatrix>("/api/matrix", {
      method: "PUT",
      body: JSON.stringify({ scope, update }),
    }),
  listOverrides: () => req<RouteOverride[]>("/api/overrides"),
  propose: (input: {
    routeId: string;
    from: RoutePlan;
    to: RoutePlan;
    reason?: string;
    reasonCode?: string;
  }) =>
    req<RouteOverride>("/api/overrides", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  emergency: (input: {
    routeId: string;
    from: RoutePlan;
    to: RoutePlan;
    reason: string;
    reasonCode?: string;
  }) =>
    req<RouteOverride>("/api/overrides/emergency", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  authorize: (id: string) =>
    req<RouteOverride>(`/api/overrides/${id}/authorize`, { method: "POST" }),
  reject: (id: string, reason?: string) =>
    req<RouteOverride>(`/api/overrides/${id}/reject`, {
      method: "POST",
      body: JSON.stringify({ reason }),
    }),
  listAudit: () => req<AuditEvent[]>("/api/audit"),
};
