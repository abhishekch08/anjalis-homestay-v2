import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const bookings = sqliteTable(
  "bookings",
  {
    id: text("id").primaryKey(),
    guestName: text("guest_name").notNull(),
    platform: text("platform").notNull(),
    room: text("room").notNull(),
    checkinDate: text("checkin_date").notNull(),
    checkoutDate: text("checkout_date").notNull(),
    status: text("status").notNull().default("Active"),
    replacedById: text("replaced_by_id"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("bookings_room_dates_idx").on(table.room, table.checkinDate, table.checkoutDate, table.status)],
);

export const actionables = sqliteTable(
  "actionables",
  {
    id: text("id").primaryKey(),
    bookingId: text("booking_id").notNull(),
    platform: text("platform").notNull(),
    actionType: text("action_type").notNull(),
    note: text("note").notNull().default(""),
    status: text("status").notNull().default("Pending"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    completedAt: text("completed_at"),
  },
  (table) => [index("actionables_booking_status_idx").on(table.bookingId, table.status)],
);

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: text("id").primaryKey(),
    bookingId: text("booking_id").notNull(),
    eventType: text("event_type").notNull(),
    summary: text("summary").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [index("audit_log_created_idx").on(table.createdAt)],
);

export const loginAttempts = sqliteTable("login_attempts", {
  clientKey: text("client_key").primaryKey(),
  failureCount: integer("failure_count").notNull().default(0),
  firstFailedAt: text("first_failed_at").notNull(),
  blockedUntil: text("blocked_until"),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});
