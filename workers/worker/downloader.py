import tempfile
from pathlib import Path

import yt_dlp
from minio import Minio

from .common import BUCKET, object_exists
from .spotify import is_track, pick_video, read_track

MAX_SECONDS = 600


def search(query: str) -> list[dict]:
    with yt_dlp.YoutubeDL({"quiet": True, "extract_flat": True}) as ydl:
        return ydl.extract_info(f"ytsearch10:{query}", download=False)["entries"]


def handle(msg: dict, s3: Minio) -> dict:
    url = msg["url"]
    if is_track(url):  # Spotify audio is encrypted, so take the same recording from YouTube
        track = read_track(url)
        if track is None:
            return {"error": "Spotify has no such track"}
        video = pick_video(search(f"{track.artist} - {track.title}"), track.seconds)
        if video is None:
            return {"error": f"no recording of {track.artist} - {track.title} found on YouTube"}
        url = f"https://www.youtube.com/watch?v={video['id']}"

    with yt_dlp.YoutubeDL({"quiet": True, "noplaylist": True}) as ydl:
        info = ydl.extract_info(url, download=False)
    # named after the video: a retry may search again and find another one, and must not pair it with the old audio
    key = f"jobs/{msg['jobId']}/{info['id']}.wav"
    duration = info.get("duration") or 0
    if duration > MAX_SECONDS:
        return {"error": f"song is {duration}s long, limit is {MAX_SECONDS}s"}

    if not object_exists(s3, key):  # redelivery after a crash: skip the download
        with tempfile.TemporaryDirectory() as tmp:
            opts = {
                "quiet": True,
                "noplaylist": True,
                "format": "bestaudio/best",
                "outtmpl": f"{tmp}/audio.%(ext)s",
                "postprocessors": [{"key": "FFmpegExtractAudio", "preferredcodec": "wav"}],
            }
            with yt_dlp.YoutubeDL(opts) as ydl:
                ydl.download([url])
            s3.fput_object(BUCKET, key, str(Path(tmp) / "audio.wav"), content_type="audio/wav")

    return {"audioKey": key, "title": info.get("title") or url, "videoId": info["id"], "durationSec": duration}
