import express from "express";
import type { Request, Response, NextFunction } from "express";
import cors from "cors";
import type { AppContext } from "../appContext.js";
import { DomainError } from "../domain/errors.js";
import type { Scope } from "../domain/types.js";
import { currentUserMiddleware, requireUser } from "./auth.js";

/**
 * Builds the Express app for a given context. Factored out from the server
 * bootstrap so tests can spin up an app with an injected clock/store.
 */
export function createApp(ctx: AppContext) {
  const app = express();
  app.use(cors({ exposedHeaders: ["Content-Disposition"] }));
  app.use(express.json());
  app.use(currentUserMiddleware(ctx));

  // Wrap async/throwing handlers so DomainErrors become clean JSON responses.
  const h =
    (fn: (req: Request, res: Response) => void) =>
    (req: Request, res: Response, next: NextFunction) => {
      try {
        fn(req, res);
      } catch (err) {
        next(err);
      }
    };

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });

  // --- Identity (simulated) --------------------------------------------------
  app.get("/api/users", (_req, res) => {
    res.json(ctx.store.users);
  });

  app.get(
    "/api/me",
    h((req, res) => {
      res.json(requireUser(req));
    }),
  );

  // --- Authority matrix ------------------------------------------------------
  app.get(
    "/api/matrix",
    h((req, res) => {
      const scope = scopeFromQuery(req);
      res.json(ctx.config.getMatrix(scope));
    }),
  );

  app.put(
    "/api/matrix",
    h((req, res) => {
      const actor = requireUser(req);
      const scope: Scope = {
        orgId: req.body?.scope?.orgId ?? actor.orgId,
        siteId: req.body?.scope?.siteId,
      };
      const updated = ctx.config.updateMatrix(actor, scope, req.body?.update ?? {});
      res.json(updated);
    }),
  );

  // --- Route overrides -------------------------------------------------------
  app.get(
    "/api/overrides",
    h((req, res) => {
      const orgId = req.query.orgId as string | undefined;
      const siteId = req.query.siteId as string | undefined;
      res.json(ctx.overrides.list({ orgId, siteId }));
    }),
  );

  app.get(
    "/api/overrides/:id",
    h((req, res) => {
      res.json(ctx.overrides.get(req.params.id));
    }),
  );

  app.post(
    "/api/overrides",
    h((req, res) => {
      const actor = requireUser(req);
      const created = ctx.overrides.propose(actor, req.body);
      res.status(201).json(created);
    }),
  );

  app.post(
    "/api/overrides/emergency",
    h((req, res) => {
      const actor = requireUser(req);
      const created = ctx.overrides.emergencyOverride(actor, req.body);
      res.status(201).json(created);
    }),
  );

  app.post(
    "/api/overrides/:id/authorize",
    h((req, res) => {
      const actor = requireUser(req);
      res.json(ctx.overrides.authorize(actor, req.params.id));
    }),
  );

  app.post(
    "/api/overrides/:id/reject",
    h((req, res) => {
      const actor = requireUser(req);
      res.json(ctx.overrides.reject(actor, req.params.id, req.body?.reason));
    }),
  );

  // --- Audit trail -----------------------------------------------------------
  app.get(
    "/api/audit",
    h((req, res) => {
      res.json(ctx.audit.query(auditQueryFromReq(req)));
    }),
  );

  app.get(
    "/api/audit/export",
    h((req, res) => {
      const events = ctx.audit.query(auditQueryFromReq(req));
      const format = (req.query.format as string) ?? "json";
      if (format === "csv") {
        res.setHeader("Content-Type", "text/csv");
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="audit-trail.csv"',
        );
        res.send(ctx.audit.toCsv(events));
        return;
      }
      res.setHeader(
        "Content-Disposition",
        'attachment; filename="audit-trail.json"',
      );
      res.json(events);
    }),
  );

  // Central error handler: DomainError -> its status; everything else -> 500.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof DomainError) {
      res.status(err.status).json({ error: err.message, code: err.code });
      return;
    }
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: "Internal server error", code: "internal" });
  });

  return app;
}

function scopeFromQuery(req: Request): Scope {
  const orgId = (req.query.orgId as string) ?? "acme";
  const siteId = req.query.siteId as string | undefined;
  return { orgId, siteId };
}

function auditQueryFromReq(req: Request) {
  return {
    orgId: req.query.orgId as string | undefined,
    siteId: req.query.siteId as string | undefined,
    actorId: req.query.actorId as string | undefined,
    action: req.query.action as never,
    outcome: req.query.outcome as never,
    overrideId: req.query.overrideId as string | undefined,
  };
}
