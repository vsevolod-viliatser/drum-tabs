# Stage 0: Quality Spike Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One throwaway Python script that turns a YouTube URL into an ASCII drum tab, so the author can judge model quality on two songs he plays.

**Architecture:** Single script `spike/run.py`, stages run in-process: yt-dlp → Demucs (`htdemucs`, drums stem) → ADTOF-pytorch (5 classes) → beat-this (beats + downbeats) → quantize onsets to a 1/16 grid between beats → ASCII tab, one line block per 4 bars. Prints per-stage timings.

**Tech Stack:** Python 3.12 venv, yt-dlp, demucs, ADTOF-pytorch (git, CC BY-NC-SA 4.0 weights bundled upstream), beat-this (MIT), ffmpeg (brew).

**Spec:** `docs/superpowers/specs/2026-12-25-drum-tabs-design.md` (stage 0)

## Global Constraints

- Throwaway: no tests, no Nest, no Docker. Code lives only in `spike/`.
- Audio, stems and model outputs go to `spike/out/` and are git-ignored; never committed.
- Songs over 10 minutes are rejected.
- Go/no-go is decided by the author on quality only; timings are just recorded.
- Songs: Nirvana — "In Bloom", Tame Impala — "The Less I Know the Better".

## Review Focus

- Tempo drift / rubato: quantize relative to tracked beats, not a fixed BPM grid, so live drumming (Nirvana) stays aligned.
- Two hits of the same instrument landing in one 1/16 cell: cell shows one hit, not a crash.
- Song starts with a pickup before the first downbeat: hits before the first downbeat are dropped, not misaligned.
- YouTube URL with extra params (`&t=`, `&list=`): video ID still extracted for the output filename.

---

### Task 1: Repo + environment

**Files:**
- Create: `.gitignore` (`.venv/`, `spike/out/`, `__pycache__/`, `.DS_Store`)
- Create: `spike/requirements.txt`

- [ ] **Step 1:** `git init`, commit docs on `main`, branch `stage-0-spike`.
- [ ] **Step 2:** `brew install ffmpeg`; `python3.12 -m venv .venv`; install `yt-dlp demucs beat-this soundfile` and `git+https://github.com/xavriley/ADTOF-pytorch`.
- [ ] **Step 3:** Verify: `python -c "import demucs, beat_this, adtof_pytorch, yt_dlp"` exits 0.

### Task 2: `spike/run.py`

**Interfaces:**
- CLI: `python spike/run.py <youtube_url>` → prints tab + timings, writes `spike/out/<video_id>/tab.txt`.
- Internals (one file): `download(url) -> Path`, `separate(wav) -> Path`, `transcribe(stem) -> dict[str, list[float]]` (instrument → onset seconds), `track_beats(wav) -> (beats, downbeats)`, `quantize(onsets, beats, downbeats) -> list[bar]`, `render(bars, bpm) -> str`.

- [ ] **Step 1:** Implement. Quantize: for each onset find beat interval `[b_i, b_i+1)`, cell = `round((t - b_i) / (b_i+1 - b_i) * 4)` (cell 4 rolls to next beat); bar = beats between consecutive downbeats. Rows top→bottom: `CY, HH, TT, SD, BD`; hit symbols `x` for CY/HH, `o` otherwise; empty `-`.
- [ ] **Step 2:** Smoke-run on a short song section; script finishes and prints a tab.
- [ ] **Step 3:** Commit.

### Task 3: Run on both songs, report

- [ ] **Step 1:** Run both songs; save tabs in `spike/out/` and copy to `spike/results/<song>.txt` (text only, committed).
- [ ] **Step 2:** Record per-stage CPU timings in `spike/results/README.md`.
- [ ] **Step 3:** Commit; stop and hand to the author for go/no-go.
