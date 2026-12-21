#!/bin/bash
# Runs Mitro for local + public access as independent macOS launchd services,
# so none of them depends on a terminal/editor session or on each other:
#
#   com.mitro.postgres / com.mitro.redis  Homebrew Postgres 16 and Redis
#   com.mitro.api     API server          http://localhost:4000  (restart after API code changes)
#   com.mitro.images  question cover photos, one at a time with local mflux (logs: `logs images`)
#   com.mitro.web     web dev server      http://localhost:5173  (for development; hot reload)
#   com.mitro.site    built web app       http://localhost:4173  (what the public sees; `release` after web changes)
#   com.mitro.tunnel  Cloudflare tunnel -> localhost:4173
#
# Both web servers proxy /api and /socket.io to the API, so one public origin
# serves everything. The tunnel is a named one on your own domain once
# `domain <name>` has been run, otherwise a quick tunnel on a random
# trycloudflare.com URL. The app builds its links from whatever address it's
# served on, so neither needs config changes in the API.
#
# Each is restarted by launchd if it exits. If the tunnel drops, localhost keeps working.
#
# Usage: scripts/live/mitro-live.sh install [svc…]|uninstall|status|url|restart [svc…]|logs [svc]|release|domain <name>|admin list|grant <email>|revoke <email>
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
# Not ~/Library/LaunchAgents: on managed Macs that folder can be root-owned.
# launchd runs a plist from any path; the trade-off is no automatic start at
# login — run `install` again after a reboot.
AGENTS="$HOME/Library/Application Support/Mitro/launchd"
LOGS="$HOME/Library/Logs/Mitro"
DOMAIN="gui/$(id -u)"
SERVICES=(postgres redis api images web site tunnel)
TUNNEL_NAME=mitro
TUNNEL_CONFIG="$AGENTS/cloudflared.yml"
PATH_VALUE="/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin"

label() { echo "com.mitro.$1"; }
plist() { echo "$AGENTS/$(label "$1").plist"; }

program_args() {
  case "$1" in
    # Homebrew installs, run here because `brew services` also needs ~/Library/LaunchAgents.
    postgres) printf '<string>/bin/bash</string><string>%s</string>' "$AGENTS/postgres-run.sh" ;;
    redis) printf '<string>/opt/homebrew/opt/redis/bin/redis-server</string><string>/opt/homebrew/etc/redis.conf</string>' ;;
    # No `tsx watch` for the API: its watcher outlives a crashed server, so
    # launchd would never see the exit. After API code changes: `restart api`.
    api) printf '<string>%s</string><string>--env-file=.env</string><string>src/server.ts</string>' "$ROOT/node_modules/.bin/tsx" ;;
    images) printf '<string>%s</string><string>--env-file=.env</string><string>src/imageWorker.ts</string>' "$ROOT/node_modules/.bin/tsx" ;;
    web) printf '<string>%s</string><string>run</string><string>dev</string>' "$(command -v npm)" ;;
    site) printf '<string>%s</string><string>preview</string><string>--port</string><string>4173</string><string>--strictPort</string>' "$ROOT/node_modules/.bin/vite" ;;
    # Run from $AGENTS: macOS blocks launchd's bash from reading scripts under ~/Desktop.
    tunnel) printf '<string>/bin/bash</string><string>%s</string>' "$AGENTS/tunnel-run.sh" ;;
  esac
}

workdir() {
  case "$1" in
    postgres|redis) echo "/opt/homebrew/var" ;;
    api|images) echo "$ROOT/apps/api" ;;
    web|site) echo "$ROOT/apps/web" ;;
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
  if [ -f "$TUNNEL_CONFIG" ]; then
    awk '/hostname:/ { print "https://" $NF; exit }' "$TUNNEL_CONFIG"
    return
  fi
  # The newest URL in the log — each quick tunnel restart gets a fresh one.
  grep -aoE 'https://[a-z0-9-]+\.trycloudflare\.com' "$LOGS/tunnel.log" 2>/dev/null | tail -1
}

build_site() {
  (cd "$ROOT" && npm run build -w packages/shared && npm run build -w apps/web)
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
    cp "$ROOT/scripts/live/postgres-run.sh" "$AGENTS/postgres-run.sh"
    shift
    [ -d "$ROOT/apps/web/dist" ] || build_site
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
      [ -n "$(tunnel_url)" ] && grep -aqE "Registered tunnel connection|Registered connection" "$LOGS/tunnel.log" &&
        curl -s -o /dev/null --max-time 2 http://localhost:4000/health &&
        /opt/homebrew/opt/postgresql@16/bin/pg_isready -q -h localhost -p 5432 && break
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
    shift
    for svc in "${@:-${SERVICES[@]}}"; do
      launchctl kickstart -k "$DOMAIN/$(label "$svc")"
      echo "restarted $(label "$svc")"
    done
    ;;
  release)
    # Publish web changes to the public site (the dev server on :5173 hot-reloads on its own).
    build_site
    launchctl kickstart -k "$DOMAIN/$(label site)"
    echo "released; restart the API too (\`$0 restart api\`) if API code changed"
    ;;
  domain)
    # One-time: a named tunnel serving <name> and www.<name>. Needs `cloudflared tunnel login` first.
    name="${2:?usage: $0 domain <yourdomain.com>}"
    [ -f "$HOME/.cloudflared/cert.pem" ] || { echo "run \`cloudflared tunnel login\` first" >&2; exit 1; }
    cloudflared tunnel info "$TUNNEL_NAME" >/dev/null 2>&1 || cloudflared tunnel create "$TUNNEL_NAME"
    id="$(cloudflared tunnel list --output json | /usr/bin/python3 -c "import json,sys; print(next(t['id'] for t in json.load(sys.stdin) if t['name']=='$TUNNEL_NAME'))")"
    mkdir -p "$AGENTS"
    cat >"$TUNNEL_CONFIG" <<EOF
tunnel: $id
credentials-file: $HOME/.cloudflared/$id.json
protocol: http2
ingress:
  - hostname: $name
    service: http://localhost:4173
  - hostname: www.$name
    service: http://localhost:4173
  - service: http_status:404
EOF
    for host in "$name" "www.$name"; do
      cloudflared tunnel route dns --overwrite-dns "$TUNNEL_NAME" "$host"
    done
    "$0" install site tunnel
    ;;
  admin)
    # Role changes reach the user's session within 15 minutes (on the next token refresh).
    db_url="$(sed -n 's/^DATABASE_URL=//p' "$ROOT/apps/api/.env" | tr -d '"' | sed 's/?.*//')"
    psql_db() { /opt/homebrew/opt/postgresql@16/bin/psql "$db_url" -v ON_ERROR_STOP=1 -X -q "$@"; }
    case "${2:-list}" in
      list)
        psql_db -c 'SELECT email, "displayName", "createdAt"::date AS since FROM "User" WHERE role = '\''ADMIN'\'' ORDER BY "createdAt"'
        ;;
      grant|revoke)
        [ -n "${3:-}" ] || { echo "usage: $0 admin $2 <email>" >&2; exit 1; }
        role=$([ "$2" = grant ] && echo ADMIN || echo USER)
        updated="$(psql_db -tA -v email="$3" -v role="$role" <<'SQL'
UPDATE "User" SET role = :'role'::"UserRole" WHERE email = lower(trim(:'email')) RETURNING email || ' is now ' || role;
SQL
)"
        [ -n "$updated" ] && echo "$updated" || { echo "No account with email $3 (they need to sign up first)." >&2; exit 1; }
        ;;
      *) echo "usage: $0 admin list|grant <email>|revoke <email>" >&2; exit 1 ;;
    esac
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
    check site http://localhost:4173/
    url="$(tunnel_url)"
    if [ -n "$url" ]; then check public "$url/"; check public-api "$url/api/health"; else echo "  public   (no tunnel URL yet)"; fi
    ;;
  *)
    echo "usage: $0 install [svc…]|uninstall|status|url|restart [svc…]|logs [svc]|release|domain <name>|admin list|grant <email>|revoke <email>" >&2
    exit 1
    ;;
esac
