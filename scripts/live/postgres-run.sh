#!/bin/bash
# Runs Homebrew Postgres 16 for the com.mitro.postgres launchd job.
#
# After an unclean shutdown Postgres leaves postmaster.pid behind. If macOS
# hands that PID to another process after a reboot, Postgres takes it for a
# running server and refuses to start, forever. Remove the lock file when the
# PID in it isn't a live postgres, then start as usual.
set -uo pipefail

DATA=/opt/homebrew/var/postgresql@16
LOCK="$DATA/postmaster.pid"

if [ -f "$LOCK" ]; then
  pid="$(head -1 "$LOCK")"
  if ! ps -p "$pid" -o comm= 2>/dev/null | grep -q postgres; then
    echo "removing stale $LOCK (PID $pid is not postgres)"
    rm -f "$LOCK"
  fi
fi

exec /opt/homebrew/opt/postgresql@16/bin/postgres -D "$DATA"
