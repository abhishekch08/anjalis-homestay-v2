CREATE INDEX `actionables_booking_status_idx` ON `actionables` (`booking_id`,`status`);--> statement-breakpoint
CREATE INDEX `audit_log_created_idx` ON `audit_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `bookings_room_dates_idx` ON `bookings` (`room`,`checkin_date`,`checkout_date`,`status`);