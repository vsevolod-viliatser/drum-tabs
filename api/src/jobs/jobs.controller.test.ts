import type { Response } from 'express';
import { Subject } from 'rxjs';
import { expect, it, vi } from 'vitest';
import type { Job } from '../db/schema.js';
import { JobsController } from './jobs.controller.js';
import type { JobsService } from './jobs.service.js';

vi.mock('../config.js', () => ({ config: {} }));

const id = crypto.randomUUID();
const job = (status: Job['status']) => ({ id, status }) as Job;

it('a slow read of the job does not overwrite a newer live update', async () => {
  const updates$ = new Subject<Job>();
  let answer!: (j: Job) => void;
  const get = () => new Promise<Job>((resolve) => (answer = resolve));
  const controller = new JobsController({ updates$, get } as unknown as JobsService);
  const seen: string[] = [];
  const stream = await controller.events(id, { setHeader() {} } as unknown as Response);
  stream.subscribe((e) => seen.push((e.data as { status: string }).status));

  updates$.next(job('transcribing'));
  answer(job('separating'));
  await new Promise((r) => setTimeout(r));
  updates$.next(job('done'));
  expect(seen).toEqual(['transcribing', 'done']);
});
