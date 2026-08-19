import type { Clock } from "./domain/ids.js";
import { systemClock } from "./domain/ids.js";
import type { Store } from "./store/memoryStore.js";
import { createSeededStore } from "./store/memoryStore.js";
import { AuditService } from "./services/auditService.js";
import { ConfigService } from "./services/configService.js";
import { OverrideService } from "./services/overrideService.js";

/**
 * Bundles the store and services together. Kept tiny and explicit rather than
 * pulling in a DI framework — for a prototype, plain constructor wiring is the
 * least surprising thing.
 */
export interface AppContext {
  store: Store;
  clock: Clock;
  audit: AuditService;
  config: ConfigService;
  overrides: OverrideService;
}

export function createAppContext(clock: Clock = systemClock): AppContext {
  const store = createSeededStore(clock.now());
  const audit = new AuditService(store, clock);
  const config = new ConfigService(store, audit, clock);
  const overrides = new OverrideService(store, config, audit, clock);
  return { store, clock, audit, config, overrides };
}
