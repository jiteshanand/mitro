#!/bin/bash
# Runs the Cloudflare quick tunnel for the com.mitro.tunnel launchd job.
# When Cloudflare expires a quick tunnel, cloudflared keeps retrying forever
# with "Tunnel not found" instead of exiting, so launchd would never restart
# it. Exit on that error so launchd starts a fresh tunnel (with a new URL).
set -uo pipefail

cloudflared tunnel --protocol http2 --url http://localhost:5173 2>&1 | while IFS= read -r line; do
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
