import io
import json
import tempfile
from pathlib import Path

import pretty_midi
import soundfile
import torch
from adtof_pytorch import transcribe_to_midi
from beat_this.inference import File2Beats
from minio import Minio

from .beats import steady_beats
from .common import BUCKET, object_exists
from .flams import flams
from .hats import open_hats, without_ghosts
from .toms import split_toms

# ADTOF LABELS_5 = [35, 38, 47, 42, 49]
PITCHES = {"BD": 35, "SD": 38, "TT": 47, "HH": 42, "CY": 49}
# ADTOF defaults in LABELS_5 order, except hi-hat (0.22): quiet sixteenths were lost. Measured on the In Bloom
# verse: 77% -> 88% of them found; lower than 0.10 starts adding hits that are not there. Toms (0.32) likewise:
# in the choruses of The Less I Know The Better 44 -> 94 of the 112 published ones found, 2 extra.
THRESHOLDS = [0.22, 0.24, 0.10, 0.10, 0.30]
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

        transcribe_to_midi(stem, midi, thresholds=THRESHOLDS, device="cpu")
        notes = [n for i in pretty_midi.PrettyMIDI(str(midi)).instruments for n in i.notes]
        if not notes or len(beats) < 2:
            return {"error": "no drums found in this video"}
        onsets = {name: sorted(round(n.start, 4) for n in notes if n.pitch == p) for name, p in PITCHES.items()}
        # a crash rings in the hi-hat range too, and the hand on the crash is not on the hi-hat
        onsets["HH"] = [t for t in onsets["HH"] if all(abs(t - c) > 0.03 for c in onsets["CY"])]
        onsets["HH"] = without_ghosts(onsets["HH"], onsets["BD"] + onsets["SD"], onsets["TT"])
        samples, rate = soundfile.read(str(stem), always_2d=True)
        drums = samples.mean(axis=1)
        onsets["TT"], onsets["FT"] = split_toms(drums, rate, onsets)

    result = {
        "onsets": onsets,
        "openHats": open_hats(drums, rate, onsets["HH"], onsets["SD"] + onsets["CY"]),
        "flams": {name: flams(drums, rate, onsets[name]) for name in ("SD", "TT", "FT")},
        "beats": [round(b, 4) for b in steady_beats([float(b) for b in beats])],
        "downbeats": [round(float(d), 4) for d in downbeats],
    }
    data = json.dumps(result).encode()
    s3.put_object(BUCKET, key, io.BytesIO(data), len(data), content_type="application/json")
    return {"resultKey": key}
