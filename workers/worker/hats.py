"""Open vs closed hi-hat. ADTOF only says "hi-hat", so this listens to how far the sound dies away before the next hit."""

import numpy as np
from scipy.signal import butter, sosfiltfilt

BAND_HZ = (3000, 6000)
# closed hits measured around -25 dB (In Bloom verse) and -40 (Tame Impala), open ones -9..-14 (In Bloom chorus)
OPEN_ABOVE_DB = -16  # quietest moment before the next hit, relative to the hit itself
NEIGHBOURS = 1  # hits on each side


def ring_db(audio: np.ndarray, rate: int, hats: list[float], others: list[float]) -> np.ndarray:
    """For each hi-hat hit: the quietest level before the next hit (max 200 ms), in dB relative to its peak."""
    band = sosfiltfilt(butter(4, BAND_HZ, "bandpass", fs=rate, output="sos"), audio)
    energy = np.concatenate([[0], np.cumsum(band**2)])

    def level(t: np.ndarray) -> np.ndarray:  # 10 ms window around t
        edge = lambda x: np.clip((x * rate).astype(int), 0, len(energy) - 1)  # noqa: E731
        return 10 * np.log10((energy[edge(t + 0.005)] - energy[edge(t - 0.005)]) / (0.01 * rate) + 1e-12)

    hits = np.sort(np.concatenate([hats, others]))
    out = []
    for hat in hats:
        around = hat + np.arange(-0.03, 0.05, 0.005)  # the model's onset can be a few frames off the real peak
        levels = level(around)
        peak = around[np.argmax(levels)]
        later = hits[hits > peak + 0.04]
        end = min(peak + 0.2, later[0] - 0.015) if len(later) else peak + 0.2
        out.append(level(np.arange(peak + 0.03, max(end, peak + 0.05) + 0.001, 0.005)).min() - levels.max())
    return np.array(out)


def open_hats(audio: np.ndarray, rate: int, hats: list[float], others: list[float]) -> list[float]:
    """The hi-hat hits played open. A median over neighbours, because one hit is noisy and the foot rarely moves every hit."""
    if not hats:
        return []
    ring = np.pad(ring_db(audio, rate, hats, others), NEIGHBOURS, mode="edge")
    smooth = np.median(np.lib.stride_tricks.sliding_window_view(ring, 2 * NEIGHBOURS + 1), axis=1)
    return [t for t, db in zip(hats, smooth) if db > OPEN_ABOVE_DB]
