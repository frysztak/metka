CREATE TABLE `folders` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `label_sizes` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text,
	`label` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `labels` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`folder_id` text,
	`document` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`shape` text NOT NULL,
	`width` real NOT NULL,
	`height` real NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`last_printed_at` integer,
	FOREIGN KEY (`folder_id`) REFERENCES `folders`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `labels_updated_at_idx` ON `labels` (`updated_at`);--> statement-breakpoint
CREATE INDEX `labels_folder_id_idx` ON `labels` (`folder_id`,`updated_at`);--> statement-breakpoint
CREATE TABLE `printers` (
	`id` text PRIMARY KEY NOT NULL,
	`driver_id` text,
	`driver_config` text,
	`transport` text NOT NULL,
	`name` text NOT NULL,
	`device_name` text,
	`bluetooth_ids` text NOT NULL,
	`usb_vendor_id` integer,
	`usb_product_id` integer,
	`usb_serial_number` text,
	`roll` text,
	`density` integer,
	`speed` text,
	`offset_x_mm` real,
	`is_default` integer DEFAULT false NOT NULL,
	`created_at` integer NOT NULL,
	`last_connected_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `printers_default_idx` ON `printers` (`is_default`) WHERE "printers"."is_default" = 1;