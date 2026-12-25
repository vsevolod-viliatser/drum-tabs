"""Run: docker compose run --rm --no-deps -v ./workers/tests:/app/tests transcriber python -m unittest discover tests"""

import unittest

import numpy as np

from worker.beats import steady_beats
from worker.flams import flams
from worker.hats import open_hats, without_ghosts
from worker.toms import split_toms

RATE = 44100


class SteadyBeats(unittest.TestCase):
    def test_mixed_tempo_levels_become_one(self):
        fast = np.arange(0, 20, 0.4)
        slow = np.arange(20, 40, 0.8)
        self.assertTrue(np.allclose(np.diff(steady_beats([*fast, *slow])), 0.8))

    def test_steady_song_is_untouched(self):
        beats = list(np.arange(0, 30, 0.5))
        self.assertEqual(steady_beats(beats), beats)

    def test_beats_misplaced_by_a_two_against_three_rhythm(self):
        beats = np.arange(0, 24, 0.75)
        tracked = [*beats[beats <= 9], 9.5, 10, 10.5, 11, 11.5, *beats[beats >= 12]]
        self.assertTrue(np.allclose(steady_beats(tracked), beats))

    def test_real_tempo_change_is_kept(self):
        beats = [*np.arange(0, 20, 0.5), *np.arange(20, 40, 0.6)]
        self.assertEqual(steady_beats(beats), beats)

    def test_skipped_beats_are_filled(self):
        beats = np.arange(0, 20, 0.5)
        self.assertTrue(np.allclose(steady_beats([*beats[:10], *beats[13:]]), beats))

    def test_stray_beats_do_not_change_the_tempo(self):
        beats = np.arange(0, 40, 0.8)
        result = np.diff(steady_beats(sorted([*beats, 16.3])))
        self.assertAlmostEqual(float(np.median(result)), 0.8)
        self.assertAlmostEqual(float(result[-1]), 0.8)


class OpenHats(unittest.TestCase):
    def test_long_ring_is_open_short_is_closed(self):
        hats = [round(0.5 + 0.25 * i, 2) for i in range(16)]
        audio = np.zeros(RATE * 5)
        noise = np.random.default_rng(0).normal(size=int(RATE * 0.25))
        for i, t in enumerate(hats):
            decay = 0.02 if i < 8 else 0.3
            start = int(t * RATE)
            audio[start : start + len(noise)] = noise * np.exp(-np.arange(len(noise)) / RATE / decay)
        self.assertEqual(open_hats(audio, RATE, hats, []), hats[8:])

    def test_one_odd_hit_does_not_flip_the_state(self):
        hats = [round(0.5 + 0.25 * i, 2) for i in range(12)]
        audio = np.zeros(RATE * 4)
        noise = np.random.default_rng(0).normal(size=int(RATE * 0.25))
        for i, t in enumerate(hats):
            decay = 0.055 if i == 6 else 0.3
            start = int(t * RATE)
            audio[start : start + len(noise)] = noise * np.exp(-np.arange(len(noise)) / RATE / decay)
        self.assertEqual(open_hats(audio, RATE, hats, []), hats)

    def test_no_hats(self):
        self.assertEqual(open_hats(np.zeros(RATE), RATE, [], []), [])


class Flams(unittest.TestCase):
    def test_two_close_strokes_are_a_flam_one_is_not(self):
        audio = np.zeros(RATE * 3)
        stroke = np.random.default_rng(0).normal(size=int(RATE * 0.1)) * np.exp(-np.arange(int(RATE * 0.1)) / RATE / 0.01)
        for t, volume in ((0.5, 1), (1.5, 0.7), (1.54, 1)):
            start = int(t * RATE)
            audio[start : start + len(stroke)] += volume * stroke
        self.assertEqual(flams(audio, RATE, [0.5, 1.54]), [1.54])


class Toms(unittest.TestCase):
    def song(self, hits):  # (time, Hz) decaying tones
        t = np.arange(0, 20, 1 / RATE)
        audio = np.zeros(len(t))
        for at, hz in hits:
            ring = t >= at
            audio[ring] += np.exp(-(t[ring] - at) * 8) * np.sin(2 * np.pi * hz * (t[ring] - at))
        return audio

    def test_low_pitch_is_the_floor_tom(self):
        toms = [(i, 85.0 if i % 2 else 60.0) for i in range(1, 17)]
        rack, floor = split_toms(self.song(toms), RATE, {"BD": [], "SD": [], "TT": [t for t, _ in toms]})
        self.assertEqual((rack, floor), ([t for t, hz in toms if hz > 70], [t for t, hz in toms if hz < 70]))

    def test_a_single_tom_is_the_floor_tom(self):
        toms = [(i, 130.0) for i in range(1, 17)]
        rack, floor = split_toms(self.song(toms), RATE, {"BD": [], "SD": [], "TT": [t for t, _ in toms]})
        self.assertEqual((rack, len(floor)), ([], 16))

    def test_a_snare_heard_twice_is_not_a_tom(self):
        hits = [(1, 185.0), (2, 185.0), (3, 80.0)]
        rack, floor = split_toms(self.song(hits), RATE, {"BD": [], "SD": [1, 2], "TT": [2, 3]})
        self.assertEqual(rack + floor, [3])


class GhostHats(unittest.TestCase):
    def test_hats_heard_only_under_other_drums_in_a_tom_groove_go(self):
        self.assertEqual(without_ghosts([1.0, 1.5, 2.0], [1.0, 1.5, 2.0], [1.25, 1.75]), [])

    def test_hats_stay_when_some_sound_alone_or_no_toms_play(self):
        self.assertEqual(without_ghosts([1.0, 1.25, 1.5], [1.0, 1.5], [1.75]), [1.0, 1.25, 1.5])
        self.assertEqual(without_ghosts([1.0, 1.5], [1.0, 1.5], []), [1.0, 1.5])


if __name__ == "__main__":
    unittest.main()
