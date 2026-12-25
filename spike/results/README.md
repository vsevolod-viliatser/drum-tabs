# Stage 0 results (2026-12-25)

Pipeline: yt-dlp → Demucs `htdemucs` (drums stem, CPU) → ADTOF-pytorch → beat-this `final0` → 1/16 grid relative to tracked beats.
Machine: Apple M4 Pro, native (not Docker), torch 8 threads.

| Song | Length | BPM found | Bars | download | separate | beats | transcribe |
|---|---|---|---|---|---|---|---|
| Nirvana — In Bloom | 4:13 | ~158 | 136 | 5 s | 34 s | 10 s* | 1–10 s* |
| Tame Impala — The Less I Know the Better | 3:37 | ~115 | 105 | 12 s | 20 s | 2 s | 1–2 s |

\* first run includes model loading. Total per song: under 1 minute natively; expect slower inside Docker (Linux VM, no Accelerate).

Hits per class (stem / full mix):

| Song | CY | HH | TT | SD | BD |
|---|---|---|---|---|---|
| In Bloom | 106 / 142 | 506 / 604 | 99 / 100 | 309 / 310 | 471 / 460 |
| TLIKTB | 0 / 0 | 570 / 557 | 58 / 137 | 211 / 210 | 205 / 206 |

Observations:
- Core groove looks right on both: TLIKTB = BD on 1 and 3, SD on 2 and 4, HH eighths; In Bloom intro shows tom fills.
- Stem vs mix: on TLIKTB the full mix gives 2× more toms (likely bass synth leaking in). Stem looks cleaner → keep Demucs.
- Downbeat tracking sometimes splits bars wrongly (In Bloom: 45 bars of 2 beats, 15 of 3 or 6; TLIKTB: 5 of 2). Fix later by forcing 4/4 grouping from beats instead of trusting each downbeat.
- No cymbals detected at all on TLIKTB — to be checked by ear.

Go / no-go: author's call.
