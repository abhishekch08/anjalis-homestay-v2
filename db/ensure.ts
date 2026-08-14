import { getRuntimeEnv } from "../lib/runtime-env";

export async function ensureDatabase() {
  const d1 = getRuntimeEnv().DB;
  if (!d1) throw new Error("Booking database is unavailable");
  await d1.batch([
    d1.prepare(`CREATE TABLE IF NOT EXISTS bookings (
      id TEXT PRIMARY KEY NOT NULL,
      guest_name TEXT NOT NULL,
      platform TEXT NOT NULL,
      room TEXT NOT NULL,
      checkin_date TEXT NOT NULL,
      checkout_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Active',
      replaced_by_id TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS actionables (
      id TEXT PRIMARY KEY NOT NULL,
      booking_id TEXT NOT NULL,
      platform TEXT NOT NULL,
      action_type TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'Pending',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      completed_at TEXT
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS audit_log (
      id TEXT PRIMARY KEY NOT NULL,
      booking_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare(`CREATE TABLE IF NOT EXISTS login_attempts (
      client_key TEXT PRIMARY KEY NOT NULL,
      failure_count INTEGER NOT NULL DEFAULT 0,
      first_failed_at TEXT NOT NULL,
      blocked_until TEXT,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`),
    d1.prepare("CREATE INDEX IF NOT EXISTS bookings_room_dates_idx ON bookings (room, checkin_date, checkout_date, status)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS actionables_booking_status_idx ON actionables (booking_id, status)"),
    d1.prepare("CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log (created_at)"),
  ]);
}
