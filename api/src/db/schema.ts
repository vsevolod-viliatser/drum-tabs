import { sql } from 'drizzle-orm';
import { integer, jsonb, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import type { Transcription } from '../tab/tab.js';

export const jobStatus = pgEnum('job_status', ['downloading', 'separating', 'transcribing', 'done', 'failed']);

export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    videoId: text('video_id'), // null for a Spotify link until the downloader finds the video
    sourceUrl: text('source_url').notNull(),
    pipelineVersion: integer('pipeline_version').notNull(),
    status: jobStatus('status').notNull(),
    title: text('title'),
    audioKey: text('audio_key'),
    stemKey: text('stem_key'),
    error: text('error'),
    failedStage: text('failed_stage'),
    tab: text('tab'),
    bpm: integer('bpm'),
    transcription: jsonb('transcription').$type<Transcription>(),
    republishCount: integer('republish_count').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  // one live job per link and pipeline version: concurrent POSTs of the same link collapse into one job
  (t) => [uniqueIndex('jobs_active_source_uq').on(t.sourceUrl, t.pipelineVersion).where(sql`status <> 'failed'`)],
);

export type Job = typeof jobs.$inferSelect;
export type JobStatus = Job['status'];
