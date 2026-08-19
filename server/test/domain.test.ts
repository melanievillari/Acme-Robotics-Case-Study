import { describe, expect, it } from "vitest";
import { createAppContext } from "../src/appContext.js";
import type { AppContext } from "../src/appContext.js";
import type { ProposeInput } from "../src/services/overrideService.js";
import { fakeClock } from "./helpers.js";

function ctx(): AppContext {
  return createAppContext(fakeClock());
}

function user(c: AppContext, id: string) {
  const u = c.store.users.find((x) => x.id === id);
  if (!u) throw new Error(`seed user ${id} missing`);
  return u;
}

const sampleProposal: ProposeInput = {
  routeId: "route-42",
  from: { description: "Dock A -> Line 3", waypoints: ["A", "W1", "L3"] },
  to: { description: "Dock A -> Line 3 (via bypass)", waypoints: ["A", "W2", "L3"] },
  reason: "Aisle W1 blocked by pallet",
  reasonCode: "OBSTRUCTION",
};

describe("authority matrix", () => {
  it("applies the default 3-level model", () => {
    const c = ctx();
    const matrix = c.config.getMatrix({ orgId: "acme" });
    expect(matrix.permissions.propose).toContain("operator");
    expect(matrix.permissions.authorize).toEqual(["supervisor", "safety_officer"]);
    expect(matrix.permissions.full_override).toEqual(["safety_officer"]);
    expect(matrix.requiredAuthorizations).toBe(1);
  });

  it("prefers a site-specific matrix over the org default", () => {
    const c = ctx();
    const ada = user(c, "u-ada");
    c.config.updateMatrix(ada, { orgId: "acme", siteId: "sf-01" }, {
      requiredAuthorizations: 2,
    });
    expect(c.config.getMatrix({ orgId: "acme" }).requiredAuthorizations).toBe(1);
    expect(
      c.config.getMatrix({ orgId: "acme", siteId: "sf-01" }).requiredAuthorizations,
    ).toBe(2);
  });
});

describe("propose", () => {
  it("lets an operator propose and records an audit event", () => {
    const c = ctx();
    const override = c.overrides.propose(user(c, "u-olivia"), sampleProposal);
    expect(override.status).toBe("proposed");
    expect(override.requiredAuthorizations).toBe(1);
    const events = c.audit.query({ action: "propose" });
    expect(events).toHaveLength(1);
    expect(events[0]!.outcome).toBe("allowed");
    expect(events[0]!.overrideId).toBe(override.id);
  });

  it("blocks an admin from proposing (not in override flow) and logs the denial", () => {
    const c = ctx();
    expect(() => c.overrides.propose(user(c, "u-ada"), sampleProposal)).toThrow(
      /may not propose/,
    );
    const denied = c.audit.query({ action: "propose", outcome: "denied" });
    expect(denied).toHaveLength(1);
    expect(c.overrides.list()).toHaveLength(0);
  });

  it("rejects proposals missing route plans", () => {
    const c = ctx();
    expect(() =>
      c.overrides.propose(user(c, "u-olivia"), {
        ...sampleProposal,
        routeId: "",
      }),
    ).toThrow(/routeId is required/);
  });
});

describe("authorize", () => {
  it("applies a proposal once required authorizations are met", () => {
    const c = ctx();
    const ovr = c.overrides.propose(user(c, "u-olivia"), sampleProposal);
    const result = c.overrides.authorize(user(c, "u-sofia"), ovr.id);
    expect(result.status).toBe("authorized");
    expect(result.authorizations).toHaveLength(1);
  });

  it("requires two distinct authorizers when configured", () => {
    const c = ctx();
    c.config.updateMatrix(user(c, "u-ada"), { orgId: "acme" }, {
      requiredAuthorizations: 2,
    });
    const ovr = c.overrides.propose(user(c, "u-olivia"), sampleProposal);
    const afterFirst = c.overrides.authorize(user(c, "u-sofia"), ovr.id);
    expect(afterFirst.status).toBe("proposed");
    const afterSecond = c.overrides.authorize(user(c, "u-sean"), ovr.id);
    expect(afterSecond.status).toBe("authorized");
  });

  it("blocks operators from authorizing and logs the denial", () => {
    const c = ctx();
    const ovr = c.overrides.propose(user(c, "u-olivia"), sampleProposal);
    expect(() => c.overrides.authorize(user(c, "u-sam"), ovr.id)).toThrow(
      /may not authorize/,
    );
    expect(c.audit.query({ action: "authorize", outcome: "denied" })).toHaveLength(1);
  });

  it("blocks self-authorization by default", () => {
    const c = ctx();
    // Sofia is a supervisor who can both propose and authorize.
    const ovr = c.overrides.propose(user(c, "u-sofia"), sampleProposal);
    expect(() => c.overrides.authorize(user(c, "u-sofia"), ovr.id)).toThrow(
      /Self-authorization is disabled/,
    );
  });

  it("prevents the same authorizer from counting twice", () => {
    const c = ctx();
    c.config.updateMatrix(user(c, "u-ada"), { orgId: "acme" }, {
      requiredAuthorizations: 2,
    });
    const ovr = c.overrides.propose(user(c, "u-olivia"), sampleProposal);
    c.overrides.authorize(user(c, "u-sofia"), ovr.id);
    expect(() => c.overrides.authorize(user(c, "u-sofia"), ovr.id)).toThrow(
      /already authorized/,
    );
  });
});

describe("reject", () => {
  it("lets a supervisor reject a proposal", () => {
    const c = ctx();
    const ovr = c.overrides.propose(user(c, "u-olivia"), sampleProposal);
    const rejected = c.overrides.reject(user(c, "u-sofia"), ovr.id, "Unsafe near charging bay");
    expect(rejected.status).toBe("rejected");
    expect(rejected.rejectedBy).toBe("u-sofia");
  });

  it("cannot authorize an already-rejected override", () => {
    const c = ctx();
    const ovr = c.overrides.propose(user(c, "u-olivia"), sampleProposal);
    c.overrides.reject(user(c, "u-sofia"), ovr.id);
    expect(() => c.overrides.authorize(user(c, "u-sean"), ovr.id)).toThrow(
      /not 'proposed'/,
    );
  });
});

describe("emergency override", () => {
  it("lets a safety officer bypass immediately with a justification", () => {
    const c = ctx();
    const ovr = c.overrides.emergencyOverride(user(c, "u-otto"), {
      ...sampleProposal,
      reason: "Human detected on route; immediate reroute",
    });
    expect(ovr.status).toBe("emergency_override");
    const events = c.audit.query({ action: "full_override", outcome: "allowed" });
    expect(events).toHaveLength(1);
    expect(events[0]!.reason).toMatch(/Human detected/);
  });

  it("requires a justification", () => {
    const c = ctx();
    expect(() =>
      c.overrides.emergencyOverride(user(c, "u-otto"), {
        ...sampleProposal,
        reason: "   ",
      }),
    ).toThrow(/justification .* mandatory/);
    expect(c.audit.query({ action: "full_override", outcome: "denied" })).toHaveLength(1);
  });

  it("blocks supervisors from emergency override", () => {
    const c = ctx();
    expect(() =>
      c.overrides.emergencyOverride(user(c, "u-sofia"), {
        ...sampleProposal,
        reason: "trying",
      }),
    ).toThrow(/may not perform an emergency/);
  });

  it("is blocked when disabled for the scope", () => {
    const c = ctx();
    c.config.updateMatrix(user(c, "u-ada"), { orgId: "acme" }, {
      allowEmergencyOverride: false,
    });
    expect(() =>
      c.overrides.emergencyOverride(user(c, "u-otto"), {
        ...sampleProposal,
        reason: "still trying",
      }),
    ).toThrow(/disabled/);
  });
});

describe("config", () => {
  it("only lets admins update the matrix and audits before/after", () => {
    const c = ctx();
    expect(() =>
      c.config.updateMatrix(user(c, "u-sofia"), { orgId: "acme" }, {
        requiredAuthorizations: 3,
      }),
    ).toThrow(/Only admins/);

    c.config.updateMatrix(user(c, "u-ada"), { orgId: "acme" }, {
      requiredAuthorizations: 3,
    });
    const events = c.audit.query({ action: "config_update", outcome: "allowed" });
    expect(events).toHaveLength(1);
    expect((events[0]!.before as { requiredAuthorizations: number }).requiredAuthorizations).toBe(1);
    expect((events[0]!.after as { requiredAuthorizations: number }).requiredAuthorizations).toBe(3);
  });

  it("validates requiredAuthorizations", () => {
    const c = ctx();
    expect(() =>
      c.config.updateMatrix(user(c, "u-ada"), { orgId: "acme" }, {
        requiredAuthorizations: 0,
      }),
    ).toThrow(/must be an integer/);
  });
});

describe("audit completeness (PRD success signal)", () => {
  it("records an event for 100% of override actions, allowed or denied", () => {
    const c = ctx();
    // 6 actions: propose(ok), authorize(denied), authorize(ok),
    // emergency(ok), emergency(denied - no reason), config(ok)
    const ovr = c.overrides.propose(user(c, "u-olivia"), sampleProposal);
    expect(() => c.overrides.authorize(user(c, "u-sam"), ovr.id)).toThrow();
    c.overrides.authorize(user(c, "u-sofia"), ovr.id);
    c.overrides.emergencyOverride(user(c, "u-otto"), { ...sampleProposal, reason: "danger" });
    expect(() =>
      c.overrides.emergencyOverride(user(c, "u-otto"), { ...sampleProposal, reason: "" }),
    ).toThrow();
    c.config.updateMatrix(user(c, "u-ada"), { orgId: "acme" }, { requiredAuthorizations: 1 });

    expect(c.audit.query()).toHaveLength(6);
    // Every override that reached an applied/terminal state has at least one
    // authorization or emergency event tied to it.
    for (const o of c.overrides.list()) {
      const tied = c.audit.query({ overrideId: o.id });
      expect(tied.length).toBeGreaterThan(0);
    }
  });

  it("exports the trail as CSV with a header and one row per event", () => {
    const c = ctx();
    c.overrides.propose(user(c, "u-olivia"), sampleProposal);
    const csv = c.audit.toCsv(c.audit.query());
    const lines = csv.split("\n");
    expect(lines[0]).toContain("timestamp");
    expect(lines).toHaveLength(2);
  });

  it("escapes commas and quotes in CSV cells", () => {
    const c = ctx();
    c.overrides.propose(user(c, "u-olivia"), {
      ...sampleProposal,
      reason: 'Blocked, needs "manual" check',
    });
    const csv = c.audit.toCsv(c.audit.query());
    expect(csv).toContain('"Blocked, needs ""manual"" check"');
  });
});
