#!/bin/sh
set -e
# Apply database migrations, create/update the host account, then start.
npx prisma migrate deploy
npx tsx prisma/seed.ts
exec npx tsx server/index.ts
