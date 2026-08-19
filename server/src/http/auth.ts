import type { Request, Response, NextFunction } from "express";
import type { User } from "../domain/types.js";
import type { AppContext } from "../appContext.js";
import { DomainError } from "../domain/errors.js";

declare global {
  namespace Express {
    interface Request {
      currentUser?: User;
    }
  }
}

/**
 * Simulated authentication. In a real system this would validate a session or
 * token; for the prototype we trust an `x-user-id` header (set by the UI's user
 * switcher) and look the user up in the store. This is the seam where SSO would
 * later plug in.
 */
export function currentUserMiddleware(ctx: AppContext) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const userId = req.header("x-user-id");
    if (userId) {
      const user = ctx.store.users.find((u) => u.id === userId);
      if (user) req.currentUser = user;
    }
    next();
  };
}

/** Resolve the authenticated user or fail with a 401-style domain error. */
export function requireUser(req: Request): User {
  if (!req.currentUser) {
    throw new DomainError(
      401,
      "Missing or unknown x-user-id header.",
      "unauthenticated",
    );
  }
  return req.currentUser;
}
