import { BadRequestException, Body, Controller, Get, Header, NotFoundException, Param, Post, Res, Sse, type MessageEvent } from '@nestjs/common';
import type { Response } from 'express';
import { defer, filter, map, merge, Observable, takeUntil, takeWhile } from 'rxjs';
import { z } from 'zod';
import type { Job } from '../db/schema.js';
import { beatsFromBarOne } from '../tab/tab.js';
import { parseVideoId } from '../youtube/video-id.js';
import { isTerminal, JobsService } from './jobs.service.js';

const createBody = z.object({ url: z.string().max(500) });
const jobId = z.uuid();

const view = (j: Job) => ({
  id: j.id,
  status: j.status,
  title: j.title,
  videoId: j.videoId,
  bpm: j.bpm,
  tab: j.tab,
  beats: j.transcription && beatsFromBarOne(j.transcription),
  error: j.error,
  failedStage: j.failedStage,
  createdAt: j.createdAt,
});

@Controller('api/jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  private async find(id: string): Promise<Job> {
    const job = jobId.safeParse(id).success ? await this.jobs.get(id) : undefined;
    if (!job) throw new NotFoundException('job not found');
    return job;
  }

  @Post()
  async create(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const parsed = createBody.safeParse(body);
    if (!parsed.success) throw new BadRequestException('body must be {"url": string}');
    const video = parseVideoId(parsed.data.url);
    if (!video.ok) throw new BadRequestException(video.error);
    const { job, created } = await this.jobs.create(video.videoId);
    res.status(created ? 201 : 200);
    return view(job);
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    return view(await this.find(id));
  }

  @Get(':id/tab.txt')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  async tab(@Param('id') id: string, @Res({ passthrough: true }) res: Response) {
    const job = await this.find(id);
    if (!job.tab) throw new NotFoundException('tab not ready');
    res.setHeader('Content-Disposition', `attachment; filename="${job.videoId}.txt"`);
    return job.tab;
  }

  /** Current state first, then live updates; completes on done/failed. */
  @Sse(':id/events')
  async events(@Param('id') id: string, @Res({ passthrough: true }) res: Response): Promise<Observable<MessageEvent>> {
    res.setHeader('X-Accel-Buffering', 'no'); // nginx: don't buffer the stream
    const live = this.jobs.updates$.pipe(filter((j) => j.id === id));
    // read only once `live` is subscribed, so nothing slips in between; an update that overtakes the read replaces it
    const snapshot = defer(() => this.find(id)).pipe(takeUntil(live));
    return merge(live, snapshot).pipe(
      takeWhile((j) => !isTerminal(j.status), true),
      map((j) => ({ data: view(j) })),
    );
  }
}
