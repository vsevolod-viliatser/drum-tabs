# The dev harness

You type `/task <what you want>` in Claude Code. The agent takes it to a reviewed pull request with green checks.
You approve the plan, and you merge.

The method (brainstorming, planning, worktrees, subagents, test-driven development, review) comes from the
[Superpowers](https://github.com/obra/superpowers) plugin. This repo adds a thin layer: its own rules, one entry
command, a few guardrails and CI.

```mermaid
flowchart TD
  task["/task text"] --> clarify[Read the code, ask at most 3 questions]
  clarify --> route{Small?}
  route --> ok(["👤 OK the route and 'Done when'"])
  ok -- small --> fix[Branch<br/>failing test first for a bug<br/>implement, review own diff]
  ok -- everything else --> plan[Worktree<br/>spec and plan]
  plan --> approve(["👤 Approve the plan"])
  approve --> build[Subagents build it test-first<br/>then a review of the whole branch]
  fix --> checks[All checks]
  build --> checks
  checks --> pr[Pull request + CI]
  pr --> merge(["👤 Review and merge"])
```

## Where people decide

1. **Route and "Done when"**: is this the right task, and how will we know it is done?
2. **The plan** (larger tasks): is this the right way to do it?
3. **The merge**: is the result good? The agent never does this.

Small tasks (about 5 files, one area, no migration, API change or new dependency) skip the spec, the plan and the
subagents. A one-line fix does not need a design, and a process that is too heavy for small work gets bypassed.
They keep the parts that catch mistakes: the branch, the failing test, all checks, the pull request.

## What enforces what

| Risk | Enforced by | Kind |
|---|---|---|
| Push to `main`, force push, merge by the agent | `block-dangerous.mjs` | hook |
| Broken code gets merged | CI jobs, **once they are required** in GitHub settings | CI |
| Secrets read or edited (`.env`) | `block-dangerous.mjs` | hook |
| Files deleted outside the project, `git clean -x` | `block-dangerous.mjs` | hook |
| Demo site deployed by hand | `block-dangerous.mjs` | hook |
| Agent edits the lint, type or CI config, or its own hooks | `permissions.deny` in `settings.json` | permission |
| Lint errors pile up | `lint-edited-file.mjs` reports at once; CI fails | hook + CI |
| The guardrails themselves break | `block-dangerous.test.mjs`, in the `harness` CI job | CI |
| Wrong thing gets built | approval of the route and the plan | human |
| A bug comes back | failing test first (`bug-fix.md`) | instruction |
| A test is weakened to get to green | `workflow.md`; look for it in the diff | instruction + human |
| Risky areas slip through review | "Review closely" in the pull request | instruction + human |
| Work is lost between sessions | `docs/tasks/<date>-<slug>.md` | instruction |

*Instruction* means the agent is told to and normally does, but nothing stops it. The order of steps, waiting for
approval, test-first and honest checkboxes are all instructions. *Hook*, *permission* and *CI* are code.

## Known limits

- **Hooks cover only the agent, and only against mistakes.** They read a command as text. A script or a variable can
  get around them, and if a hook crashes the call goes through with a warning. Branch protection is the real lock.
- **`permissions.deny` covers the file tools.** A shell command can still change those files, and `package.json` scripts are
  protected only by instruction, because the agent has to edit that file to add dependencies.
- **Green checks do not prove a good tab.** No check runs the ML models or the full Docker stack. For those there is
  `scripts/smoke.sh`, and listening to a real song.
- **The reviewer is also a model.** It catches a lot, but it is not a second person.
- **The Superpowers route costs more** time and tokens, since each task gets fresh subagents.

## Files

| File | What it is |
|---|---|
| `CLAUDE.md` | what every session knows about the repo |
| `.claude/rules/` | the workflow, the checks, how bugs are fixed |
| `.claude/skills/task/SKILL.md` | the `/task` command |
| `.claude/hooks/`, `.claude/settings.json` | guardrails and permissions |
| `.github/workflows/ci.yml` | the same checks, on every pull request |
