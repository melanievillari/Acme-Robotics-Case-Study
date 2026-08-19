import type {
  AuditAction,
  AuditEvent,
  AuditOutcome,
  Scope,
  User,
} from "../domain/types.js";
import type { Clock } from "../domain/ids.js";
import { makeId } from "../domain/ids.js";
import type { Store } from "../store/memoryStore.js";

export interface RecordAuditInput {
  actor: Pick<User, "id" | "name" | "role">;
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

export interface AuditQuery {
  orgId?: string;
  siteId?: string;
  actorId?: string;
  action?: AuditAction;
  outcome?: AuditOutcome;
  overrideId?: string;
}

/**
 * The audit service is the compliance backbone. Every meaningful attempt in the
 * system funnels through `record`, including denied ones — that is what makes
 * the trail complete rather than "the happy path only".
 */
export class AuditService {
  constructor(
    private readonly store: Store,
    private readonly clock: Clock,
  ) {}

  record(input: RecordAuditInput): AuditEvent {
    const event: AuditEvent = {
      id: makeId("evt"),
      timestamp: this.clock.now(),
      actorId: input.actor.id,
      actorName: input.actor.name,
      actorRole: input.actor.role,
      action: input.action,
      outcome: input.outcome,
      scope: input.scope,
      overrideId: input.overrideId,
      reason: input.reason,
      reasonCode: input.reasonCode,
      before: input.before,
      after: input.after,
      detail: input.detail,
    };
    // Events are append-only; we never mutate or delete them.
    this.store.audit.push(event);
    return event;
  }

  query(q: AuditQuery = {}): AuditEvent[] {
    return this.store.audit
      .filter((e) => (q.orgId ? e.scope.orgId === q.orgId : true))
      .filter((e) => (q.siteId ? e.scope.siteId === q.siteId : true))
      .filter((e) => (q.actorId ? e.actorId === q.actorId : true))
      .filter((e) => (q.action ? e.action === q.action : true))
      .filter((e) => (q.outcome ? e.outcome === q.outcome : true))
      .filter((e) => (q.overrideId ? e.overrideId === q.overrideId : true))
      .slice()
      .reverse(); // newest first
  }

  toCsv(events: AuditEvent[]): string {
    const columns: (keyof AuditEvent)[] = [
      "id",
      "timestamp",
      "actorId",
      "actorName",
      "actorRole",
      "action",
      "outcome",
      "overrideId",
      "reasonCode",
      "reason",
      "detail",
    ];
    const header = columns.join(",");
    const rows = events.map((e) =>
      columns.map((c) => csvCell(e[c])).join(","),
    );
    return [header, ...rows].join("\n");
  }
}

function csvCell(value: unknown): string {
  if (value === undefined || value === null) return "";
  const str = String(value);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
