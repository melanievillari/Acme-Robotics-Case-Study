/**
 * Domain types for the route-override authority matrix + audit trail prototype.
 *
 * The whole prototype is organised around three ideas from the PRD:
 *   1. A configurable *authority matrix* that says which role may take which
 *      action on a route override, and how many authorizations are required.
 *   2. A route-override *workflow* (propose -> authorize/reject, or emergency
 *      full override) whose transitions are gated by the matrix.
 *   3. An immutable *audit trail* that records every attempt (allowed or denied)
 *      with actor, timestamp, and before/after state.
 */

/** Roles a person can hold. Ordered loosely from least to most authority. */
export type Role = "operator" | "supervisor" | "safety_officer" | "admin";

export const ALL_ROLES: Role[] = [
  "operator",
  "supervisor",
  "safety_officer",
  "admin",
];

/** Actions that can be performed against a route override. */
export type OverrideAction =
  | "propose"
  | "authorize"
  | "reject"
  | "full_override";

export const ALL_OVERRIDE_ACTIONS: OverrideAction[] = [
  "propose",
  "authorize",
  "reject",
  "full_override",
];

/**
 * A scope identifies *where* an authority matrix applies. An override always
 * has a concrete org + site; a matrix may be defined at the org level (site
 * omitted) to act as a default, or at a specific site to override the default.
 */
export interface Scope {
  orgId: string;
  siteId?: string;
}

/** Human describing a route change. Kept intentionally simple for the prototype. */
export interface RoutePlan {
  description: string;
  waypoints: string[];
}

export interface User {
  id: string;
  name: string;
  role: Role;
  orgId: string;
  siteId: string;
}

/**
 * The configurable authority matrix. This is the object an admin edits in the
 * UI. It is deliberately data-only so it can be stored, versioned and audited.
 */
export interface AuthorityMatrix {
  id: string;
  scope: Scope;
  /** Which roles may perform each action. */
  permissions: Record<OverrideAction, Role[]>;
  /** How many distinct authorizations a proposal needs before it is applied. */
  requiredAuthorizations: number;
  /** Whether safety officers may perform an immediate emergency full override. */
  allowEmergencyOverride: boolean;
  /** Whether the person who proposed an override may also authorize it. */
  allowSelfAuthorization: boolean;
  updatedAt: string;
  updatedBy: string;
}

export type OverrideStatus =
  | "proposed"
  | "authorized"
  | "rejected"
  | "emergency_override";

/** A single authorization recorded against a proposed override. */
export interface Authorization {
  userId: string;
  userName: string;
  role: Role;
  at: string;
}

export interface RouteOverride {
  id: string;
  scope: Scope;
  routeId: string;
  from: RoutePlan;
  to: RoutePlan;
  reason?: string;
  reasonCode?: string;
  status: OverrideStatus;
  proposedBy: string;
  proposedByName: string;
  authorizations: Authorization[];
  /** Snapshot of the matrix requirement at proposal time (audit-friendly). */
  requiredAuthorizations: number;
  rejectedBy?: string;
  createdAt: string;
  updatedAt: string;
}

export type AuditAction = OverrideAction | "config_update";
export type AuditOutcome = "allowed" | "denied";

/**
 * An immutable audit event. One is written for *every* attempt against the
 * system, including denied ones, which is what lets us claim "100% of override
 * actions are tracked" from the PRD's success signals.
 */
export interface AuditEvent {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: Role;
  action: AuditAction;
  outcome: AuditOutcome;
  scope: Scope;
  overrideId?: string;
  reason?: string;
  reasonCode?: string;
  before?: unknown;
  after?: unknown;
  detail?: string;
}
