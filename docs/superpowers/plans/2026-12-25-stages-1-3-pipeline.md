# Stages 1–3: Pipeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** `docker compose up` → open the web page, paste a YouTube link, watch the steps, get a drum tab.

**Architecture:** NestJS `api` orchestrates a per-job state machine in Postgres and talks to three Python workers over RabbitMQ (command in → event out). Audio travels through MinIO (claim-check); only object keys go through the broker. React page gets progress via SSE.

**Tech Stack:** NestJS 11 + Drizzle + amqp-connection-manager + minio (Node); Python 3.12 + pika + minio + yt-dlp / demucs / ADTOF-pytorch / beat-this; Postgres 17, RabbitMQ 4 (management), MinIO; React + Vite; Docker Compose.

**Spec:** `docs/superpowers/specs/2026-12-25-drum-tabs-design.md`. Stage 0 findings: `spike/results/README.md`.

## Deviations from the spec (decided while planning)

- **Stage 1 and 2 are merged.** The author asked to run all stages back-to-back with no review in between, so the single-worker step would be built only to be split an hour later. Workers are separate from the start; stage 1 = pipeline works end-to-end, stage 2 = reliability (retries, DLQ, reaper, dedupe), stage 3 = polish.
- **No `queued` / `rendering` statuses.** The job is created straight into `downloading`. Rendering is a synchronous pure function inside the `transcribe.completed` handler, so it is never an observable state.
- **Audio TTL is 1 day,** not hours: S3/MinIO lifecycle rules are day-granular.
- **The api owns the RabbitMQ topology** (declares it at boot). Workers only passively check that their queue exists, so declaration arguments live in one place.

## Global Constraints

- Songs over 600 s are rejected (permanent error, no retry).
- `PIPELINE_VERSION = 1` is part of the dedupe key.
- Object keys: `jobs/{jobId}/audio.wav`, `jobs/{jobId}/drums.wav`, `jobs/{jobId}/result.json`; bucket `drumtabs`, expire after 1 day.
- Tab rows top→bottom `CY HH TT SD BD`, `x` for CY/HH, `o` otherwise, 16 cells per 4/4 bar, 4 bars per line.
- Worker `prefetch = 1`.

## Messaging contract

Exchange `jobs` (topic). Commands → worker queues; events → `api.events` (bound `*.completed`, `*.failed`).

| Routing key | Body |
|---|---|
| `download.requested` → `downloader` | `{jobId, url}` |
| `download.completed` | `{jobId, audioKey, title, durationSec}` |
| `separate.requested` → `separator` | `{jobId, audioKey}` |
| `separate.completed` | `{jobId, stemKey}` |
| `transcribe.requested` → `transcriber` | `{jobId, audioKey, stemKey}` |
| `transcribe.completed` | `{jobId, resultKey}` — result.json = `{onsets: {CY,HH,TT,SD,BD: number[]}, beats: number[], downbeats: number[]}` |
| `<stage>.failed` | `{jobId, stage, error}` |

Retries: worker republishes to fanout exchange `jobs.retry.{5s,30s,120s}` (queue with TTL, dead-letters back to `jobs` with the original routing key), header `x-attempt`. After 3 attempts, or on a permanent error: publish `<stage>.failed`, then `nack(requeue=false)` → `<queue>.dlq` via `jobs.dead`.

## Review Focus

- Same link pasted twice quickly → one job (partial unique index on `(video_id, pipeline_version) WHERE status <> 'failed'`).
- Duplicate or late event (redelivery) → ignored by the conditional `UPDATE … WHERE status = expected`.
- Worker crash mid-job → message redelivered; worker skips work if output object already exists.
- api publish lost after DB update → reaper republishes the current stage command for jobs stale > 10 min (max 3, then `failed`).
- Onset a few ms before a beat → lands on that beat (cell rounding rolls over to next beat/bar), not dropped.

---

### Task 1: Stage 1: pipeline end-to-end
- [ ] `api/`: Nest app; `db` (Drizzle schema `jobs`, migrations run at boot), `rabbit` (topology + publish + consume), `storage` (MinIO read), `jobs` (controller: `POST /api/jobs`, `GET /api/jobs/:id`, `GET /api/jobs/:id/events` SSE, `GET /api/jobs/:id/tab.txt`; service: state machine), `tab` (pure `buildTab(result, title) → {text, bpm}`), `youtube` (pure `parseVideoId(url) → {ok, videoId} | {ok:false, error}`).
- [ ] TDD for `tab` and `parseVideoId` (Jest): 4/4 grouping from downbeat phase, pickup dropped, roll-over to next beat, two hits in one cell.
- [ ] `workers/`: `common.py` (connect, consume loop with heartbeat-safe thread, retry/DLQ, storage), `downloader.py`, `separator.py`, `transcriber.py`; two images: `Dockerfile.downloader` (slim + ffmpeg + deno), `Dockerfile.ml` (torch, demucs, adtof, beat-this, ffmpeg); model cache volume.
- [ ] `web/`: Vite React page, nginx with `/api` proxy (SSE unbuffered).
- [ ] `docker-compose.yml`: postgres, rabbitmq, minio + init (bucket + 1-day lifecycle), api, web, downloader, separator, transcriber.
- [ ] Verify: compose up, run In Bloom through the UI path (curl), tab matches stage 0. Commit.

### Task 2: Stage 2: reliability
- [ ] Retries with backoff + DLQ in workers (permanent vs transient classifier); `*.failed` handling in api.
- [ ] Idempotent workers (skip if output exists), conditional transitions, dedupe on POST, reaper.
- [ ] Verify: kill separator mid-job → job still finishes; private/invalid video → `failed` without retries; same URL twice → same jobId. Commit.

### Task 3: Stage 3: polish
- [ ] README (diagram, run instructions, requirements, model licences), error states in UI, `scripts/smoke.sh`.
- [ ] Verify: fresh `docker compose up --build` from clean volumes + smoke passes. Commit.
