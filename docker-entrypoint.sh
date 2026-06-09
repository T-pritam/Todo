#!/bin/sh
# Apply pending DB migrations on container start, then launch the app.
set -e

PRISMA="node node_modules/prisma/build/index.js"

# Extract host/port from DATABASE_URL for the TCP check.
DB_HOST=$(node -e "try{const u=new URL(process.env.DATABASE_URL||'');process.stdout.write(u.hostname)}catch(e){process.stdout.write('postgres')}")
DB_PORT=$(node -e "try{const u=new URL(process.env.DATABASE_URL||'');process.stdout.write(u.port||'5432')}catch(e){process.stdout.write('5432')}")

echo "[entrypoint] Waiting for ${DB_HOST}:${DB_PORT} TCP..."
MAX=40
I=0
until nc -z "$DB_HOST" "$DB_PORT" 2>/dev/null; do
  I=$((I + 1))
  if [ "$I" -ge "$MAX" ]; then
    echo "[entrypoint] Timed out waiting for database TCP after ${MAX}s — starting anyway."
    break
  fi
  printf "[entrypoint] waiting (%d/%d)...\r" "$I" "$MAX"
  sleep 1
done

echo "[entrypoint] Database TCP OK. Running prisma migrate deploy..."
$PRISMA migrate deploy || echo "[entrypoint] migrate deploy failed — starting anyway."

echo "[entrypoint] Starting app: $*"
exec "$@"
