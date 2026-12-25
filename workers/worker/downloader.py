import tempfile
from pathlib import Path

import yt_dlp
from minio import Minio

from .common import BUCKET, object_exists

MAX_SECONDS = 600


def handle(msg: dict, s3: Minio) -> dict:
    key = f"jobs/{msg['jobId']}/audio.wav"
    with yt_dlp.YoutubeDL({"quiet": True, "noplaylist": True}) as ydl:
        info = ydl.extract_info(msg["url"], download=False)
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
                ydl.download([msg["url"]])
            s3.fput_object(BUCKET, key, str(Path(tmp) / "audio.wav"), content_type="audio/wav")

    return {"audioKey": key, "title": info.get("title") or msg["url"], "durationSec": duration}
