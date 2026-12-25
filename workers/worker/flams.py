"""Flams: two strokes 12-60 ms apart. ADTOF merges them into one hit, so look for the second attack in the sound."""

import numpy as np
from scipy.signal import butter, find_peaks, sosfiltfilt

BANDS_HZ = ((150, 600), (1500, 8000))  # drum body and stick attack
MIN_GAP_MS, MAX_GAP_MS = 12, 60
# A real second stroke shows in both bands at the same moment; a ringing shell shows in one.
SAME_MOMENT_MS = 8
# Second attack relative to the main one, summed over both bands. In Bloom: 0.92 and up on the flams of the intro,
# 0.59 or less on 95% of its other snare hits.
MIN_STRENGTH = 0.9


def attack_curve(audio: np.ndarray, rate: int, band: tuple[int, int]) -> np.ndarray:
    """How fast the band gets louder, one value per millisecond."""
    filtered = sosfiltfilt(butter(4, band, "bandpass", fs=rate, output="sos"), audio)
    energy = np.concatenate([[0], np.cumsum(filtered**2)])
    t = np.arange(0, len(audio) / rate, 0.001)
    edge = lambda x: np.clip((x * rate).astype(int), 0, len(energy) - 1)  # noqa: E731
    level = np.sqrt((energy[edge(t + 0.003)] - energy[edge(t - 0.003)]) / (0.006 * rate))
    return np.maximum(0, level - np.concatenate([np.full(5, level[0]), level[:-5]]))


def second_attack(curve: np.ndarray, hit: float) -> tuple[float, int]:
    """The second attack near the hit: strength relative to the strongest one, and distance from it in ms."""
    start = max(0, int((hit - 0.06) * 1000))
    window = curve[start : start + 130]
    peaks, _ = find_peaks(window, distance=MIN_GAP_MS)
    if len(peaks) < 2:
        return 0.0, 0
    main = peaks[np.argmax(window[peaks])]
    gaps = np.abs(peaks - main)
    near = peaks[(gaps >= MIN_GAP_MS) & (gaps <= MAX_GAP_MS)]
    if not len(near):
        return 0.0, 0
    second = near[np.argmax(window[near])]
    return float(window[second] / window[main]), int(abs(second - main))


def flams(audio: np.ndarray, rate: int, hits: list[float]) -> list[float]:
    body, stick = (attack_curve(audio, rate, band) for band in BANDS_HZ)

    def is_flam(hit: float) -> bool:
        (body_strength, body_gap), (stick_strength, stick_gap) = second_attack(body, hit), second_attack(stick, hit)
        return body_strength + stick_strength >= MIN_STRENGTH and abs(body_gap - stick_gap) <= SAME_MOMENT_MS

    return [t for t in hits if is_flam(t)]
