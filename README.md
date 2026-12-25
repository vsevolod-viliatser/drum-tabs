# Drum Tabs

Paste a YouTube link, get the drum part as a tab.

![Drum Tabs: Tame Impala, The Less I Know The Better](docs/img/screenshot.png)

```
Tame Impala - The Less I Know The Better (Audio)
Tempo: ~115 BPM

Bar 5
CY|----------------|----------------|----------------|----------------|
HH|x-x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|x-x-x-x-x-x-x-x-|
TT|----------------|----------------|----------------|----------------|
SD|----o-------o---|----o-------o---|----o-------o---|----o-------o---|
BD|o-------o-------|o-------o-------|o-------o-------|o-------o-------|
```

A 4-minute song takes about a minute on a laptop CPU, so the work runs as an async pipeline: a NestJS api orchestrates Python ML workers over RabbitMQ.

## Run it

```bash
docker compose up --build
open http://localhost:8080
```

Needs Docker with about 8 GB of RAM for the containers (Demucs is the heavy one). The first song is slower: the model weights download into the `models` volume on first use.

| What | Where |
|---|---|
| App | http://localhost:8080 |
| RabbitMQ management | http://localhost:15672 (drumtabs / drumtabs) |
| S3 console | http://localhost:9001 (drumtabs / drumtabs-secret) |

Smoke test against the running stack: `scripts/smoke.sh [youtube_url]`. Unit tests: `npm test` in `api/` and `web/`.

## How it works

```mermaid
flowchart LR
  web[React] -- POST /api/jobs --> api[NestJS api]
  api -- SSE progress --> web
  api <--> pg[(Postgres<br/>job state)]
  api -- "*.requested" --> mq{{RabbitMQ}}
  mq -- "*.completed / *.failed" --> api
  mq --> dl[downloader<br/>yt-dlp]
  mq --> sep[separator<br/>Demucs]
  mq --> tr[transcriber<br/>ADTOF + beat-this]
  dl & sep & tr <--> s3[(S3<br/>audio, stems)]
```

1. **downloader** fetches the audio with yt-dlp.
2. **separator** isolates the drum stem with Demucs (`htdemucs`).
3. **transcriber** detects hits on the stem with ADTOF (kick, snare, toms, hi-hat, cymbals) and beats/downbeats on the full mix with beat-this. It then keeps the beats on one tempo level and marks open hi-hats.
4. **api** places hits between the tracked beats, splitting each beat into sixteenths, triplets or 1/32, and renders the tab.

### Design decisions

- **Services split by load profile, not by noun.** Downloading is network-bound, separation is heavy CPU, transcription is light CPU. Each scales on its own (`docker compose up --scale separator=2`) and has `prefetch=1`, so a busy worker never sits on a second song.
- **Orchestration, not choreography.** Workers are dumb: command in, event out. They don't know which step comes next. The api owns the per-job state machine in Postgres (`downloading → separating → transcribing → done | failed`), so the whole flow reads in one place. Postgres is the source of truth; the broker is transport.
- **Claim-check.** Audio never goes through the broker. Workers write to S3 under `jobs/{jobId}/…` and pass object keys. Objects expire after a day via a bucket lifecycle rule; the tab and the raw transcription stay in Postgres.
- **The api owns the infrastructure contract.** It declares the RabbitMQ topology and the bucket at boot. Workers only wait for their queue to exist, so queue arguments live in one file (`api/src/rabbit/topology.ts`).

### Reliability

| Failure | What happens |
|---|---|
| Worker crashes mid-song | Message is unacked, so RabbitMQ redelivers it. Workers are idempotent: an output that already exists is not recomputed. |
| Transient error (network, 5xx) | Retried with backoff through TTL queues `jobs.retry.{5s,30s,120s}` that dead-letter back to the main exchange with the original routing key. One queue per delay avoids per-message-TTL head-of-line blocking. |
| Permanent error (unavailable or private video, song over 10 min) | No retry: `*.failed` event, job → `failed`, message parked in `<queue>.dlq` for inspection. |
| Duplicate or late event | State transitions are conditional (`UPDATE … WHERE status = <expected>`), so a replayed event is a no-op. |
| A publish lost between DB write and broker | A reaper re-sends the current stage's command for jobs stuck over 10 minutes (3 tries, then `failed`). Safe because workers are idempotent. |
| RabbitMQ is down when a link is pasted | The request still returns at once. The command waits in the api's memory and goes out on reconnect; if the api dies too, the reaper sends it. |
| Api restarts while a page is open | The page reconnects to the SSE stream, whose first message is the current state, so progress carries on. |
| Same link pasted twice | A partial unique index on `(video_id, pipeline_version) WHERE status <> 'failed'` collapses concurrent requests into one job; a finished song is returned from cache. |
| Long CPU job vs broker heartbeats | Handlers run off the pika I/O thread, which keeps answering heartbeats. |

### Things found along the way

- **Tempo-relative grid.** Hits are placed by their position between tracked beats, not on a fixed-BPM grid, so a live drummer who drifts stays aligned. Bars are built as groups of 4 beats, with the downbeat tracker only voting on the phase. Trusting every detected downbeat produced 2- and 6-beat bars on *In Bloom*.
- **Drum stem vs full mix.** Transcribing the full mix found 2× more toms on *The Less I Know the Better*: the bass synth leaks in. Running Demucs first is worth its cost.
- **oneDNN on Linux arm64.** ADTOF took 90 s per song in Docker versus 2 s natively. A profile showed ~18k tiny GRU matmuls with ~400 µs of oneDNN overhead each. Disabling oneDNN in the transcriber makes it 2 s. Demucs is the opposite (55 s with oneDNN, 94 s without), so the flag is set per process.

Stage 0 notes and the raw spike: [`spike/results/README.md`](spike/results/README.md). Design doc: [`docs/superpowers/specs`](docs/superpowers/specs).

## Layout

```
api/       NestJS: HTTP + SSE, job state machine, RabbitMQ topology, tab rendering (+ unit tests)
workers/   Python: downloader, separator, transcriber (two images: slim and ML)
web/       React + Vite, served by nginx with /api proxied
spike/     Stage 0 throwaway quality spike and its results
```

## Limits

- 4/4 only. Each beat is split into sixteenths, triplets or 1/32 by the timing of its hits. ADTOF has one class for all cymbals (crash and ride together).
- Open hi-hats are judged by how long each hit rings, so loose, half-open playing can flip between `x` and `o`.
- YouTube changes often break yt-dlp. From cloud IPs it is frequently blocked.
- Personal, educational project. Audio is stored temporarily and never served back.

## Licenses

Code: MIT. Models are downloaded at runtime and not redistributed: [ADTOF](https://github.com/MZehren/ADTOF) weights via [ADTOF-pytorch](https://github.com/xavriley/ADTOF-pytorch) (CC BY-NC-SA 4.0, non-commercial), [Demucs](https://github.com/facebookresearch/demucs) (MIT), [beat-this](https://github.com/CPJKU/beat_this) (MIT).
