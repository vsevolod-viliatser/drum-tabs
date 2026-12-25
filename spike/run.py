"""Stage 0 throwaway spike: YouTube URL -> ASCII drum tab.

Usage: .venv/bin/python spike/run.py <youtube_url>
Writes spike/out/<video_id>/{audio.wav, htdemucs/..., tab_mix.txt, tab_stem.txt}.
"""

import sys
import time
from pathlib import Path

import numpy as np
import torch
import yt_dlp
from adtof_pytorch import transcribe_to_midi
from beat_this.inference import File2Beats

OUT = Path(__file__).parent / "out"
MAX_SECONDS = 10 * 60
# ADTOF LABELS_5 = [35, 38, 47, 42, 49] -> BD, SD, TT, HH, CY (cymbals incl. ride)
ROWS = [("CY", 49, "x"), ("HH", 42, "x"), ("TT", 47, "o"), ("SD", 38, "o"), ("BD", 35, "o")]
BARS_PER_LINE = 4

timings: dict[str, float] = {}


def timed(name):
    def wrap(fn):
        def run(*a):
            t = time.perf_counter()
            r = fn(*a)
            timings[name] = time.perf_counter() - t
            return r
        return run
    return wrap


@timed("download")
def download(url: str) -> tuple[Path, str]:
    base = {"quiet": True, "js_runtimes": {"node": {}}}  # YouTube needs a JS runtime for signatures
    with yt_dlp.YoutubeDL(base) as ydl:
        info = ydl.extract_info(url, download=False)
    if info["duration"] > MAX_SECONDS:
        sys.exit(f"too long: {info['duration']}s > {MAX_SECONDS}s")
    d = OUT / info["id"]
    wav = d / "audio.wav"
    if not wav.exists():
        opts = {
            **base,
            "format": "bestaudio/best",
            "outtmpl": str(d / "audio.%(ext)s"),
            "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "wav"}],
        }
        with yt_dlp.YoutubeDL(opts) as ydl:
            ydl.download([url])
    return wav, info["title"]


@timed("separate")
def separate(wav: Path) -> Path:
    stem = wav.parent / "htdemucs" / "audio" / "drums.wav"
    if not stem.exists():
        from demucs.separate import main as demucs_main
        demucs_main(["-n", "htdemucs", "--two-stems", "drums", "-d", "cpu", "-o", str(wav.parent), str(wav)])
    return stem


def transcribe(audio: Path) -> dict[int, np.ndarray]:
    midi_path = audio.with_suffix(".mid")
    transcribe_to_midi(audio, midi_path, device="cpu")
    import pretty_midi
    notes = pretty_midi.PrettyMIDI(str(midi_path)).instruments[0].notes
    return {pitch: np.array(sorted(n.start for n in notes if n.pitch == pitch)) for _, pitch, _ in ROWS}


@timed("beats")
def track_beats(wav: Path) -> tuple[np.ndarray, np.ndarray]:
    return File2Beats(checkpoint_path="final0", device="cpu", dbn=False)(str(wav))


def quantize(onsets: dict[int, np.ndarray], beats: np.ndarray, downbeats: np.ndarray) -> list[dict[int, set[int]]]:
    """Bars between consecutive downbeats; each beat split into 4 sixteenths.
    Grid is relative to tracked beats, so tempo drift stays aligned.
    Returns per bar: pitch -> set of cell indices (0 .. 4*beats_in_bar-1)."""
    bars = []
    for b0, b1 in zip(downbeats[:-1], downbeats[1:]):
        bar_beats = beats[(beats >= b0 - 1e-3) & (beats < b1 - 1e-3)]
        edges = np.append(bar_beats, b1)
        cells: dict[int, set[int]] = {p: set() for _, p, _ in ROWS}
        n_cells = 4 * len(bar_beats)
        for pitch, times in onsets.items():
            for t in times[(times >= b0 - 0.03) & (times < b1 - 0.03)]:
                i = max(0, np.searchsorted(edges, t, side="right") - 1)
                i = min(i, len(bar_beats) - 1)
                frac = (t - edges[i]) / (edges[i + 1] - edges[i])
                cell = i * 4 + int(round(frac * 4))
                if cell < n_cells:  # rounds to next bar's downbeat -> drop (rare)
                    cells[pitch].add(cell)
        bars.append({"n": n_cells, **cells})
    return bars


def render(bars: list[dict], bpm: float, title: str, source: str) -> str:
    lines = [f"{title}", f"Source: {source} · Tempo: ~{bpm:.0f} BPM", ""]
    for start in range(0, len(bars), BARS_PER_LINE):
        chunk = bars[start:start + BARS_PER_LINE]
        lines.append(f"Bar {start + 1}")
        for name, pitch, sym in ROWS:
            row = "|".join("".join(sym if c in bar[pitch] else "-" for c in range(bar["n"])) for bar in chunk)
            lines.append(f"{name}|{row}|")
        lines.append("")
    return "\n".join(lines)


def main(url: str) -> None:
    wav, title = download(url)
    stem = separate(wav)
    beats, downbeats = track_beats(wav)
    bpm = 60 / np.median(np.diff(beats))
    print(f"threads={torch.get_num_threads()} beats={len(beats)} bars={len(downbeats) - 1} bpm~{bpm:.1f}")
    for label, audio in (("mix", wav), ("stem", stem)):
        t = time.perf_counter()
        onsets = transcribe(audio)
        timings[f"transcribe_{label}"] = time.perf_counter() - t
        tab = render(quantize(onsets, beats, downbeats), bpm, title, label)
        (wav.parent / f"tab_{label}.txt").write_text(tab)
        print(f"--- {label}: hits " + ", ".join(f"{n}={len(onsets[p])}" for n, p, _ in ROWS))
    print(tab[:2500])
    print("timings (s): " + ", ".join(f"{k}={v:.1f}" for k, v in timings.items()))


if __name__ == "__main__":
    main(sys.argv[1])
