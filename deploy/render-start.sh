#!/usr/bin/env bash
set -euo pipefail
cd /app
export NEXUS_ORIGIN="${RENDER_EXTERNAL_URL:?Render external HTTPS URL is required}"
export PORT=3000
export NODE_ENV=production
# Free Render instances sleep; no background automation guarantee.
export NEXUS_WORKERS=off
node --import tsx deploy/render-migrate.ts
exec node deploy/entrypoint.mjs
