import unittest

from worker.spotify import Track, parse_track, pick_video


def video(id, duration):
    return {"id": id, "duration": duration}


class ParseTrack(unittest.TestCase):
    def test_reads_the_meta_tags(self):
        html = """<html><head><meta property="og:title" content="Can&#x27;t Stop"/>
        <meta name="music:duration" content="269"/>
        <meta name="music:musician_description" content="Red Hot Chili Peppers"/></head></html>"""
        self.assertEqual(parse_track(html), Track("Red Hot Chili Peppers", "Can't Stop", 269))


class PickVideo(unittest.TestCase):
    """The first two are real search results, 26 December 2026."""

    def test_in_bloom_skips_the_longer_music_video(self):
        found = [video("PbgKEjNBHqM", 298), video("XwcpiYqmEWc", 254), video("xAy---wp_DQ", 271)]
        self.assertEqual(pick_video(found, 255)["id"], "XwcpiYqmEWc")

    def test_cant_stop_skips_the_longer_music_video(self):
        found = [video("8DyziWtkfBw", 278), video("8a-9Sd35HNI", 270), video("mc58QjI6vDc", 459)]
        self.assertEqual(pick_video(found, 269)["id"], "8a-9Sd35HNI")

    def test_equally_close_keeps_the_order_of_youtube(self):
        self.assertEqual(pick_video([video("first", 214), video("second", 214)], 214)["id"], "first")

    def test_only_other_versions(self):
        self.assertIsNone(pick_video([video("live", 459), video("remix", 200)], 269))

    def test_no_duration(self):
        self.assertIsNone(pick_video([video("stream", None)], 269))

    def test_nothing_found(self):
        self.assertIsNone(pick_video([], 269))


if __name__ == "__main__":
    unittest.main()
