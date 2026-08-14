import { clearSessionCookie } from "../../../lib/auth";
import { rejectUnsafeMutation } from "../../../lib/http";

export async function POST(request: Request) {
  const unsafe = rejectUnsafeMutation(request);
  if (unsafe) return unsafe;
  return Response.json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie(request) } });
}
