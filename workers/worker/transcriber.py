import io
import json
import tempfile
from pathlib import Path

import pretty_midi
import torch
from adtof_pytorch import transcribe_to_midi
from beat_this.inference import File2Beats
from minio import Minio

from .common import BUCKET, object_exists

# ADTOF LABELS_5 = [35, 38, 47, 42, 49]
PITCHES = {"BD": 35, "SD": 38, "TT": 47, "HH": 42, "CY": 49}
beat_tracker = None

# ADTOF's GRU runs ~18k tiny matmuls per 30 s of audio; on the Linux arm64 CPU wheel oneDNN spends
# ~400 us of overhead on each (measured: 90 s per song vs 1.9 s with it off). Demucs is the opposite
# (55 s on, 94 s off), so this is set only in the transcriber process.
torch.backends.mkldnn.enabled = False


def handle(msg: dict, s3: Minio) -> dict:
    global beat_tracker
    key = f"jobs/{msg['jobId']}/result.json"
    if object_exists(s3, key):
        return {"resultKey": key}

    with tempfile.TemporaryDirectory() as tmp:
        audio, stem, midi = Path(tmp) / "audio.wav", Path(tmp) / "drums.wav", Path(tmp) / "drums.mid"
        s3.fget_object(BUCKET, msg["audioKey"], str(audio))
        s3.fget_object(BUCKET, msg["stemKey"], str(stem))

        if beat_tracker is None:
            beat_tracker = File2Beats(checkpoint_path="final0", device="cpu", dbn=False)
        beats, downbeats = beat_tracker(str(audio))  # beats on the full mix, hits on the drum stem

        transcribe_to_midi(stem, midi, device="cpu")
        notes = pretty_midi.PrettyMIDI(str(midi)).instruments[0].notes

    result = {
        "onsets": {name: sorted(round(n.start, 4) for n in notes if n.pitch == p) for name, p in PITCHES.items()},
        "beats": [round(float(b), 4) for b in beats],
        "downbeats": [round(float(d), 4) for d in downbeats],
    }
    data = json.dumps(result).encode()
    s3.put_object(BUCKET, key, io.BytesIO(data), len(data), content_type="application/json")
    return {"resultKey": key}
