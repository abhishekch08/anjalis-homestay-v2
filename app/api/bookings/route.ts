import { and, asc, desc, eq, gt, inArray, lt } from "drizzle-orm";
import { getDb } from "../../../db";
import { ensureDatabase } from "../../../db/ensure";
import { actionables, auditLog, bookings } from "../../../db/schema";
import { bookingLabel, formatDate, PLATFORMS, releasePlatforms, ROOMS, targetPlatforms, validIsoDate } from "../../../lib/domain";
import { requireApiAuth } from "../../../lib/auth";
import { readJsonObject, rejectUnsafeMutation } from "../../../lib/http";

type BookingInput = {
  guestName?: string;
  platform?: string;
  room?: string;
  checkinDate?: string;
  checkoutDate?: string;
  forceReplace?: boolean;
};

function validate(payload: BookingInput) {
  const guestName = payload.guestName?.trim() ?? "";
  if (!guestName) return "Guest name is required";
  if (guestName.length > 80 || /[\u0000-\u001f\u007f]/.test(guestName)) return "Guest name must be 80 characters or fewer";
  if (!PLATFORMS.includes(payload.platform as never)) return "Select a valid platform";
  if (!ROOMS.includes(payload.room as never)) return "Select a valid room";
  if (!validIsoDate(payload.checkinDate ?? "") || !validIsoDate(payload.checkoutDate ?? "")) return "Select valid dates";
  if ((payload.checkoutDate ?? "") <= (payload.checkinDate ?? "")) return "Checkout must be after check-in";
  return null;
}

export async function GET(request: Request) {
  const unauthorized = await requireApiAuth(request);
  if (unauthorized) return unauthorized;
  try {
    await ensureDatabase();
    const db = getDb();
    const [bookingRows, actionRows, historyRows] = await Promise.all([
      db.select().from(bookings).orderBy(asc(bookings.checkinDate), asc(bookings.room)),
      db.select().from(actionables).orderBy(desc(actionables.createdAt)),
      db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(250),
    ]);
    return Response.json({ bookings: bookingRows, actionables: actionRows, history: historyRows });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "The booking database could not be opened. Please refresh once." }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const unsafe = rejectUnsafeMutation(request, true);
  if (unsafe) return unsafe;
  const unauthorized = await requireApiAuth(request);
  if (unauthorized) return unauthorized;
  const payload = await readJsonObject<BookingInput>(request);
  if (!payload) return Response.json({ error: "Invalid JSON request" }, { status: 400 });
  const error = validate(payload);
  if (error) return Response.json({ error }, { status: 400 });

  const guestName = payload.guestName!.trim();
  const platform = payload.platform!;
  const room = payload.room!;
  const checkinDate = payload.checkinDate!;
  const checkoutDate = payload.checkoutDate!;
  await ensureDatabase();
  const db = getDb();
  const conflicts = await db
    .select()
    .from(bookings)
    .where(and(eq(bookings.status, "Active"), eq(bookings.room, room), lt(bookings.checkinDate, checkoutDate), gt(bookings.checkoutDate, checkinDate)));

  if (conflicts.length && !payload.forceReplace) {
    return Response.json(
      { error: "This room already has an active booking in the selected dates.", conflicts },
      { status: 409 },
    );
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const newBooking = { id, guestName, platform, room, checkinDate, checkoutDate, status: "Active", createdAt: now, updatedAt: now };

  for (const conflict of conflicts) {
    const completedAvailability = await db
      .select()
      .from(actionables)
      .where(and(eq(actionables.bookingId, conflict.id), eq(actionables.status, "Complete"), inArray(actionables.actionType, ["Block", "Update"])));
    const platformsToRelease = releasePlatforms(conflict.platform, completedAvailability.map((item) => item.platform));
    await db.update(actionables).set({ status: "Superseded" }).where(and(eq(actionables.bookingId, conflict.id), eq(actionables.status, "Pending")));
    await db.update(bookings).set({ status: "Replaced", replacedById: id, updatedAt: now }).where(eq(bookings.id, conflict.id));
    for (const releasePlatform of platformsToRelease) {
      await db.insert(actionables).values({
        id: crypto.randomUUID(),
        bookingId: conflict.id,
        platform: releasePlatform,
        actionType: "Unblock",
        note: `Unblock ${conflict.room} on ${releasePlatform} for ${formatDate(conflict.checkinDate)} to ${formatDate(conflict.checkoutDate)}. This booking was replaced by ${guestName}.`,
        status: "Pending",
        createdAt: now,
      });
    }
    await db.insert(auditLog).values({
      id: crypto.randomUUID(),
      bookingId: conflict.id,
      eventType: "Replaced",
      summary: `${bookingLabel(conflict)} was replaced by ${bookingLabel(newBooking)}.`,
      createdAt: now,
    });
  }

  await db.insert(bookings).values(newBooking);
  const createdActionables = targetPlatforms(platform).map((target) => ({
      id: crypto.randomUUID(),
      bookingId: id,
      platform: target,
      actionType: "Block",
      note: `Block ${room} on ${target} for ${formatDate(checkinDate)} to ${formatDate(checkoutDate)}.`,
      status: "Pending",
      createdAt: now,
  }));
  for (const actionable of createdActionables) {
    await db.insert(actionables).values(actionable);
  }
  const history = {
    id: crypto.randomUUID(),
    bookingId: id,
    eventType: "Created",
    summary: `${bookingLabel(newBooking)} was added.`,
    createdAt: now,
  };
  await db.insert(auditLog).values(history);

  return Response.json({ booking: newBooking, actionables: createdActionables, history }, { status: 201 });
}
