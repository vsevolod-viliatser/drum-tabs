#!/usr/bin/env bash
# Runs the separator on the GPU of an Apple Silicon Mac instead of in Docker, which cannot reach it.
# The rest of the stack stays in Docker. Needs python3.12. Ctrl-C stops it; `docker compose up -d` brings the Docker one back.
set -euo pipefail
cd "$(dirname "$0")/.."

docker compose up -d --scale separator=0
if [ ! -x workers/.venv/bin/demucs ]; then
  python3.12 -m venv workers/.venv
  workers/.venv/bin/pip install torch torchaudio numpy $(grep -E '^(pika|minio|demucs)==' workers/requirements.ml.txt)
fi

export AMQP_URL=amqp://drumtabs:drumtabs@127.0.0.1:5672 S3_ENDPOINT=127.0.0.1:9000
export S3_ACCESS_KEY=drumtabs S3_SECRET_KEY=drumtabs-secret S3_BUCKET=drumtabs
cd workers
exec .venv/bin/python -m worker separator
