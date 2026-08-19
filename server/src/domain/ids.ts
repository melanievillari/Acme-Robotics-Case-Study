/** Small helpers so the domain code stays free of platform concerns. */

let counter = 0;

/**
 * Monotonic, readable id. We avoid `crypto.randomUUID()` so that tests and the
 * demo produce stable, sortable ids (e.g. `evt-000007`).
 */
export function makeId(prefix: string): string {
  counter += 1;
  return `${prefix}-${String(counter).padStart(6, "0")}`;
}

/** Injectable clock — lets tests assert on timestamps deterministically. */
export interface Clock {
  now(): string;
}

export const systemClock: Clock = {
  now: () => new Date().toISOString(),
};
