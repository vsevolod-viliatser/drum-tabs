"""Clean-up of tracked beats. The tracker can switch between a tempo and its half within one song,
which would draw some sections of the tab at double width."""

import numpy as np

TOLERANCE = 0.15  # of a beat


def steady_beats(beats: list[float]) -> list[float]:
    """Keep one tempo level through the song. Real tempo changes pass through untouched."""
    if len(beats) < 3:
        return list(beats)
    b = np.asarray(beats, dtype=float)
    gaps = np.diff(b)

    def share(period: float) -> float:  # of song time spent at this tempo
        return gaps[np.abs(gaps / period - 1) < TOLERANCE].sum() / gaps.sum()

    period = float(np.median(gaps))
    if share(period / 2) > share(period):
        period /= 2
    # mixed levels: prefer the slower one, a 1/16 grid still holds everything the fast one had
    if share(period * 2) > 0.25:
        period *= 2

    out = [float(b[0])]
    while True:
        t = out[-1]
        ahead = b[b > t + 1e-6]
        if not len(ahead):
            return out
        # The next beat, or the one after next when the tracker misplaced it: under a two-against-three rhythm
        # (Toxicity, intro) it follows the wrong pulse for a while and then meets the beat again.
        steps = (float(ahead[np.argmin(np.abs(ahead - t - n * period))]) for n in (1, 2, 3))
        on_time = (b for n, b in enumerate(steps, 1) if abs((b - t) / period - n) < TOLERANCE)
        nearest = next(on_time, float(ahead[np.argmin(np.abs(ahead - t - period))]))
        gap = nearest - t
        missing = round(gap / period)
        if missing > 1 and abs(gap / period - missing) < TOLERANCE * missing:
            out += [t + gap * k / missing for k in range(1, missing)]  # beats the tracker skipped
        out.append(nearest)
        if abs(gap / period - 1) < TOLERANCE:
            period = 0.9 * period + 0.1 * gap  # follow drift
        elif 0.7 < gap / period < 1.4:
            period = 0.5 * period + 0.5 * gap  # follow a real tempo change, but not a stray beat
