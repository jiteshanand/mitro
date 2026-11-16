#!/bin/bash
# Runs Mitro for local + temporary public access as three independent macOS
# launchd services, so none of them depends on a terminal/editor session or on
# each other:
#
#   com.mitro.postgres / com.mitro.redis  Homebrew Postgres 16 and Redis
#   com.mitro.api     API server          http://localhost:4000  (restart after API code changes)
#   com.mitro.web     web dev server      http://localhost:5173  (proxies /api and /socket.io to the API)
#   com.mitro.tunnel  Cloudflare quick tunnel -> localhost:5173 (the one public URL)
#
# Each is restarted by launchd if it exits. If the
# tunnel drops, localhost keeps working; a new tunnel URL needs no config
# change because the app builds its links from whatever address it's served on.
#
# Usage: scripts/live/mitro-live.sh install [svc…]|uninstall|status|url|restart [api|web|tunnel]|logs [api|web|tunnel]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# Not ~/Library/LaunchAgents: on managed Macs that folder can be root-owned.
# launchd runs a plist from any path; the trade-off is no automatic start at
# login — run `install` again after a reboot.
AGENTS="$HOME/Library/Application Support/Mitro/launchd"
LOGS="$HOME/Library/Logs/Mitro"
DOMAIN="gui/$(id -u)"
SERVICES=(postgres redis api web tunnel)
PATH_VALUE="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"

label() { echo "com.mitro.$1"; }
plist() { echo "$AGENTS/$(label "$1").plist"; }

program_args() {
  case "$1" in
    # Homebrew installs, run here because `brew services` also needs ~/Library/LaunchAgents.
    postgres) printf '<string>/opt/homebrew/opt/postgresql@16/bin/postgres</string><string>-D</string><string>/opt/homebrew/var/postgresql@16</string>' ;;
    redis) printf '<string>/opt/homebrew/opt/redis/bin/redis-server</string><string>/opt/homebrew/etc/redis.conf</string>' ;;
    # No `tsx watch` for the API: its watcher outlives a crashed server, so
    # launchd would never see the exit. After API code changes: `restart api`.
    api) printf '<string>%s</string><string>--env-file=.env</string><string>src/server.ts</string>' "$ROOT/node_modules/.bin/tsx" ;;
    web) printf '<string>%s</string><string>run</string><string>dev</string>' "$(command -v npm)" ;;
    # Run from $AGENTS: macOS blocks launchd's bash from reading scripts under ~/Desktop.
    tunnel) printf '<string>/bin/bash</string><string>%s</string>' "$AGENTS/tunnel-run.sh" ;;
  esac
}

workdir() {
  case "$1" in
    postgres|redis) echo "/opt/homebrew/var" ;;
    api) echo "$ROOT/apps/api" ;;
    web) echo "$ROOT/apps/web" ;;
    tunnel) echo "$AGENTS" ;;
  esac
}

write_plist() {
  local svc="$1"
  cat >"$(plist "$svc")" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$(label "$svc")</string>
  <key>ProgramArguments</key><array>$(program_args "$svc")</array>
  <key>WorkingDirectory</key><string>$(workdir "$svc")</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$PATH_VALUE</string><key>LC_ALL</key><string>en_US.UTF-8</string><key>LANG</key><string>en_US.UTF-8</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$LOGS/$svc.log</string>
  <key>StandardErrorPath</key><string>$LOGS/$svc.log</string>
</dict>
</plist>
EOF
}

is_loaded() { launchctl print "$DOMAIN/$(label "$1")" >/dev/null 2>&1; }

tunnel_url() {
  # The newest URL in the log — each tunnel restart gets a fresh one.
  grep -aoE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOGS/tunnel.log" 2>/dev/null | tail -1
}

check() {
  local name="$1" url="$2"
  printf '  %-8s %s  ' "$name" "$url"
  local code
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$url" || true)"
  [ "$code" = "000" ] || [ -z "$code" ] && echo "unreachable" || echo "$code"
}

case "${1:-status}" in
  install)
    mkdir -p "$AGENTS" "$LOGS"
    cp "$ROOT/scripts/live/tunnel-run.sh" "$AGENTS/tunnel-run.sh"
    shift
    for svc in "${@:-${SERVICES[@]}}"; do
      launchctl bootout "$DOMAIN/$(label "$svc")" 2>/dev/null || true
      # bootout returns before the job is fully gone; bootstrapping too soon fails with EIO.
      for _ in $(seq 1 20); do is_loaded "$svc" || break; sleep 0.5; done
      write_plist "$svc"
      # So `url` reports this run's tunnel, not one from an earlier run.
      [ "$svc" = tunnel ] && : >"$LOGS/tunnel.log"
      launchctl bootstrap "$DOMAIN" "$(plist "$svc")"
      echo "started $(label "$svc")"
    done
    echo "Waiting for the servers and the tunnel…"
    for _ in $(seq 1 45); do
      [ -n "$(tunnel_url)" ] && grep -aq "Registered tunnel connection" "$LOGS/tunnel.log" &&
        curl -s -o /dev/null --max-time 2 http://localhost:4000/health && break
      sleep 2
    done
    "$0" status
    ;;
  uninstall)
    for svc in "${SERVICES[@]}"; do
      launchctl bootout "$DOMAIN/$(label "$svc")" 2>/dev/null || true
      rm -f "$(plist "$svc")"
      echo "removed $(label "$svc")"
    done
    ;;
  restart)
    for svc in ${2:-${SERVICES[@]}}; do
      launchctl kickstart -k "$DOMAIN/$(label "$svc")"
      echo "restarted $(label "$svc")"
    done
    ;;
  url)
    tunnel_url
    ;;
  logs)
    tail -n 40 -f "$LOGS/${2:-tunnel}.log"
    ;;
  status)
    for svc in "${SERVICES[@]}"; do
      printf '%-18s %s\n' "$(label "$svc")" "$(is_loaded "$svc" && echo loaded || echo 'not loaded')"
    done
    echo "Checks:"
    printf '  %-8s ' postgres; pg_isready -q -h localhost -p 5432 && echo up || echo down
    printf '  %-8s ' redis; [ "$(redis-cli -p 6379 ping 2>/dev/null)" = PONG ] && echo up || echo down
    check api http://localhost:4000/health
    check web http://localhost:5173/
    url="$(tunnel_url)"
    if [ -n "$url" ]; then check public "$url/"; check public-api "$url/api/health"; else echo "  public   (no tunnel URL yet)"; fi
    ;;
  *)
    echo "usage: $0 install [svc…]|uninstall|status|url|restart [api|web|tunnel]|logs [api|web|tunnel]" >&2
    exit 1
    ;;
esac
