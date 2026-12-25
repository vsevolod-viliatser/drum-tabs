import tempfile
from pathlib import Path

from demucs.separate import main as demucs_main
from minio import Minio

from .common import BUCKET, object_exists


def handle(msg: dict, s3: Minio) -> dict:
    key = f"jobs/{msg['jobId']}/drums.wav"
    if not object_exists(s3, key):
        with tempfile.TemporaryDirectory() as tmp:
            audio = Path(tmp) / "audio.wav"
            s3.fget_object(BUCKET, msg["audioKey"], str(audio))
            demucs_main(["-n", "htdemucs", "--two-stems", "drums", "-d", "cpu", "-o", tmp, str(audio)])
            s3.fput_object(BUCKET, key, str(Path(tmp) / "htdemucs" / "audio" / "drums.wav"), content_type="audio/wav")
    return {"stemKey": key}
