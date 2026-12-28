# Drum Tabs

Paste a YouTube or Spotify link, get the drum part as a text tab in time with the video. A NestJS api
orchestrates Python ML workers over RabbitMQ; Postgres holds job state, S3-compatible storage holds audio.
Runs locally in Docker. Only the demo site (`web/` without an api) is public, on GitHub Pages.
Design decisions and failure handling: [README.md](README.md).

## Rules

- [.claude/rules/workflow.md](.claude/rules/workflow.md): from a task to a pull request, checks, files agents never touch
- [.claude/rules/bug-fix.md](.claude/rules/bug-fix.md): a failing test comes first
- `/task <text>` runs the whole flow. How it fits together: [docs/harness.md](docs/harness.md)

## Commands

| What | Command |
|---|---|
| Run everything | `docker compose up --build`, then http://localhost:8080 |
| Web dev server (needs the stack running) | `npm run dev` in `web/` |
| End-to-end test against a running stack | `scripts/smoke.sh [youtube_url]` |
| New migration after a schema change | `npm run db:generate` in `api/` |
| All checks and first-time setup | see workflow.md |

## Map

```
api/src/jobs/      HTTP + SSE controller, and the job state machine (jobs.service.ts)
api/src/rabbit/    broker client; topology.ts declares every exchange and queue
api/src/tab/       hits + beats → grid → text tab
api/src/links/     link parsing; the parsers themselves are in youtube/ and spotify/
api/src/db/        Drizzle schema and connection; SQL migrations are in api/drizzle/
workers/worker/    downloader, separator, transcriber; common.py is their shared loop with retries
web/src/           React app; parse-tab.ts reads the text tab the api renders
web/demo/songs/    songs transcribed ahead, for the demo site
spike/             throwaway experiment, kept for its results
docs/superpowers/  specs and plans; docs/tasks/ has one file per /task
```

## How the parts depend on each other

- Workers never decide what comes next: command in, event out. The api owns the order of stages.
- Job state changes only through conditional updates (`WHERE status = <expected>`), so a repeated event does nothing.
  Workers can get the same command twice and must stay idempotent.
- `buildTab` (api) and `parseTab` (web) share one text format: change them together.
- A change in what the pipeline produces needs a new `PIPELINE_VERSION` in `jobs.service.ts`; otherwise
  finished songs keep coming back from cache in the old form.
- Migrations run by themselves when the api starts.

## Code style

- TypeScript is strict ESM. Relative imports end in `.js` in `api/`, and have no extension in `web/src/`.
- Expected failures are result unions (`{ ok: true, ... } | { ok: false, error }`), see `youtube/video-id.ts`.
  Python handlers return `{"error": ...}` for a permanent failure and raise for a temporary one.
- Logic lives in small pure functions with tests; classes only where Nest needs them.
- Comments say why, not what.
- Tests: `api/` uses vitest, next to the source (job tests run on PGlite, no Docker needed); `web/test/` uses
  `node --test`; `workers/tests/` uses unittest and does not load the ML models.
- Commits: `feat:`, `fix:`, `test:`, `docs:`, `ci:`.

## Safety

- Never push to `main`, force-push or merge. Merging to `main` deploys the demo site when `web/` changed.
- Never read or edit `.env` files. The passwords in `docker-compose.yml` are for local use only.
- `docker compose down -v` deletes every transcribed song and the downloaded models: ask first.
- Recognition changes must help across songs and styles, not one song.
