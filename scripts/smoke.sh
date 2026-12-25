#!/usr/bin/env bash
# End-to-end smoke test against a running stack: POST a link, follow SSE until done/failed.
# Usage: scripts/smoke.sh [youtube_url]   (needs `docker compose up` first)
set -euo pipefail
BASE=${BASE:-http://localhost:8080}
URL=${1:-https://www.youtube.com/watch?v=2SUwOgmvzK4}

job=$(curl -fsS -X POST "$BASE/api/jobs" -H 'content-type: application/json' -d "{\"url\":\"$URL\"}")
id=$(echo "$job" | sed -E 's/.*"id":"([^"]+)".*/\1/')
echo "job $id"

curl -sN --max-time 900 "$BASE/api/jobs/$id/events" | while read -r line; do
  status=$(echo "$line" | sed -nE 's/.*"status":"([a-z]+)".*/\1/p')
  if [ -n "$status" ]; then echo "$(date +%T) $status"; fi
done

final=$(curl -fsS "$BASE/api/jobs/$id" | sed -nE 's/.*"status":"([a-z]+)".*/\1/p')
[ "$final" = done ] || { echo "FAIL: job ended as $final"; exit 1; }
tab=$(curl -fsS "$BASE/api/jobs/$id/tab.txt")  # not piped into head: SIGPIPE + pipefail would fail the run
echo "$tab" | sed -n 1,12p
echo "OK"
