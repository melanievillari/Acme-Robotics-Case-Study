import type { Clock } from "../src/domain/ids.js";

/**
 * Deterministic clock for tests: each call to `now()` advances by one second so
 * timestamps are distinct and ordered, without depending on wall-clock time.
 */
export function fakeClock(start = "2026-01-01T00:00:00.000Z"): Clock {
  let t = new Date(start).getTime();
  return {
    now() {
      const iso = new Date(t).toISOString();
      t += 1000;
      return iso;
    },
  };
}
