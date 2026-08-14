import { getRuntimeEnv } from "./runtime-env";

const COOKIE_NAME = "anjali_homestay_session";
const SESSION_SECONDS = 60 * 60 * 24 * 30;

function bytesToHex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function signature(value: string) {
  const secret = getRuntimeEnv().SESSION_SECRET;
  if (!secret) return "";
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return bytesToHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}

async function pinVersion() {
  const pin = getRuntimeEnv().HOMESTAY_PIN ?? "";
  if (!pin) return "";
  return (await signature(`pin-version:${pin}`)).slice(0, 24);
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

export async function verifyPin(pin: string) {
  const configuredPin = getRuntimeEnv().HOMESTAY_PIN ?? "";
  return /^\d{6}$/.test(pin) && /^\d{6}$/.test(configuredPin) && safeEqual(pin, configuredPin);
}

export async function createSessionCookie(request: Request) {
  const expires = Math.floor(Date.now() / 1000) + SESSION_SECONDS;
  const version = await pinVersion();
  const payload = `${expires}.${version}`;
  const token = `${payload}.${await signature(payload)}`;
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_NAME}=${token}; Path=/; HttpOnly${secure}; SameSite=Strict; Max-Age=${SESSION_SECONDS}; Priority=High`;
}

export function clearSessionCookie(request: Request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_NAME}=; Path=/; HttpOnly${secure}; SameSite=Strict; Max-Age=0`;
}

export async function isAuthenticated(request: Request) {
  const cookie = request.headers.get("cookie") ?? "";
  const token = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`))
    ?.slice(COOKIE_NAME.length + 1);
  if (!token) return false;
  const [expiresRaw, version, provided, extra] = token.split(".");
  const expires = Number(expiresRaw);
  if (!Number.isFinite(expires) || expires < Math.floor(Date.now() / 1000) || !version || !provided || extra) return false;
  const expectedVersion = await pinVersion();
  if (!expectedVersion || !safeEqual(version, expectedVersion)) return false;
  return safeEqual(provided, await signature(`${expiresRaw}.${version}`));
}

export async function requireApiAuth(request: Request) {
  if (await isAuthenticated(request)) return null;
  return Response.json({ error: "Authentication required" }, { status: 401 });
}
