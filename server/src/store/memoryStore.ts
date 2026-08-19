import type {
  AuditEvent,
  AuthorityMatrix,
  RouteOverride,
  User,
} from "../domain/types.js";
import { makeDefaultMatrix } from "../domain/authorityMatrix.js";

/**
 * A dead-simple in-memory store. For the prototype this keeps the focus on the
 * authority/audit behaviour rather than persistence. Swapping this for a real
 * database (SQLite/Postgres) is the natural next step and everything above it
 * only depends on these arrays through the service layer.
 */
export interface Store {
  users: User[];
  matrices: AuthorityMatrix[];
  overrides: RouteOverride[];
  audit: AuditEvent[];
}

export function createSeededStore(now: string): Store {
  const users: User[] = [
    { id: "u-olivia", name: "Olivia (Operator)", role: "operator", orgId: "acme", siteId: "sf-01" },
    { id: "u-sam", name: "Sam (Operator)", role: "operator", orgId: "acme", siteId: "sf-01" },
    { id: "u-sofia", name: "Sofia (Supervisor)", role: "supervisor", orgId: "acme", siteId: "sf-01" },
    { id: "u-sean", name: "Sean (Supervisor)", role: "supervisor", orgId: "acme", siteId: "sf-01" },
    { id: "u-otto", name: "Otto (Safety Officer)", role: "safety_officer", orgId: "acme", siteId: "sf-01" },
    { id: "u-ada", name: "Ada (Admin)", role: "admin", orgId: "acme", siteId: "sf-01" },
  ];

  // One org-level default matrix. Sites inherit it until an admin creates a
  // site-specific override.
  const matrices: AuthorityMatrix[] = [
    makeDefaultMatrix("mat-acme", { orgId: "acme" }, now),
  ];

  return {
    users,
    matrices,
    overrides: [],
    audit: [],
  };
}
