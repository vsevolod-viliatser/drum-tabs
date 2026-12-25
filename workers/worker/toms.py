"""ADTOF has one class for all toms. Their pitch tells the floor tom from the others, and a real tom from a snare."""

import numpy as np

SAME_HIT_S = 0.05
SAME_PITCH = 1.1  # ratio
# If this share of the hits is within SAME_TOM of the middle pitch, the song has one tom.
# Measured: 0.9 in The Less I Know The Better (one tom), 0.6 in In Bloom (two).
ONE_TOM_SHARE, SAME_TOM = 0.75, 1.12
MIN_SHARE = 0.15  # of the hits, for a second tom to count; less is stray bass or kick


def near(times: list[float], others: list[float], within: float = SAME_HIT_S) -> np.ndarray:
    others = np.asarray(others, dtype=float)
    return np.array([len(others) > 0 and np.abs(others - t).min() < within for t in times], dtype=bool)


def pitch(audio: np.ndarray, rate: int, hit: float) -> float:
    """Strongest tone in the tom range after the attack has passed, in Hz. 0 when there is none."""
    ring = audio[int((hit + 0.04) * rate) : int((hit + 0.24) * rate)]
    if len(ring) < 0.18 * rate:
        return 0.0
    spectrum = np.abs(np.fft.rfft(ring * np.hanning(len(ring)), 65536))
    hz = np.fft.rfftfreq(65536, 1 / rate)
    tom_range = np.flatnonzero((hz > 48) & (hz < 200))
    loudest = tom_range[spectrum[tom_range].argmax()]
    # at the edge of the range it is the slope of a bass or kick note below, not a tone of its own
    return 0.0 if loudest in (tom_range[0], tom_range[-1]) else float(hz[loudest])


def floor_limit(pitches: np.ndarray) -> float:
    """Toms below this pitch are the floor tom. With only one tom in the song it is the floor tom: that is the one
    drummers play a groove on, and it is how the published The Less I Know The Better has it."""
    logs = np.sort(np.log(pitches))
    smallest = max(1, int(np.ceil(MIN_SHARE * len(logs))))
    splits = range(smallest, len(logs) - smallest + 1)
    one_tom = np.mean(np.abs(logs - np.median(logs)) < np.log(SAME_TOM)) > ONE_TOM_SHARE
    if one_tom or not splits:
        return np.inf
    # the split that leaves the two groups tightest
    k = min(splits, key=lambda n: logs[:n].var() * n + logs[n:].var() * (len(logs) - n))
    return float(np.exp((logs[k - 1] + logs[k]) / 2))


def split_toms(audio: np.ndarray, rate: int, onsets: dict[str, list[float]]) -> tuple[list[float], list[float]]:
    """(toms, floor toms), without the hits that are only the snare heard twice."""
    snares = [t for t, tom, kick in zip(onsets["SD"], near(onsets["SD"], onsets["TT"]), near(onsets["SD"], onsets["BD"])) if not tom and not kick]
    snare_pitch = float(np.median([pitch(audio, rate, t) for t in snares])) if snares else 0.0

    hits = [(t, pitch(audio, rate, t), snare) for t, snare in zip(onsets["TT"], near(onsets["TT"], onsets["SD"]))]
    like_snare = lambda hz: snare_pitch / SAME_PITCH < hz < snare_pitch * SAME_PITCH  # noqa: E731
    hits = [(t, hz) for t, hz, snare in hits if not (snare and like_snare(hz))]
    if not hits:
        return [], []

    times = np.array([t for t, _ in hits])
    pitches = np.array([hz for _, hz in hits])
    # under a kick the pitch measured is the kick's, so such a hit takes the pitch of the closest clear one
    clear = ~near(list(times), onsets["BD"]) & np.array([hz > 0 and not like_snare(hz) for hz in pitches])
    if not clear.any():
        return list(times), []
    pitches = np.array([pitches[clear][np.abs(times[clear] - t).argmin()] for t in times])
    is_floor = pitches < floor_limit(pitches[clear])
    return [float(t) for t in times[~is_floor]], [float(t) for t in times[is_floor]]
