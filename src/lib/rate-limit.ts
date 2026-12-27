// In-memory limiter for failed logins, keyed by client address. Resets on restart.
// Behind a reverse proxy every client shares the proxy's address, so the limit is shared
// too. Forwarded headers are deliberately not trusted here: a client could forge a new
// address per attempt. Existing sessions are never affected by a lockout.
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;

const failures = new Map<string, { count: number; resetAt: number }>();

export function isLoginBlocked(key: string): boolean {
  const entry = failures.get(key);
  if (!entry) return false;
  if (entry.resetAt <= Date.now()) {
    failures.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

export function recordLoginFailure(key: string): void {
  const now = Date.now();
  for (const [k, entry] of failures) if (entry.resetAt <= now) failures.delete(k);

  const entry = failures.get(key);
  if (entry) entry.count++;
  else failures.set(key, { count: 1, resetAt: now + WINDOW_MS });
}

export function clearLoginFailures(key: string): void {
  failures.delete(key);
}
