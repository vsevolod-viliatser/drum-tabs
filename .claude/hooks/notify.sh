#!/bin/bash
# Notification and Stop hook: a desktop notification on macOS, silent elsewhere. Never fails.
message=$(jq -r '.message // empty' 2>/dev/null)
if [ "$(uname)" = Darwin ]; then
  # the text goes in as an argument, so quotes in it cannot break the script
  osascript -e 'on run argv' -e 'display notification (item 1 of argv) with title "Drum Tabs"' -e 'end run' \
    "${message:-Claude is done, your turn}" >/dev/null 2>&1
fi
exit 0
