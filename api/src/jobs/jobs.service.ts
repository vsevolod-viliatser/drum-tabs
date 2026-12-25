import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import { Subject } from 'rxjs';
import { DB, type Db } from '../db/db.js';
import { jobs, type Job, type JobStatus } from '../db/schema.js';
import { RabbitService } from '../rabbit/rabbit.service.js';
import { EVENTS_QUEUE } from '../rabbit/topology.js';
import { StorageService } from '../storage/storage.service.js';
import { buildTab, type Transcription } from '../tab/tab.js';

export const PIPELINE_VERSION = 7; // 2: steady beats, open hi-hats; 3: flams, steadier hi-hats; 5: triplets and 1/32 rolls; 6: more toms, floor tom; 7: beats through polyrhythms, even bars
const STALE_AFTER_MS = 10 * 60_000;
const REAPER_EVERY_MS = 60_000;
const MAX_REPUBLISH = 3;

type Stage = 'download' | 'separate' | 'transcribe';
type ActiveStatus = Extract<JobStatus, 'downloading' | 'separating' | 'transcribing'>;
const ACTIVE: ActiveStatus[] = ['downloading', 'separating', 'transcribing'];
const STATUS_OF: Record<Stage, ActiveStatus> = { download: 'downloading', separate: 'separating', transcribe: 'transcribing' };
const STAGE_OF: Record<ActiveStatus, Stage> = { downloading: 'download', separating: 'separate', transcribing: 'transcribe' };

export const isTerminal = (s: JobStatus) => s === 'done' || s === 'failed';

/** The command that drives a job in its current status. Used by both the happy path and the reaper. */
function commandFor(job: Job): [string, object] {
  switch (job.status) {
    case 'downloading':
      return ['download.requested', { jobId: job.id, url: job.sourceUrl }];
    case 'separating':
      return ['separate.requested', { jobId: job.id, audioKey: job.audioKey }];
    case 'transcribing':
      return ['transcribe.requested', { jobId: job.id, audioKey: job.audioKey, stemKey: job.stemKey }];
    default:
      throw new Error(`no command for status ${job.status}`);
  }
}

export type CreateResult = { job: Job; created: boolean };

@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Jobs');
  readonly updates$ = new Subject<Job>();
  private reaper?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly rabbit: RabbitService,
    private readonly storage: StorageService,
  ) {}

  async onModuleInit() {
    await this.rabbit.consume(EVENTS_QUEUE, (key, body) => this.handleEvent(key, body));
    this.reaper = setInterval(() => this.reap().catch((e) => this.log.error(`reaper: ${e.message}`)), REAPER_EVERY_MS);
  }

  onModuleDestroy() {
    clearInterval(this.reaper);
  }

  get(id: string): Promise<Job | undefined> {
    return this.db.query.jobs.findFirst({ where: eq(jobs.id, id) });
  }

  async create(videoId: string): Promise<CreateResult> {
    const findActive = () =>
      this.db.query.jobs.findFirst({
        where: and(eq(jobs.videoId, videoId), eq(jobs.pipelineVersion, PIPELINE_VERSION), sql`${jobs.status} <> 'failed'`),
      });
    const existing = await findActive();
    if (existing) return { job: existing, created: false };

    const [job] = await this.db
      .insert(jobs)
      .values({
        videoId,
        sourceUrl: `https://www.youtube.com/watch?v=${videoId}`, // normalized: no playlists, no timestamps
        pipelineVersion: PIPELINE_VERSION,
        status: 'downloading',
      })
      .onConflictDoNothing()
      .returning();
    // lost the race on jobs_active_video_uq: look again. The winner may have failed by now, then this call starts a new job
    if (!job) return this.create(videoId);

    // not awaited: with the broker down the message waits in memory until it reconnects, and the request must not hang.
    // If the api dies before that, the reaper re-sends it once the job goes stale.
    this.drive(job).catch((e) => this.log.error(`jobId=${job.id} publish failed: ${e.message}`));
    return { job, created: true };
  }

  /** Conditional transition: only applies if the job is still in `from`. Duplicate/late events become no-ops. */
  private async transition(id: string, from: JobStatus, patch: Partial<Job>): Promise<Job | undefined> {
    const [job] = await this.db
      .update(jobs)
      .set(patch)
      .where(and(eq(jobs.id, id), eq(jobs.status, from)))
      .returning();
    if (job) this.updates$.next(job);
    return job;
  }

  private async drive(job: Job) {
    const [key, body] = commandFor(job);
    await this.rabbit.publish(key, body);
    this.log.log(`jobId=${job.id} -> ${key}`);
  }

  async handleEvent(routingKey: string, body: Record<string, unknown>) {
    const [stage, kind] = routingKey.split('.') as [Stage, 'completed' | 'failed'];
    const id = String(body.jobId);
    this.log.log(`jobId=${id} <- ${routingKey}`);

    if (kind === 'failed') {
      await this.transition(id, STATUS_OF[stage], { status: 'failed', failedStage: stage, error: String(body.error) });
      return;
    }

    let next: Job | undefined;
    if (stage === 'download') {
      next = await this.transition(id, 'downloading', {
        status: 'separating',
        title: String(body.title),
        audioKey: String(body.audioKey),
        republishCount: 0,
      });
    } else if (stage === 'separate') {
      next = await this.transition(id, 'separating', { status: 'transcribing', stemKey: String(body.stemKey), republishCount: 0 });
    } else {
      const job = await this.get(id);
      if (job?.status !== 'transcribing') return; // duplicate or late event
      const transcription = await this.storage.getJson<Transcription>(String(body.resultKey));
      const { text, bpm } = buildTab(transcription, job.title ?? job.sourceUrl);
      await this.transition(id, 'transcribing', { status: 'done', tab: text, bpm, transcription });
      return;
    }
    if (next) await this.drive(next);
  }

  /** Backstop for lost publishes and dead workers: re-send the current stage's command (workers are idempotent). */
  async reap() {
    const stale = await this.db.query.jobs.findMany({
      where: and(inArray(jobs.status, ACTIVE), lt(jobs.updatedAt, new Date(Date.now() - STALE_AFTER_MS))),
    });
    for (const job of stale) {
      // optimistic claim on (status, republishCount) so two api replicas don't both re-drive the same job.
      // Not on updatedAt: Postgres keeps microseconds, a JS Date only milliseconds, so equality would never match.
      const claim = and(eq(jobs.id, job.id), eq(jobs.status, job.status), eq(jobs.republishCount, job.republishCount));
      if (job.republishCount >= MAX_REPUBLISH) {
        const [failed] = await this.db
          .update(jobs)
          .set({ status: 'failed', failedStage: STAGE_OF[job.status as ActiveStatus], error: 'timed out' })
          .where(claim)
          .returning();
        if (failed) this.updates$.next(failed);
        continue;
      }
      const [claimed] = await this.db
        .update(jobs)
        .set({ republishCount: job.republishCount + 1 })
        .where(claim)
        .returning();
      if (claimed) {
        this.log.warn(`jobId=${job.id} stale in ${job.status}, re-driving (${claimed.republishCount}/${MAX_REPUBLISH})`);
        await this.drive(claimed);
      }
    }
  }
}
