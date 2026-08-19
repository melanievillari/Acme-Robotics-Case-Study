import type {
  Authorization,
  RouteOverride,
  RoutePlan,
  Scope,
  User,
} from "../domain/types.js";
import { can } from "../domain/authorityMatrix.js";
import { badRequest, conflict, forbidden, notFound } from "../domain/errors.js";
import type { Clock } from "../domain/ids.js";
import { makeId } from "../domain/ids.js";
import type { Store } from "../store/memoryStore.js";
import type { AuditService } from "./auditService.js";
import type { ConfigService } from "./configService.js";

export interface ProposeInput {
  routeId: string;
  from: RoutePlan;
  to: RoutePlan;
  reason?: string;
  reasonCode?: string;
}

export interface EmergencyInput extends ProposeInput {
  reason: string; // mandatory for emergency overrides
}

/**
 * Orchestrates the route-override lifecycle. Every method:
 *   1. resolves the authority matrix for the override's scope,
 *   2. checks the actor's permission against it,
 *   3. writes an audit event (allowed or denied),
 *   4. only then mutates state.
 * This ordering is what guarantees the audit trail is complete.
 */
export class OverrideService {
  constructor(
    private readonly store: Store,
    private readonly config: ConfigService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  list(scope?: Partial<Scope>): RouteOverride[] {
    return this.store.overrides
      .filter((o) => (scope?.orgId ? o.scope.orgId === scope.orgId : true))
      .filter((o) => (scope?.siteId ? o.scope.siteId === scope.siteId : true))
      .slice()
      .reverse();
  }

  get(id: string): RouteOverride {
    const found = this.store.overrides.find((o) => o.id === id);
    if (!found) throw notFound(`Override '${id}' not found.`);
    return found;
  }

  propose(actor: User, input: ProposeInput): RouteOverride {
    const scope: Scope = { orgId: actor.orgId, siteId: actor.siteId };
    const matrix = this.config.getMatrix(scope);

    if (!can(matrix, actor.role, "propose")) {
      this.audit.record({
        actor,
        action: "propose",
        outcome: "denied",
        scope,
        detail: `Role '${actor.role}' may not propose route overrides.`,
      });
      throw forbidden(`Role '${actor.role}' may not propose route overrides.`);
    }

    requireRoutePlans(input);
    const now = this.clock.now();
    const override: RouteOverride = {
      id: makeId("ovr"),
      scope,
      routeId: input.routeId,
      from: input.from,
      to: input.to,
      reason: input.reason,
      reasonCode: input.reasonCode,
      status: "proposed",
      proposedBy: actor.id,
      proposedByName: actor.name,
      authorizations: [],
      requiredAuthorizations: matrix.requiredAuthorizations,
      createdAt: now,
      updatedAt: now,
    };
    this.store.overrides.push(override);

    this.audit.record({
      actor,
      action: "propose",
      outcome: "allowed",
      scope,
      overrideId: override.id,
      reason: input.reason,
      reasonCode: input.reasonCode,
      after: snapshot(override),
      detail: `Proposed override for route '${input.routeId}'.`,
    });

    return override;
  }

  authorize(actor: User, overrideId: string): RouteOverride {
    const override = this.get(overrideId);
    const matrix = this.config.getMatrix(override.scope);

    const deny = (detail: string): never => {
      this.audit.record({
        actor,
        action: "authorize",
        outcome: "denied",
        scope: override.scope,
        overrideId,
        detail,
      });
      throw override.status !== "proposed"
        ? conflict(detail)
        : forbidden(detail);
    };

    if (!can(matrix, actor.role, "authorize")) {
      deny(`Role '${actor.role}' may not authorize route overrides.`);
    }
    if (override.status !== "proposed") {
      deny(`Override '${overrideId}' is '${override.status}', not 'proposed'.`);
    }
    if (!matrix.allowSelfAuthorization && override.proposedBy === actor.id) {
      deny("Self-authorization is disabled: the proposer cannot authorize.");
    }
    if (override.authorizations.some((a) => a.userId === actor.id)) {
      deny("You have already authorized this override.");
    }

    const before = snapshot(override);
    const authorization: Authorization = {
      userId: actor.id,
      userName: actor.name,
      role: actor.role,
      at: this.clock.now(),
    };
    override.authorizations.push(authorization);
    if (override.authorizations.length >= override.requiredAuthorizations) {
      override.status = "authorized";
    }
    override.updatedAt = this.clock.now();

    this.audit.record({
      actor,
      action: "authorize",
      outcome: "allowed",
      scope: override.scope,
      overrideId,
      before,
      after: snapshot(override),
      detail:
        override.status === "authorized"
          ? "Override fully authorized and applied."
          : `Authorization recorded (${override.authorizations.length}/${override.requiredAuthorizations}).`,
    });

    return override;
  }

  reject(actor: User, overrideId: string, reason?: string): RouteOverride {
    const override = this.get(overrideId);
    const matrix = this.config.getMatrix(override.scope);

    const deny = (detail: string, status: number): never => {
      this.audit.record({
        actor,
        action: "reject",
        outcome: "denied",
        scope: override.scope,
        overrideId,
        detail,
      });
      throw status === 409 ? conflict(detail) : forbidden(detail);
    };

    if (!can(matrix, actor.role, "reject")) {
      deny(`Role '${actor.role}' may not reject route overrides.`, 403);
    }
    if (override.status !== "proposed") {
      deny(`Override '${overrideId}' is '${override.status}', not 'proposed'.`, 409);
    }

    const before = snapshot(override);
    override.status = "rejected";
    override.rejectedBy = actor.id;
    override.reason = reason ?? override.reason;
    override.updatedAt = this.clock.now();

    this.audit.record({
      actor,
      action: "reject",
      outcome: "allowed",
      scope: override.scope,
      overrideId,
      reason,
      before,
      after: snapshot(override),
      detail: "Override rejected.",
    });

    return override;
  }

  /**
   * Emergency full override (safety officers). Per the approved defaults this is
   * an *immediate bypass* — it applies at once — but a justification is
   * mandatory and is captured in the audit trail.
   */
  emergencyOverride(actor: User, input: EmergencyInput): RouteOverride {
    const scope: Scope = { orgId: actor.orgId, siteId: actor.siteId };
    const matrix = this.config.getMatrix(scope);

    const deny = (detail: string): never => {
      this.audit.record({
        actor,
        action: "full_override",
        outcome: "denied",
        scope,
        detail,
        reason: input.reason,
        reasonCode: input.reasonCode,
      });
      throw forbidden(detail);
    };

    if (!can(matrix, actor.role, "full_override")) {
      deny(`Role '${actor.role}' may not perform an emergency full override.`);
    }
    if (!matrix.allowEmergencyOverride) {
      deny("Emergency full override is disabled for this scope.");
    }
    if (!input.reason || input.reason.trim() === "") {
      // Validation failures are also audited — a blocked emergency attempt is
      // exactly the kind of thing a safety auditor wants to see.
      this.audit.record({
        actor,
        action: "full_override",
        outcome: "denied",
        scope,
        detail: "Emergency override rejected: justification is mandatory.",
      });
      throw badRequest("A justification (reason) is mandatory for emergency overrides.");
    }
    requireRoutePlans(input);

    const now = this.clock.now();
    const override: RouteOverride = {
      id: makeId("ovr"),
      scope,
      routeId: input.routeId,
      from: input.from,
      to: input.to,
      reason: input.reason,
      reasonCode: input.reasonCode,
      status: "emergency_override",
      proposedBy: actor.id,
      proposedByName: actor.name,
      authorizations: [
        {
          userId: actor.id,
          userName: actor.name,
          role: actor.role,
          at: now,
        },
      ],
      requiredAuthorizations: 0,
      createdAt: now,
      updatedAt: now,
    };
    this.store.overrides.push(override);

    this.audit.record({
      actor,
      action: "full_override",
      outcome: "allowed",
      scope,
      overrideId: override.id,
      reason: input.reason,
      reasonCode: input.reasonCode,
      after: snapshot(override),
      detail: `Emergency full override applied to route '${input.routeId}'.`,
    });

    return override;
  }
}

function requireRoutePlans(input: ProposeInput): void {
  if (!input.routeId || input.routeId.trim() === "") {
    throw badRequest("routeId is required.");
  }
  if (!input.from?.description || !input.to?.description) {
    throw badRequest("Both 'from' and 'to' route plans require a description.");
  }
}

/** A compact, JSON-safe snapshot of an override for audit before/after fields. */
function snapshot(o: RouteOverride) {
  return {
    id: o.id,
    routeId: o.routeId,
    status: o.status,
    from: o.from,
    to: o.to,
    authorizations: o.authorizations.map((a) => ({
      userId: a.userId,
      role: a.role,
    })),
    requiredAuthorizations: o.requiredAuthorizations,
  };
}
