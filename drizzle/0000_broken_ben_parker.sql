CREATE TABLE `actionables` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`platform` text NOT NULL,
	`action_type` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'Pending' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`completed_at` text
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`event_type` text NOT NULL,
	`summary` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`guest_name` text NOT NULL,
	`platform` text NOT NULL,
	`room` text NOT NULL,
	`checkin_date` text NOT NULL,
	`checkout_date` text NOT NULL,
	`status` text DEFAULT 'Active' NOT NULL,
	`replaced_by_id` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
