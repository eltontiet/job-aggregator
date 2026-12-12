#!/bin/sh
set -e

# If a command was passed (e.g. `docker compose run --rm app node prisma/seed.mjs`),
# run it directly without touching the schema.
if [ "$#" -gt 0 ]; then
  exec "$@"
fi

# Pre-1.0 workflow: push the Prisma schema to the DB on each start.
# Swap this for `npx prisma migrate deploy` once the schema stabilises.
echo "Applying database schema (prisma db push)..."
npx prisma db push --skip-generate --accept-data-loss

exec npm start
