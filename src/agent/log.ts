/** Diagnostics for provider calls, written to the console as one plain line "[vizworks] event {json}", so a copied console log carries every detail. Never pass keys or auth headers in here. */
const MAX = 2000;

export const clip = (s: string, n = MAX) => (s.length > n ? `${s.slice(0, n)}… (+${s.length - n} chars)` : s);

const line = (event: string, info: Record<string, unknown>) => {
  let body: string;
  try {
    body = JSON.stringify(info, (_k, v) => (v instanceof Error ? `${v.name}: ${v.message}` : v));
  } catch {
    body = String(info);
  }
  return `[vizworks] ${event} ${body}`;
};

export function log(event: string, info: Record<string, unknown> = {}): void {
  console.log(line(event, info));
}

export function logError(event: string, info: Record<string, unknown> = {}): void {
  console.error(line(event, info));
}
