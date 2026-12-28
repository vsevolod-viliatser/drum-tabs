# Workflow

Superpowers skills do the work; this file says how they are used here.
**Where this file and a Superpowers skill disagree, this file wins.**

## The flow

1. `/task` agrees on the scope and creates the branch in its worktree, so nothing is ever committed on `main`.
2. `brainstorming` writes the spec to `docs/superpowers/specs/`.
3. `writing-plans` writes the plan to `docs/superpowers/plans/`.
4. **The user approves the spec and the plan together, once.** No separate stop for the design. No product code before this.
5. `using-git-worktrees` confirms the worktree and a green baseline.
6. `subagent-driven-development`, or `executing-plans` for a small plan in one area. Choose it yourself.
   `test-driven-development` applies throughout; bugs also follow [bug-fix.md](bug-fix.md).
7. `requesting-code-review` on the whole branch. Fix what is real, then run all checks again.
8. `finishing-a-development-branch`: always "Push and create a Pull Request", without showing the menu.

The user merges. Agents never do.

## Worktrees

In `.worktrees/` (gitignored), made with git and not with a built-in worktree tool:

```bash
git fetch origin
git worktree add --no-track -b <slug> .worktrees/<slug> origin/main
```

Setup, in a new worktree or a fresh clone:

```bash
(cd api && npm ci)
(cd web && npm ci)
(cd workers && python3.12 -m venv .venv && .venv/bin/pip install -r requirements.dev.txt)
```

## Checks

All of them must pass before a pull request, whatever the change touched. Run the areas in parallel.

| Where | Commands |
|---|---|
| `api/` | `npm run lint`, `npx tsc --noEmit -p tsconfig.json`, `npm test` |
| `web/` | `npm run lint`, `npm test`, `npm run build` (includes the type check) |
| `workers/` | `.venv/bin/ruff check .`, `.venv/bin/python -m unittest discover tests`, `.venv/bin/python -m compileall -q worker` |
| root | `docker compose config --quiet`, `node --test .claude/hooks/*.test.mjs` |

CI runs the same, and also builds the `api` and `web` Docker images. Nothing here runs the ML models:
for a change in recognition, say so in the pull request and show a real song before and after.

## Files agents never touch

- Secrets: `.env` files (`.env.example` is fine).
- Quality gates: `.oxlintrc.json`, `workers/ruff.toml`, `tsconfig*.json`, the `lint`, `test` and `build` scripts
  in `package.json`, `.github/workflows/`, `.claude/settings.json`, `.claude/hooks/`.

If a task needs one of these changed, stop and ask the user to make the change. Never weaken a check or a test to get to green.

## Review closely

Name these in the pull request when the diff touches them:

- **Migrations**: `api/drizzle/`, `api/src/db/schema.ts`. They run by themselves when the api starts.
- **Public API**: routes and response shape in `api/src/jobs/jobs.controller.ts`; the tab text format (`api/src/tab/`).
- **Message contracts**: `api/src/rabbit/topology.ts`, and the messages between `jobs.service.ts` and `workers/`.
  Changing the arguments of an existing queue breaks a running broker.
- **Job state machine**: transitions and the reaper in `jobs.service.ts`; retries in `workers/worker/common.py`.
- **`PIPELINE_VERSION`**: a new number transcribes every song again.
- **User input that leaves the api**: link parsing, and what the downloader does with the link.

This repo has no auth and no payments. Adding either is always a Superpowers task and always goes on this list.
