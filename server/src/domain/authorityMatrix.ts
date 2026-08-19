import type {
  AuthorityMatrix,
  OverrideAction,
  Role,
  Scope,
} from "./types.js";

/**
 * The default authority matrix encodes the 3-level model from the PRD:
 *   - operators *suggest* (propose)
 *   - supervisors *authorize* (and may reject)
 *   - safety officers have *full override* (and may also authorize/reject)
 * Admins are not in the override flow; they configure the matrix itself.
 */
export function defaultPermissions(): Record<OverrideAction, Role[]> {
  return {
    propose: ["operator", "supervisor", "safety_officer"],
    authorize: ["supervisor", "safety_officer"],
    reject: ["supervisor", "safety_officer"],
    full_override: ["safety_officer"],
  };
}

export function makeDefaultMatrix(
  id: string,
  scope: Scope,
  updatedAt: string,
  updatedBy = "system",
): AuthorityMatrix {
  return {
    id,
    scope,
    permissions: defaultPermissions(),
    requiredAuthorizations: 1,
    allowEmergencyOverride: true,
    allowSelfAuthorization: false,
    updatedAt,
    updatedBy,
  };
}

/** Does a role have permission to perform an action under this matrix? */
export function can(
  matrix: AuthorityMatrix,
  role: Role,
  action: OverrideAction,
): boolean {
  return matrix.permissions[action]?.includes(role) ?? false;
}

/**
 * Pick the matrix that applies to a given scope. A site-specific matrix wins
 * over the org-level default; if neither exists the caller decides what to do.
 */
export function resolveMatrix(
  matrices: AuthorityMatrix[],
  scope: Scope,
): AuthorityMatrix | undefined {
  const siteMatch = matrices.find(
    (m) => m.scope.orgId === scope.orgId && m.scope.siteId === scope.siteId,
  );
  if (siteMatch) return siteMatch;
  return matrices.find(
    (m) => m.scope.orgId === scope.orgId && m.scope.siteId === undefined,
  );
}
