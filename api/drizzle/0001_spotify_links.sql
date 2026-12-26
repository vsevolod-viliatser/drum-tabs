DROP INDEX "jobs_active_video_uq";--> statement-breakpoint
ALTER TABLE "jobs" ALTER COLUMN "video_id" DROP NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_active_source_uq" ON "jobs" USING btree ("source_url","pipeline_version") WHERE status <> 'failed';