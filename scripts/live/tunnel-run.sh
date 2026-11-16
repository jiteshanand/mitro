#!/bin/bash
# Runs the Cloudflare tunnel for the com.mitro.tunnel launchd job.
#
# With cloudflared.yml next to this script (written by `mitro-live.sh domain`),
# it runs the named tunnel that serves your own domain.
#
# Otherwise it runs a quick tunnel on a random trycloudflare.com URL. When
# Cloudflare expires a quick tunnel, cloudflared keeps retrying forever with
# "Tunnel not found" instead of exiting, so launchd would never restart it.
# Exit on that error so launchd starts a fresh tunnel (with a new URL).
set -uo pipefail

CONFIG="$(cd "$(dirname "$0")" && pwd)/cloudflared.yml"
if [ -f "$CONFIG" ]; then
  exec cloudflared tunnel --config "$CONFIG" run
fi

cloudflared tunnel --protocol http2 --url http://localhost:4173 2>&1 | while IFS= read -r line; do
  printf '%s\n' "$line"
  case "$line" in
    *"Tunnel not found"*)
      echo "tunnel-run: quick tunnel expired; exiting so launchd starts a new one"
      pkill -P $$ cloudflared
      exit 1
      ;;
  esac
done
exit 1
