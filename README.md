# Drum Tabs

[![CI](https://github.com/vsevolod-viliatser/drum-tabs/actions/workflows/ci.yml/badge.svg)](https://github.com/vsevolod-viliatser/drum-tabs/actions/workflows/ci.yml)

Paste a YouTube or Spotify link, get the drum part as a tab.

![The chorus of The Less I Know The Better, with the playhead moving along with the video](docs/img/screenshot.png)

**[Try the demo](https://vsevolod-viliatser.github.io/drum-tabs/)**: three songs transcribed ahead. The full pipeline runs locally, because YouTube often blocks downloads from cloud servers.

The red line follows the video. The same tab as text, to copy or download:

```
Tame Impala - The Less I Know The Better (Audio)
Tempo: ~115 BPM

Bar 37
CY|----------------|----------------|
HH|----------------|----------------|
TT|----------------|----------------|
SD|----o-------o---|----o-------o---|
FT|o---o---o-o-o-o-|o---o-o-o-o-o-o-|
BD|o-------o-------|o-------o-------|
  |1e&a2e&a3e&a4e&a|1e&a2e&a3e&a4e&a|
```

| Paste a link | Wait for the count-in |
|---|---|
| ![Start page](docs/img/start.png) | ![Progress shown as a drummer's count-in](docs/img/progress.png) |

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

On an Apple Silicon Mac run `scripts/separator-mac.sh` instead (needs `python3.12` and `ffmpeg`). Containers cannot use the Mac's GPU, so in Docker Demucs keeps most CPU cores busy for about 55 s per song. The script keeps the stack in Docker and runs only the separator natively, on the GPU: 11 to 18 s per song on an M4 Pro, with little CPU load.

Smoke test against the running stack: `scripts/smoke.sh [youtube_url]`. Unit tests: `npm test` in `api/` and `web/`; for the workers `docker compose run --rm --no-deps -v ./workers/tests:/app/tests transcriber python -m unittest discover tests`.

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
3. **transcriber** detects hits on the stem with ADTOF (kick, snare, toms, hi-hat, cymbals) and beats/downbeats on the full mix with beat-this. It then keeps the beats on one tempo level, marks open hi-hats and flams, and tells the floor tom from the others by pitch.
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
| Transient error (network, 5xx) | Retried with backoff through TTL queues `jobs.retry.{5s,30s}` that dead-letter back to the main exchange with the original routing key. One queue per delay avoids per-message-TTL head-of-line blocking. |
| Permanent error (unavailable or private video, song over 10 min, Spotify track not found on YouTube) | No retry: `*.failed` event, job → `failed`, message parked in `<queue>.dlq` for inspection. |
| Duplicate or late event | State transitions are conditional (`UPDATE … WHERE status = <expected>`), so a replayed event is a no-op. |
| A publish lost between DB write and broker | A reaper re-sends the current stage's command for jobs stuck over 10 minutes (3 tries, then `failed`). Safe because workers are idempotent. |
| RabbitMQ is down when a link is pasted | The request still returns at once. The command waits in the api's memory and goes out on reconnect; if the api dies too, the reaper sends it. |
| Api restarts while a page is open | The page reconnects to the SSE stream, whose first message is the current state, so progress carries on. |
| Same link pasted twice | A partial unique index on `(source_url, pipeline_version) WHERE status <> 'failed'` collapses concurrent requests into one job; a finished song is returned from cache. |
| Long CPU job vs broker heartbeats | Handlers run off the pika I/O thread, which keeps answering heartbeats. |

### How accurate it is

Checked against published transcriptions, in the places they cover:

| Song | Part | Found |
|---|---|---|
| *The Less I Know The Better*, choruses ([notation](https://www.sheetmusicdirect.com/se/ID_No/1620856/Product.aspx)) | Kick, snare | 32 of 32 each |
| | Floor tom | 94 of 112, 4 extra |
| *In Bloom*, verse ([lesson](https://thedrumninja.com/how-to-play-in-bloom-by-nirvana-on-drums/)) | Kick, snare | 39 of 40, 20 of 20 |
| | Hi-hat sixteenths | 88% |

The thresholds were tuned on these same two songs, so expect less on others.

### Things found along the way

- **Tempo-relative grid.** Hits are placed by their position between tracked beats, not on a fixed-BPM grid, so a live drummer who drifts stays aligned. Bars are built as groups of 4 beats, with the downbeat tracker only voting on the phase. Trusting every detected downbeat produced 2- and 6-beat bars on *In Bloom*.
- **Drum stem vs full mix.** Transcribing the full mix found 2× more toms on *The Less I Know the Better*: the bass synth leaks in. Running Demucs first is worth its cost.
- **A threshold instead of a second model.** The tom groove in *The Less I Know The Better* was mostly missing. A drum-kit separation model (DrumSep) heard it, at the cost of about 4 more minutes per song. The notation showed the current model heard it too, below its default threshold: lowering that took the floor tom from 44 to 94 of 112 notes for free.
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

- Bars of four or three beats (6/8 comes out as 3/4), with single short bars in between. 5/4 and 7/4 are drawn in 4/4: the tracker's downbeats are too erratic there. Each beat is split into sixteenths, triplets or 1/32 by the timing of its hits. ADTOF has one class for all cymbals (crash and ride together).
- Open hi-hats are judged by how long each hit rings, so loose, half-open playing can flip between `x` and `o`.
- Floor tom or not is judged by pitch within the song. A song with a single tom gets it written as the floor tom.
- Spotify audio is encrypted, so a Spotify link only names the song: the downloader reads artist, title and length from the public track page and takes the YouTube result within 5 seconds of that length. A cover of the same length would pass. The same song pasted as a Spotify and as a YouTube link makes two jobs.
- YouTube changes often break yt-dlp. From cloud IPs it is frequently blocked.
- Personal, educational project. Audio is stored temporarily and never served back.

## Licenses

Code: MIT. Models are downloaded at runtime and not redistributed: [ADTOF](https://github.com/MZehren/ADTOF) weights via [ADTOF-pytorch](https://github.com/xavriley/ADTOF-pytorch) (CC BY-NC-SA 4.0, non-commercial), [Demucs](https://github.com/facebookresearch/demucs) (MIT), [beat-this](https://github.com/CPJKU/beat_this) (MIT).
