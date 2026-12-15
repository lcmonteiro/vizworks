/** Diagnostics for provider calls, written to the console as "[vizworks] ...". Never pass keys or auth headers in here. */
const MAX = 2000;

export const clip = (s: string, n = MAX) => (s.length > n ? `${s.slice(0, n)}… (+${s.length - n} chars)` : s);

export function log(event: string, info: Record<string, unknown> = {}): void {
  console.log(`[vizworks] ${event}`, info);
}

export function logError(event: string, info: Record<string, unknown> = {}): void {
  console.error(`[vizworks] ${event}`, info);
}
