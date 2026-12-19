CREATE TABLE "app_meta" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"action" text NOT NULL,
	"details" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"message_id" uuid NOT NULL,
	"idx" integer NOT NULL,
	"fields" jsonb NOT NULL,
	"ai_fields" jsonb,
	"interpreter" text NOT NULL,
	"corrected" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inspections" (
	"ref" text PRIMARY KEY NOT NULL,
	"room" integer NOT NULL,
	"inspected_at" timestamp with time zone NOT NULL,
	"disposition" text NOT NULL,
	"source" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "kit_receipts" (
	"ref" text PRIMARY KEY NOT NULL,
	"room" integer NOT NULL,
	"receiver" text NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"source" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"seq" bigserial NOT NULL,
	"fingerprint" text NOT NULL,
	"batch_id" uuid,
	"event_at" timestamp with time zone NOT NULL,
	"author_name" text NOT NULL,
	"author_role" text,
	"body" text NOT NULL,
	"raw" text NOT NULL,
	"is_seed" boolean DEFAULT false NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"room" integer PRIMARY KEY NOT NULL,
	"floor" integer NOT NULL,
	"client_scope" text NOT NULL,
	"source" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_message_id_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."messages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "events_message_idx_uq" ON "events" USING btree ("message_id","idx");--> statement-breakpoint
CREATE INDEX "inspections_room_idx" ON "inspections" USING btree ("room");--> statement-breakpoint
CREATE INDEX "kit_receipts_room_idx" ON "kit_receipts" USING btree ("room");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_fingerprint_uq" ON "messages" USING btree ("fingerprint");--> statement-breakpoint
CREATE INDEX "messages_event_at_idx" ON "messages" USING btree ("event_at");