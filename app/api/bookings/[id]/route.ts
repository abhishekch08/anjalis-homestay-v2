import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "../../../../db";
import { ensureDatabase } from "../../../../db/ensure";
import { actionables, auditLog, bookings } from "../../../../db/schema";
import { bookingLabel, editedActionType, formatDate, PLATFORMS, releasePlatforms, ROOMS, targetPlatforms, validIsoDate } from "../../../../lib/domain";
import { requireApiAuth } from "../../../../lib/auth";
import { readJsonObject, rejectUnsafeMutation } from "../../../../lib/http";

type UpdateInput = {
  action?: "cancel" | "edit";
  guestName?: string;
  platform?: string;
  room?: string;
  checkinDate?: string;
  checkoutDate?: string;
  forceReplace?: boolean;
};

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const unsafe = rejectUnsafeMutation(request);
  if (unsafe) return unsafe;
  const unauthorized = await requireApiAuth(request);
  if (unauthorized) return unauthorized;
  const { id } = await context.params;
  await ensureDatabase();
  const db = getDb();
  const [current] = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
  if (!current) return Response.json({ error: "Booking not found" }, { status: 404 });
  if (current.status !== "Active") return Response.json({ error: "Only active bookings can be deleted" }, { status: 400 });

  const now = new Date().toISOString();
  await db.delete(actionables).where(eq(actionables.bookingId, id));
  await db.delete(bookings).where(eq(bookings.id, id));
  const history = {
    id: crypto.randomUUID(),
    bookingId: id,
    eventType: "Deleted",
    summary: `${bookingLabel(current)} was permanently deleted.`,
    createdAt: now,
  };
  await db.insert(auditLog).values(history);
  return Response.json({ ok: true, history });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const unsafe = rejectUnsafeMutation(request, true);
  if (unsafe) return unsafe;
  const unauthorized = await requireApiAuth(request);
  if (unauthorized) return unauthorized;
  const { id } = await context.params;
  const payload = await readJsonObject<UpdateInput>(request);
  if (!payload) return Response.json({ error: "Invalid JSON request" }, { status: 400 });
  await ensureDatabase();
  const db = getDb();
  const [current] = await db.select().from(bookings).where(eq(bookings.id, id)).limit(1);
  if (!current) return Response.json({ error: "Booking not found" }, { status: 404 });
  if (current.status !== "Active") return Response.json({ error: "Only active bookings can be changed" }, { status: 400 });
  const now = new Date().toISOString();

  if (payload.action === "cancel") {
    const completedAvailability = await db
      .select()
      .from(actionables)
      .where(and(eq(actionables.bookingId, id), eq(actionables.status, "Complete"), inArray(actionables.actionType, ["Block", "Update"])));
    const platformsToRelease = releasePlatforms(current.platform, completedAvailability.map((item) => item.platform));
    await db.update(actionables).set({ status: "Superseded" }).where(and(eq(actionables.bookingId, id), eq(actionables.status, "Pending")));
    await db.update(bookings).set({ status: "Cancelled", updatedAt: now }).where(eq(bookings.id, id));
    for (const platform of platformsToRelease) {
      await db.insert(actionables).values({
        id: crypto.randomUUID(), bookingId: id, platform, actionType: "Unblock",
        note: `Unblock ${current.room} on ${platform} for ${formatDate(current.checkinDate)} to ${formatDate(current.checkoutDate)}.`, status: "Pending", createdAt: now,
      });
    }
    await db.insert(auditLog).values({ id: crypto.randomUUID(), bookingId: id, eventType: "Cancelled", summary: `${bookingLabel(current)} was cancelled.`, createdAt: now });
    return Response.json({ ok: true });
  }

  if (payload.action !== "edit") return Response.json({ error: "Unsupported action" }, { status: 400 });
  const guestName = payload.guestName?.trim() ?? "";
  if (!guestName || !PLATFORMS.includes(payload.platform as never) || !ROOMS.includes(payload.room as never)) return Response.json({ error: "Complete every booking field" }, { status: 400 });
  if (guestName.length > 80 || /[\u0000-\u001f\u007f]/.test(guestName)) return Response.json({ error: "Guest name must be 80 characters or fewer" }, { status: 400 });
  if (!validIsoDate(payload.checkinDate ?? "") || !validIsoDate(payload.checkoutDate ?? "") || payload.checkoutDate! <= payload.checkinDate!) return Response.json({ error: "Select a valid date range" }, { status: 400 });

  const scheduleChanged = current.platform !== payload.platform
    || current.room !== payload.room
    || current.checkinDate !== payload.checkinDate
    || current.checkoutDate !== payload.checkoutDate;
  if (!scheduleChanged) {
    if (current.guestName === guestName) return Response.json({ booking: current });
    await db.update(bookings).set({ guestName, updatedAt: now }).where(eq(bookings.id, id));
    const updated = { ...current, guestName, updatedAt: now };
    await db.insert(auditLog).values({
      id: crypto.randomUUID(), bookingId: id, eventType: "Edited",
      summary: `${bookingLabel(current)} was renamed to ${bookingLabel(updated)}.`, createdAt: now,
    });
    return Response.json({ booking: updated });
  }

  const conflicts = (await db.select().from(bookings).where(and(eq(bookings.status, "Active"), eq(bookings.room, payload.room!),))).filter(
    (item) => item.id !== id && item.checkinDate < payload.checkoutDate! && item.checkoutDate > payload.checkinDate!,
  );
  if (conflicts.length && !payload.forceReplace) return Response.json({ error: "The changed dates conflict with another booking.", conflicts }, { status: 409 });

  const newId = crypto.randomUUID();
  const next = { id: newId, guestName, platform: payload.platform!, room: payload.room!, checkinDate: payload.checkinDate!, checkoutDate: payload.checkoutDate!, status: "Active", createdAt: now, updatedAt: now };
  const toReplace = [current, ...conflicts];
  let currentCompletedPlatforms: string[] = [];
  for (const old of toReplace) {
    const completedAvailability = await db
      .select()
      .from(actionables)
      .where(and(eq(actionables.bookingId, old.id), eq(actionables.status, "Complete"), inArray(actionables.actionType, ["Block", "Update"])));
    if (old.id === current.id) currentCompletedPlatforms = completedAvailability.map((item) => item.platform);
    await db.update(actionables).set({ status: "Superseded" }).where(and(eq(actionables.bookingId, old.id), eq(actionables.status, "Pending")));
    await db.update(bookings).set({ status: "Replaced", replacedById: newId, updatedAt: now }).where(eq(bookings.id, old.id));
    if (old.id !== current.id) {
      const platformsToRelease = releasePlatforms(old.platform, completedAvailability.map((item) => item.platform));
      for (const releasePlatform of platformsToRelease) {
        await db.insert(actionables).values({
          id: crypto.randomUUID(), bookingId: old.id, platform: releasePlatform, actionType: "Unblock",
          note: `Unblock ${old.room} on ${releasePlatform} for ${formatDate(old.checkinDate)} to ${formatDate(old.checkoutDate)}. This booking was replaced by ${next.guestName}.`, status: "Pending", createdAt: now,
        });
      }
    } else if (old.platform !== next.platform && completedAvailability.some((item) => item.platform === next.platform)) {
      await db.insert(actionables).values({
        id: crypto.randomUUID(), bookingId: old.id, platform: next.platform, actionType: "Unblock",
        note: `Unblock ${old.room} on ${next.platform} for ${formatDate(old.checkinDate)} to ${formatDate(old.checkoutDate)}. This platform is now the booking source.`, status: "Pending", createdAt: now,
      });
    }
    await db.insert(auditLog).values({ id: crypto.randomUUID(), bookingId: old.id, eventType: "Replaced", summary: `${bookingLabel(old)} was replaced by ${bookingLabel(next)}.`, createdAt: now });
  }
  await db.insert(bookings).values(next);
  for (const target of targetPlatforms(next.platform)) {
    const actionType = editedActionType(target, current.platform, currentCompletedPlatforms);
    const note = actionType === "Update"
      ? `Update ${next.room} on ${target} for ${formatDate(next.checkinDate)} to ${formatDate(next.checkoutDate)}. Previous stay: Room ${current.room}, ${formatDate(current.checkinDate)} to ${formatDate(current.checkoutDate)}.`
      : `Block ${next.room} on ${target} for ${formatDate(next.checkinDate)} to ${formatDate(next.checkoutDate)}.`;
    await db.insert(actionables).values({ id: crypto.randomUUID(), bookingId: newId, platform: target, actionType, note, status: "Pending", createdAt: now });
  }
  await db.insert(auditLog).values({ id: crypto.randomUUID(), bookingId: newId, eventType: "Created", summary: `${bookingLabel(next)} is now active.`, createdAt: now });
  return Response.json({ booking: next }, { status: 201 });
}
