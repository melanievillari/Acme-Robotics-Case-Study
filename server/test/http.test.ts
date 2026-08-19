import { describe, expect, it } from "vitest";
import request from "supertest";
import { createAppContext } from "../src/appContext.js";
import { createApp } from "../src/http/app.js";
import { fakeClock } from "./helpers.js";

function app() {
  const ctx = createAppContext(fakeClock());
  return createApp(ctx);
}

const proposal = {
  routeId: "route-7",
  from: { description: "A->B", waypoints: ["A", "B"] },
  to: { description: "A->C->B", waypoints: ["A", "C", "B"] },
  reason: "obstruction",
  reasonCode: "OBSTRUCTION",
};

describe("HTTP API", () => {
  it("requires a known x-user-id for protected routes", async () => {
    const res = await request(app()).post("/api/overrides").send(proposal);
    expect(res.status).toBe(401);
  });

  it("runs the full propose -> authorize flow over HTTP", async () => {
    const a = app();
    const created = await request(a)
      .post("/api/overrides")
      .set("x-user-id", "u-olivia")
      .send(proposal);
    expect(created.status).toBe(201);
    const id = created.body.id;

    const authed = await request(a)
      .post(`/api/overrides/${id}/authorize`)
      .set("x-user-id", "u-sofia");
    expect(authed.status).toBe(200);
    expect(authed.body.status).toBe("authorized");
  });

  it("returns 403 with a code when a role lacks permission", async () => {
    const a = app();
    const created = await request(a)
      .post("/api/overrides")
      .set("x-user-id", "u-olivia")
      .send(proposal);
    const denied = await request(a)
      .post(`/api/overrides/${created.body.id}/authorize`)
      .set("x-user-id", "u-sam");
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe("forbidden");
  });

  it("blocks non-admins from configuring the matrix", async () => {
    const res = await request(app())
      .put("/api/matrix")
      .set("x-user-id", "u-sofia")
      .send({ scope: { orgId: "acme" }, update: { requiredAuthorizations: 2 } });
    expect(res.status).toBe(403);
  });

  it("lets an admin update the matrix", async () => {
    const res = await request(app())
      .put("/api/matrix")
      .set("x-user-id", "u-ada")
      .send({ scope: { orgId: "acme" }, update: { requiredAuthorizations: 2 } });
    expect(res.status).toBe(200);
    expect(res.body.requiredAuthorizations).toBe(2);
  });

  it("exports the audit trail as CSV", async () => {
    const a = app();
    await request(a).post("/api/overrides").set("x-user-id", "u-olivia").send(proposal);
    const res = await request(a).get("/api/audit/export?format=csv");
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.text.split("\n")[0]).toContain("timestamp");
  });
});
