import { createSessionCookie, verifyPin } from "../../../lib/auth";
import { ensureDatabase } from "../../../db/ensure";
import { readJsonObject, rejectUnsafeMutation } from "../../../lib/http";
import { clearLoginFailures, loginThrottle, recordLoginFailure } from "../../../lib/login-rate-limit";

export async function POST(request: Request) {
  const unsafe = rejectUnsafeMutation(request, true);
  if (unsafe) return unsafe;
  await ensureDatabase();
  const throttle = await loginThrottle(request);
  if (throttle.blocked) {
    return Response.json(
      { error: "Too many attempts. Try again in 15 minutes.", retryAfter: throttle.retryAfter },
      { status: 429, headers: { "Retry-After": String(throttle.retryAfter) } },
    );
  }

  const payload = await readJsonObject<{ pin?: string }>(request);
  if (!payload?.pin || !(await verifyPin(payload.pin))) {
    const failure = await recordLoginFailure(throttle.key);
    return Response.json(
      { error: failure.blocked ? "Too many attempts. Try again in 15 minutes." : "Incorrect PIN" },
      { status: failure.blocked ? 429 : 401, headers: failure.blocked ? { "Retry-After": String(failure.retryAfter) } : undefined },
    );
  }
  await clearLoginFailures(throttle.key);
  return Response.json(
    { ok: true },
    { headers: { "Set-Cookie": await createSessionCookie(request) } },
  );
}
