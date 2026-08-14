const MAX_JSON_BYTES = 8 * 1024;

export function rejectUnsafeMutation(request: Request, requireJson = false) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");

  if (origin && origin !== url.origin) {
    return Response.json({ error: "Cross-site request rejected" }, { status: 403 });
  }
  if (fetchSite && !["same-origin", "none"].includes(fetchSite)) {
    return Response.json({ error: "Cross-site request rejected" }, { status: 403 });
  }

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BYTES) {
    return Response.json({ error: "Request is too large" }, { status: 413 });
  }
  if (requireJson && !request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return Response.json({ error: "JSON request required" }, { status: 415 });
  }
  return null;
}

export async function readJsonObject<T extends object>(request: Request): Promise<T | null> {
  const text = await request.text();
  if (!text || new TextEncoder().encode(text).byteLength > MAX_JSON_BYTES) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as T) : null;
  } catch {
    return null;
  }
}
