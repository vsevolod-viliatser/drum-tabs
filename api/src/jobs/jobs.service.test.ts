import { PGlite } from '@electric-sql/pglite';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Db } from '../db/db.js';
import * as schema from '../db/schema.js';
import type { RabbitService } from '../rabbit/rabbit.service.js';
import type { StorageService } from '../storage/storage.service.js';
import { JobsService } from './jobs.service.js';

vi.mock('../config.js', () => ({ config: {} })); // nothing here connects to a real broker or S3

const { jobs } = schema;
// Postgres itself, compiled to run inside the test: the guarantees below live in SQL, so a mock would prove nothing
const pg = drizzle(new PGlite(), { schema });
const db = pg as unknown as Db;
const transcription = { onsets: { CY: [], HH: [], TT: [], SD: [], BD: [1] }, beats: [0, 1, 2, 3, 4], downbeats: [0] };

const publish = vi.fn<(key: string, body: object) => Promise<boolean>>();
const service = new JobsService(
  db,
  { publish } as unknown as RabbitService,
  { getJson: async () => transcription } as unknown as StorageService,
);

const youtube = { sourceUrl: 'https://www.youtube.com/watch?v=video', videoId: 'video' };
const spotify = { sourceUrl: 'https://open.spotify.com/track/track', videoId: null };

const sent = () => publish.mock.calls.map(([key]) => key);
const read = async (id: string) => (await service.get(id))!;
const start = async () => (await service.create(youtube)).job.id;
const downloaded = (jobId: string) => service.handleEvent('download.completed', { jobId, title: 'Song', audioKey: 'a', videoId: 'video' });
const separated = (jobId: string) => service.handleEvent('separate.completed', { jobId, stemKey: 's' });
const transcribed = (jobId: string) => service.handleEvent('transcribe.completed', { jobId, resultKey: 'r' });
const goStale = (id: string) => db.update(jobs).set({ updatedAt: new Date(Date.now() - 11 * 60_000) }).where(eq(jobs.id, id));

beforeAll(() => migrate(pg, { migrationsFolder: 'drizzle' }));
beforeEach(async () => {
  await db.delete(jobs);
  publish.mockReset().mockResolvedValue(true);
});

describe('a job', () => {
  it('goes through every stage, each one asking for the next', async () => {
    const id = await start();
    await downloaded(id);
    await separated(id);
    await transcribed(id);
    expect(sent()).toEqual(['download.requested', 'separate.requested', 'transcribe.requested']);
    expect(await read(id)).toMatchObject({ status: 'done', title: 'Song', bpm: 60 });
  });

  it('keeps the reason when a stage fails', async () => {
    const id = await start();
    await service.handleEvent('download.failed', { jobId: id, error: 'private video' });
    expect(await read(id)).toMatchObject({ status: 'failed', failedStage: 'download', error: 'private video' });
  });
});

describe('a Spotify link', () => {
  it('has no video until the worker finds one', async () => {
    const { job } = await service.create(spotify);
    expect(job.videoId).toBeNull();
    await downloaded(job.id);
    expect(await read(job.id)).toMatchObject({ status: 'separating', videoId: 'video' });
  });

  it('pasted twice before the video is known makes one job', async () => {
    const [a, b] = await Promise.all([service.create(spotify), service.create(spotify)]);
    expect(a.job.id).toBe(b.job.id);
  });
});

describe('events delivered more than once or too late', () => {
  it('a duplicate does not start the next stage again', async () => {
    const id = await start();
    await Promise.all([downloaded(id), downloaded(id)]);
    expect(sent()).toEqual(['download.requested', 'separate.requested']);
  });

  it('a late event does not move the job back', async () => {
    const id = await start();
    await downloaded(id);
    await separated(id);
    await downloaded(id);
    await service.handleEvent('download.failed', { jobId: id, error: 'late' });
    expect(await read(id)).toMatchObject({ status: 'transcribing', error: null });
    expect(sent()).toHaveLength(3);
  });
});

describe('the same link pasted again', () => {
  it('two requests at once make one job and one download', async () => {
    const [a, b] = await Promise.all([service.create(youtube), service.create(youtube)]);
    expect(a.job.id).toBe(b.job.id);
    expect([a.created, b.created].sort()).toEqual([false, true]);
    expect(sent()).toEqual(['download.requested']);
  });

  it('a failed job does not block a new try', async () => {
    const id = await start();
    await service.handleEvent('download.failed', { jobId: id, error: 'network' });
    expect(await service.create(youtube)).toMatchObject({ created: true });
  });
});

it('a request does not wait for a broker that is down', async () => {
  publish.mockReturnValue(new Promise(() => {}));
  expect(await service.create(youtube)).toMatchObject({ created: true });
});

describe('the reaper', () => {
  it('sends the command of the current stage again, only for stuck jobs', async () => {
    const id = await start();
    await downloaded(id);
    await service.reap();
    expect(sent()).toHaveLength(2);
    await goStale(id);
    await service.reap();
    expect(sent()).toEqual(['download.requested', 'separate.requested', 'separate.requested']);
  });

  it('gives up after three tries', async () => {
    const id = await start();
    for (let i = 0; i < 4; i++) {
      await goStale(id);
      await service.reap();
    }
    expect(sent()).toHaveLength(1 + 3);
    expect(await read(id)).toMatchObject({ status: 'failed', failedStage: 'download', error: 'timed out' });
  });

  it('two api replicas do not send the same command twice', async () => {
    const id = await start();
    await goStale(id);
    await Promise.all([service.reap(), service.reap()]);
    expect(sent()).toEqual(['download.requested', 'download.requested']);
  });
});
