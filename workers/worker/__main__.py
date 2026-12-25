import sys

from .common import run

STAGES = {
    # name: (queue, stage, module) - modules imported lazily so the downloader image needs no torch
    "downloader": ("downloader", "download", "downloader"),
    "separator": ("separator", "separate", "separator"),
    "transcriber": ("transcriber", "transcribe", "transcriber"),
}

if __name__ == "__main__":
    queue, stage, module = STAGES[sys.argv[1]]
    handle = __import__(f"worker.{module}", fromlist=["handle"]).handle
    run(queue, stage, handle)
