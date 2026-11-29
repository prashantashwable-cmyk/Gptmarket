#!/bin/sh
# Container entry point: apply migrations (idempotent), optionally seed demo data, then start Next.js.
set -e
node_modules/.bin/tsx scripts/migrate.ts
if [ "$SEED_DEMO_IF_EMPTY" = "true" ]; then node_modules/.bin/tsx scripts/seed-if-empty.ts; fi
exec node_modules/.bin/next start -H 0.0.0.0 -p "${PORT:-3000}"
