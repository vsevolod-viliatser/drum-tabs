CREATE TYPE "public"."job_status" AS ENUM('downloading', 'separating', 'transcribing', 'done', 'failed');--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"video_id" text NOT NULL,
	"source_url" text NOT NULL,
	"pipeline_version" integer NOT NULL,
	"status" "job_status" NOT NULL,
	"title" text,
	"audio_key" text,
	"stem_key" text,
	"error" text,
	"failed_stage" text,
	"tab" text,
	"bpm" integer,
	"transcription" jsonb,
	"republish_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_active_video_uq" ON "jobs" USING btree ("video_id","pipeline_version") WHERE status <> 'failed';