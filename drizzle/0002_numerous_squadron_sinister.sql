CREATE TABLE `written_answers` (
	`room` text NOT NULL,
	`seq` integer NOT NULL,
	`user_id` text NOT NULL,
	`question_id` text NOT NULL,
	`text` text NOT NULL,
	`submitted_at` integer,
	`elapsed` integer NOT NULL,
	`earned_half_marks` integer,
	`base_points` integer DEFAULT 0 NOT NULL,
	`bonus_points` integer DEFAULT 0 NOT NULL,
	`total_points` integer DEFAULT 0 NOT NULL,
	`feedback` text,
	`summary` text,
	PRIMARY KEY(`room`, `seq`, `user_id`),
	FOREIGN KEY (`room`) REFERENCES `written_rooms`(`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `written_grading_usage` (
	`day` text PRIMARY KEY NOT NULL,
	`count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `written_match_rewards` (
	`room` text NOT NULL,
	`user_id` text NOT NULL,
	`claim` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`room`, `user_id`),
	FOREIGN KEY (`room`) REFERENCES `written_rooms`(`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `written_players` (
	`room` text NOT NULL,
	`user_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	`draft` text DEFAULT '' NOT NULL,
	`draft_seq` integer DEFAULT -1 NOT NULL,
	`draft_updated_at` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`room`, `user_id`),
	FOREIGN KEY (`room`) REFERENCES `written_rooms`(`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `written_profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`matches` integer DEFAULT 0 NOT NULL,
	`wins` integer DEFAULT 0 NOT NULL,
	`base_points` integer DEFAULT 0 NOT NULL,
	`bonus_points` integer DEFAULT 0 NOT NULL,
	`earned_half_marks` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `written_rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`host_id` text NOT NULL,
	`config` text NOT NULL,
	`state` text NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`grading_claim` text,
	`grading_lease` integer DEFAULT 0 NOT NULL,
	`grading_error` text,
	`grading_attempts` integer DEFAULT 0 NOT NULL,
	`grading_provider` text,
	FOREIGN KEY (`host_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
