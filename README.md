# Acme Robotics — Route Override Authority (prototype)

Prototype for the PRD **“Configurable authority matrix + audit trail for route
overrides”** (RoboFlex). It demonstrates two capabilities end-to-end:

1. **A configurable authority matrix** for route-override actions, following the
   3-level model — operators *suggest*, supervisors *authorize*, safety officers
   have *full override* — with permissions enforced in both the **API** and the
   **UI**, and configurable by an admin without engineering changes.
2. **An automatic audit trail** that records **every** attempt (allowed *and*
   denied): who initiated, who authorized, what changed, timestamp, and reason.
   The trail is queryable and exportable (CSV/JSON) for safety audits.

> This is a prototype. Storage is in-memory and authentication is simulated
> (a user switcher sets an `x-user-id` header). The domain and service layers
> are structured so a real database and real auth can be dropped in later.

## Layout

```
server/   Express + TypeScript API (domain logic, in-memory store, audit)
web/      React + Vite + TypeScript UI (overrides, matrix admin, audit)
docs/     Screenshots used in the write-up
```

## Getting started

```bash
npm install          # installs both workspaces
npm run dev          # starts API (:4000) and Vite UI (:5173) together
# or individually:
npm run dev:server
npm run dev:web
```

Open http://localhost:5173 and use the **“Acting as”** switcher (top-right) to
try each role.

### Checks

```bash
npm run typecheck    # tsc across server + web
npm test             # vitest (server): 27 domain + HTTP tests
npm run build        # compiles server and builds the UI
```

## The authority matrix

| Action | operator | supervisor | safety officer | admin |
| --- | :---: | :---: | :---: | :---: |
| Propose (suggest) | ✅ | ✅ | ✅ | |
| Authorize | | ✅ | ✅ | |
| Reject | | ✅ | ✅ | |
| Full override (emergency) | | | ✅ | |

Plus three configurable knobs:

- **`requiredAuthorizations`** — how many distinct authorizations a proposal
  needs before it is applied (default `1`).
- **`allowEmergencyOverride`** — whether safety officers may perform an
  immediate bypass (default `true`; a justification is always mandatory).
- **`allowSelfAuthorization`** — whether a proposer may also authorize their own
  request (default `false`, i.e. separation of duties).

A matrix can be defined at the **org** level (default) and overridden per
**site**. Admins edit it from the UI; every change is audited with a full
before/after snapshot.

## API

All mutating routes require a known `x-user-id` header.

| Method | Path | Who | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/health` | any | health check |
| `GET` | `/api/users` | any | seed users (for the switcher) |
| `GET` | `/api/me` | authed | current user |
| `GET` | `/api/matrix?orgId=&siteId=` | any | resolved matrix for a scope |
| `PUT` | `/api/matrix` | admin | update the matrix (audited) |
| `GET` | `/api/overrides` | any | list overrides |
| `POST` | `/api/overrides` | propose perm | propose an override |
| `POST` | `/api/overrides/:id/authorize` | authorize perm | authorize (applies when quorum met) |
| `POST` | `/api/overrides/:id/reject` | reject perm | reject a proposal |
| `POST` | `/api/overrides/emergency` | full_override perm | emergency bypass (reason required) |
| `GET` | `/api/audit` | any | query the audit trail |
| `GET` | `/api/audit/export?format=csv\|json` | any | export the trail |

Permission failures return `403 { error, code: "forbidden" }` **and** write a
`denied` audit event — a blocked attempt is exactly what a safety auditor wants
to see.

## Screenshots

| | |
| --- | --- |
| Propose (operator) | ![propose](docs/screenshots/overrides-propose.png) |
| Authorized (supervisor) | ![authorized](docs/screenshots/overrides-authorized.png) |
| Emergency override (safety officer) | ![emergency](docs/screenshots/emergency-override.png) |
| Authority matrix admin | ![matrix](docs/screenshots/authority-matrix.png) |
| Audit trail + export | ![audit](docs/screenshots/audit-trail.png) |
