#!/bin/sh
# Container entry point: apply migrations (idempotent), optionally seed demo data, then start Next.js.
set -e
# On Render the public URL is provided as RENDER_EXTERNAL_URL; it decides secure cookies and HTTPS-only headers.
export NEXT_PUBLIC_APP_URL="${NEXT_PUBLIC_APP_URL:-$RENDER_EXTERNAL_URL}"
node_modules/.bin/tsx scripts/migrate.ts
if [ "$SEED_DEMO_IF_EMPTY" = "true" ]; then node_modules/.bin/tsx scripts/seed-if-empty.ts; fi
exec node_modules/.bin/next start -H 0.0.0.0 -p "${PORT:-3000}"
