import type {
  AuthorityMatrix,
  OverrideAction,
  Role,
  Scope,
  User,
} from "../domain/types.js";
import { ALL_OVERRIDE_ACTIONS, ALL_ROLES } from "../domain/types.js";
import { makeDefaultMatrix, resolveMatrix } from "../domain/authorityMatrix.js";
import { badRequest, forbidden } from "../domain/errors.js";
import type { Clock } from "../domain/ids.js";
import { makeId } from "../domain/ids.js";
import type { Store } from "../store/memoryStore.js";
import type { AuditService } from "./auditService.js";

/** The editable slice of a matrix that an admin can change. */
export interface MatrixUpdate {
  permissions?: Partial<Record<OverrideAction, Role[]>>;
  requiredAuthorizations?: number;
  allowEmergencyOverride?: boolean;
  allowSelfAuthorization?: boolean;
}

export class ConfigService {
  constructor(
    private readonly store: Store,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  /** Resolve the matrix for a scope, falling back to a fresh default. */
  getMatrix(scope: Scope): AuthorityMatrix {
    const resolved = resolveMatrix(this.store.matrices, scope);
    if (resolved) return resolved;
    // No configured matrix yet: return an unsaved default so callers always
    // have something sensible to work with.
    return makeDefaultMatrix(makeId("mat"), { orgId: scope.orgId }, this.clock.now());
  }

  listMatrices(): AuthorityMatrix[] {
    return this.store.matrices.slice();
  }

  /**
   * Update (or create) the matrix for a scope. Only admins may do this, and the
   * change is written to the audit trail with a full before/after snapshot.
   */
  updateMatrix(actor: User, scope: Scope, update: MatrixUpdate): AuthorityMatrix {
    if (actor.role !== "admin") {
      this.audit.record({
        actor,
        action: "config_update",
        outcome: "denied",
        scope,
        detail: `Role '${actor.role}' may not configure the authority matrix.`,
      });
      throw forbidden("Only admins can configure the authority matrix.");
    }

    validateUpdate(update);

    const existingIndex = this.store.matrices.findIndex(
      (m) => m.scope.orgId === scope.orgId && m.scope.siteId === scope.siteId,
    );
    const existing =
      existingIndex >= 0
        ? this.store.matrices[existingIndex]!
        : makeDefaultMatrix(makeId("mat"), scope, this.clock.now());

    const before = clone(existing);
    const next: AuthorityMatrix = {
      ...existing,
      scope,
      permissions: update.permissions
        ? { ...existing.permissions, ...update.permissions }
        : existing.permissions,
      requiredAuthorizations:
        update.requiredAuthorizations ?? existing.requiredAuthorizations,
      allowEmergencyOverride:
        update.allowEmergencyOverride ?? existing.allowEmergencyOverride,
      allowSelfAuthorization:
        update.allowSelfAuthorization ?? existing.allowSelfAuthorization,
      updatedAt: this.clock.now(),
      updatedBy: actor.id,
    };

    if (existingIndex >= 0) {
      this.store.matrices[existingIndex] = next;
    } else {
      this.store.matrices.push(next);
    }

    this.audit.record({
      actor,
      action: "config_update",
      outcome: "allowed",
      scope,
      before,
      after: clone(next),
      detail: "Authority matrix updated.",
    });

    return next;
  }
}

function validateUpdate(update: MatrixUpdate): void {
  if (
    update.requiredAuthorizations !== undefined &&
    (!Number.isInteger(update.requiredAuthorizations) ||
      update.requiredAuthorizations < 1)
  ) {
    throw badRequest("requiredAuthorizations must be an integer >= 1.");
  }
  if (update.permissions) {
    for (const [action, roles] of Object.entries(update.permissions)) {
      if (!ALL_OVERRIDE_ACTIONS.includes(action as OverrideAction)) {
        throw badRequest(`Unknown action '${action}'.`);
      }
      for (const role of roles ?? []) {
        if (!ALL_ROLES.includes(role)) {
          throw badRequest(`Unknown role '${role}'.`);
        }
      }
    }
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
