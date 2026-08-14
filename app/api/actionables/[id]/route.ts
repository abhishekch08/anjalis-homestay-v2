import { eq } from "drizzle-orm";
import { getDb } from "../../../../db";
import { ensureDatabase } from "../../../../db/ensure";
import { actionables, auditLog } from "../../../../db/schema";
import { requireApiAuth } from "../../../../lib/auth";
import { readJsonObject, rejectUnsafeMutation } from "../../../../lib/http";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const unsafe = rejectUnsafeMutation(request, true);
  if (unsafe) return unsafe;
  const unauthorized = await requireApiAuth(request);
  if (unauthorized) return unauthorized;
  const { id } = await context.params;
  const payload = await readJsonObject<{ complete?: boolean }>(request);
  if (!payload || typeof payload.complete !== "boolean") return Response.json({ error: "Invalid action state" }, { status: 400 });
  await ensureDatabase();
  const db = getDb();
  const [item] = await db.select().from(actionables).where(eq(actionables.id, id)).limit(1);
  if (!item || item.status === "Superseded") return Response.json({ error: "Action not found" }, { status: 404 });
  const status = payload.complete === false ? "Pending" : "Complete";
  const now = new Date().toISOString();
  await db.update(actionables).set({ status, completedAt: status === "Complete" ? now : null }).where(eq(actionables.id, id));
  const history = {
    id: crypto.randomUUID(), bookingId: item.bookingId, eventType: status === "Complete" ? "Action completed" : "Action reopened",
    summary: `${item.actionType} on ${item.platform} marked ${status.toLowerCase()}.`, createdAt: now,
  };
  await db.insert(auditLog).values(history);
  return Response.json({ actionable: { id, status, completedAt: status === "Complete" ? now : null }, history });
}
