ALTER TABLE `printers` ADD `ignore_status` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `printers` ADD `ble_chunk_size` integer;--> statement-breakpoint
ALTER TABLE `printers` ADD `ble_chunk_delay_ms` integer;--> statement-breakpoint
ALTER TABLE `printers` ADD `copy_delay_ms` integer;