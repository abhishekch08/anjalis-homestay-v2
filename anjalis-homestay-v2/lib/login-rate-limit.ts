import { getRuntimeEnv } from "./runtime-env";

const WINDOW_MS = 15 * 60 * 1000;
const BLOCK_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

type AttemptRow = {
  failure_count: number;
  first_failed_at: string;
  blocked_until: string | null;
};

function clientAddress(request: Request) {
  return request.headers.get("cf-connecting-ip")
    ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "local-preview";
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function clientKey(request: Request) {
  const secret = getRuntimeEnv().SESSION_SECRET ?? "missing-session-secret";
  return digest(`${secret}:${clientAddress(request)}`);
}

export async function loginThrottle(request: Request) {
  const d1 = getRuntimeEnv().DB;
  if (!d1) throw new Error("Booking database is unavailable");
  const key = await clientKey(request);
  const row = await d1.prepare(
    "SELECT failure_count, first_failed_at, blocked_until FROM login_attempts WHERE client_key = ?",
  ).bind(key).first<AttemptRow>();
  if (!row?.blocked_until) return { blocked: false, retryAfter: 0, key };
  const retryAfter = Math.ceil((Date.parse(row.blocked_until) - Date.now()) / 1000);
  return { blocked: retryAfter > 0, retryAfter: Math.max(0, retryAfter), key };
}

export async function recordLoginFailure(key: string) {
  const d1 = getRuntimeEnv().DB;
  if (!d1) throw new Error("Booking database is unavailable");
  const now = new Date();
  const row = await d1.prepare(
    "SELECT failure_count, first_failed_at, blocked_until FROM login_attempts WHERE client_key = ?",
  ).bind(key).first<AttemptRow>();
  const withinWindow = row && Date.parse(row.first_failed_at) > now.getTime() - WINDOW_MS;
  const failureCount = withinWindow ? row.failure_count + 1 : 1;
  const firstFailedAt = withinWindow ? row.first_failed_at : now.toISOString();
  const blockedUntil = failureCount >= MAX_FAILURES ? new Date(now.getTime() + BLOCK_MS).toISOString() : null;

  await d1.prepare(`INSERT INTO login_attempts (client_key, failure_count, first_failed_at, blocked_until, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(client_key) DO UPDATE SET
      failure_count = excluded.failure_count,
      first_failed_at = excluded.first_failed_at,
      blocked_until = excluded.blocked_until,
      updated_at = excluded.updated_at`)
    .bind(key, failureCount, firstFailedAt, blockedUntil, now.toISOString())
    .run();
  return { blocked: Boolean(blockedUntil), retryAfter: blockedUntil ? Math.ceil(BLOCK_MS / 1000) : 0 };
}

export async function clearLoginFailures(key: string) {
  const d1 = getRuntimeEnv().DB;
  if (!d1) throw new Error("Booking database is unavailable");
  await d1.prepare("DELETE FROM login_attempts WHERE client_key = ?").bind(key).run();
}
