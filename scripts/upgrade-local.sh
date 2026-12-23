#!/usr/bin/env bash
# Run from an existing local Nexus project with the cumulative ZIP as argument.
set -euo pipefail
umask 077
archive="${1:?Usage: upgrade-local.sh /absolute/path/to/cumulative.zip}"
[[ -f "$archive" && -f package.json && -f server.ts && -d backend ]] || { echo "Open the existing Nexus project and supply its update ZIP."; exit 1; }
project="$(pwd -P)"
node -e 'if(require("./package.json").name!=="nexus-ai-company")process.exit(1)'
if [[ -n "${DATABASE_URL:-}" || ( -n "${NEXUS_DATA:-}" && "${NEXUS_DATA}" != ".nexus" ) ]]; then
  echo "Custom database/data location detected. Back up and migrate it separately before applying the update."
  exit 1
fi
unzip -tq "$archive" >/dev/null
command -v lsof >/dev/null
port="${PORT:-3000}"
pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN || true)"
if [[ -n "$pids" ]]; then
  if [[ ! "$pids" =~ ^[0-9]+$ ]]; then
    echo "Multiple listeners; stop the existing Nexus server manually."; exit 1
  fi
  commandline="$(ps -p "$pids" -o command=)"
  cwd="$(lsof -a -p "$pids" -d cwd -Fn | sed -n 's/^n//p')"
  if [[ "$cwd" != "$project" || "$commandline" != *"node --import tsx server.ts"* ]]; then
    echo "Port $port belongs to a different process. Nothing was stopped."; exit 1
  fi
  echo "Stopping the existing Nexus server gracefully."
  kill -TERM "$pids"
  for ((i=0;i<30;i++)); do
    if ! kill -0 "$pids" 2>/dev/null; then break; fi
    sleep 1
  done
  if kill -0 "$pids" 2>/dev/null || lsof -tiTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Server still active; upgrade cancelled. Stop it manually."; exit 1
  fi
fi
backup_dir="$HOME/nexus-backups"
mkdir -p "$backup_dir"
backup="$(mktemp "$backup_dir/nexus-before-upgrade-XXXXXXXX")"
tar --exclude='./node_modules' --exclude='./.git' --exclude='./.terraform' -czf "$backup" .
echo "Private pre-upgrade backup: $backup"
# Only the shipped project source is in the archive; local data and secrets are not replaced.
unzip -o "$archive"
npm ci
npm run check
exec bash scripts/start-local-ai.sh
