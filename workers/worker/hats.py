"""Open vs closed hi-hat. ADTOF only says "hi-hat", so this listens to how far the sound dies away before the next hit."""

import numpy as np
from scipy.signal import butter, sosfiltfilt

from .toms import near

BAND_HZ = (3000, 6000)
# ring level in dB, mean and spread. Measured: In Bloom verse -25, Tame Impala -40; In Bloom chorus and intro groove -9..-14
CLOSED_DB, OPEN_DB, SPREAD_DB = -25, -12, 6
GHOST_SPAN_S = 1.2
SWITCH_COST = 2.0  # the foot rarely moves between two hits, so a change needs clear evidence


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
    """The hi-hat hits played open: the cheapest closed/open sequence for the whole song (Viterbi)."""
    if not hats:
        return []
    ring = np.clip(ring_db(audio, rate, hats, others), CLOSED_DB, OPEN_DB)
    costs = np.stack([(ring - CLOSED_DB) ** 2, (ring - OPEN_DB) ** 2], axis=1) / (2 * SPREAD_DB**2)

    total = costs[0]
    came_from = []
    for cost in costs[1:]:
        switched = total[::-1] + SWITCH_COST < total
        came_from.append(np.where(switched, [1, 0], [0, 1]))
        total = np.minimum(total, total[::-1] + SWITCH_COST) + cost
    state = int(np.argmin(total))
    states = [state]
    for previous in reversed(came_from):
        state = int(previous[state])
        states.append(state)
    return [t for t, is_open in zip(hats, reversed(states)) if is_open]


def without_ghosts(hats: list[float], kicks_and_snares: list[float], toms: list[float]) -> list[float]:
    """While the hands play a groove on the toms, the click of a kick or snare still gets heard as a hi-hat. Drop a hat
    that sounds only together with other drums, near toms, with no hat of its own around it."""
    own = [t for t, covered in zip(hats, near(hats, kicks_and_snares + toms)) if not covered]
    return [t for t, tom, real in zip(hats, near(hats, toms, GHOST_SPAN_S), near(hats, own, GHOST_SPAN_S)) if real or not tom]
