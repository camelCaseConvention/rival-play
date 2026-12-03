CREATE TABLE `cs103_accounts` (
	`id` text PRIMARY KEY NOT NULL,
	`username` text NOT NULL,
	`username_key` text NOT NULL,
	`created_at` integer NOT NULL,
	`xp` integer DEFAULT 0 NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`correct` integer DEFAULT 0 NOT NULL,
	`unique_answered` integer DEFAULT 0 NOT NULL,
	`first_correct` integer DEFAULT 0 NOT NULL,
	`pvp_wins` integer DEFAULT 0 NOT NULL,
	`pvp_matches` integer DEFAULT 0 NOT NULL,
	`pvp_points` integer DEFAULT 0 NOT NULL,
	`theme` text DEFAULT 'mint' NOT NULL,
	`title` text DEFAULT 'Curious mind' NOT NULL,
	FOREIGN KEY (`id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `cs103_accounts_username_key_unique` ON `cs103_accounts` (`username_key`);--> statement-breakpoint
CREATE TABLE `cs103_daily_progress` (
	`user_id` text NOT NULL,
	`day` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`correct` integer DEFAULT 0 NOT NULL,
	`fresh_correct` integer DEFAULT 0 NOT NULL,
	`review_correct` integer DEFAULT 0 NOT NULL,
	`first_ten_correct` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`user_id`, `day`),
	FOREIGN KEY (`user_id`) REFERENCES `cs103_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cs103_practice_attempts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`question_id` text NOT NULL,
	`created_at` integer NOT NULL,
	`answered_at` integer,
	`answer` integer,
	`correct` integer,
	`reward` integer DEFAULT 0 NOT NULL,
	`fresh` integer DEFAULT 0 NOT NULL,
	`claim` text,
	FOREIGN KEY (`user_id`) REFERENCES `cs103_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cs103_practice_user_time` ON `cs103_practice_attempts` (`user_id`,`answered_at`);--> statement-breakpoint
CREATE TABLE `cs103_question_progress` (
	`user_id` text NOT NULL,
	`question_id` text NOT NULL,
	`topic` text NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`correct` integer DEFAULT 0 NOT NULL,
	`first_correct` integer NOT NULL,
	`last_at` integer NOT NULL,
	`due_at` integer NOT NULL,
	`success_days` integer DEFAULT 0 NOT NULL,
	`last_success_day` text,
	`last_reward_at` integer DEFAULT 0 NOT NULL,
	`last_correct` integer NOT NULL,
	PRIMARY KEY(`user_id`, `question_id`),
	FOREIGN KEY (`user_id`) REFERENCES `cs103_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `cs103_progress_due` ON `cs103_question_progress` (`user_id`,`due_at`);--> statement-breakpoint
CREATE TABLE `cs103_rewards` (
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`scope` text NOT NULL,
	`claim` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `kind`, `scope`),
	FOREIGN KEY (`user_id`) REFERENCES `cs103_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cs103_room_answers` (
	`room` text NOT NULL,
	`seq` integer NOT NULL,
	`user_id` text NOT NULL,
	`question_id` text NOT NULL,
	`answer` integer NOT NULL,
	`correct` integer NOT NULL,
	`elapsed` integer NOT NULL,
	`boost` integer NOT NULL,
	`points` integer NOT NULL,
	`claim` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`room`, `seq`, `user_id`),
	FOREIGN KEY (`room`) REFERENCES `cs103_rooms`(`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `cs103_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cs103_room_players` (
	`room` text NOT NULL,
	`user_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	`boost_used` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`room`, `user_id`),
	FOREIGN KEY (`room`) REFERENCES `cs103_rooms`(`code`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`user_id`) REFERENCES `cs103_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cs103_rooms` (
	`code` text PRIMARY KEY NOT NULL,
	`host_id` text NOT NULL,
	`config` text NOT NULL,
	`state` text NOT NULL,
	`version` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`host_id`) REFERENCES `cs103_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
