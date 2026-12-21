CREATE TABLE IF NOT EXISTS `workspaces` (
	`owner` text PRIMARY KEY NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`data` text NOT NULL
);
CREATE TABLE IF NOT EXISTS `operations` (
	`id` text PRIMARY KEY NOT NULL,
	`stamp` integer NOT NULL,
	`operation` text NOT NULL,
	`result` text NOT NULL,
	`elapsed_ms` integer NOT NULL
);
