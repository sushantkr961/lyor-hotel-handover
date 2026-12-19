#!/usr/bin/env bash
# One-time local setup: creates the app and test databases on your local Postgres,
# points .env.local at them (keeping any API key already there) and creates the tables.
#
#   pnpm db:setup                  # databases lyor_handover + lyor_handover_test
#   pnpm db:setup my_db_name       # custom name
#
# Uses your Mac user by default (Postgres.app / Homebrew). Override with PGUSER, PGPASSWORD, PGHOST, PGPORT.
set -euo pipefail

DB="${1:-lyor_handover}"
TEST_DB="${DB}_test"
HOST="${PGHOST:-localhost}"
PORT="${PGPORT:-5432}"
USER_NAME="${PGUSER:-$(whoami)}"

# Postgres.app keeps its tools here if they aren't on PATH yet
if ! command -v psql >/dev/null 2>&1 && [ -d /Applications/Postgres.app/Contents/Versions/latest/bin ]; then
  export PATH="/Applications/Postgres.app/Contents/Versions/latest/bin:$PATH"
fi
for tool in psql createdb pg_isready; do
  command -v "$tool" >/dev/null 2>&1 || { echo "✗ '$tool' not found. Install Postgres (Postgres.app or 'brew install postgresql@17') and try again."; exit 1; }
done

if ! pg_isready -h "$HOST" -p "$PORT" -q; then
  echo "✗ Postgres isn't answering on $HOST:$PORT. Start it (Postgres.app → Start, or 'brew services start postgresql@17') and try again."
  exit 1
fi
echo "✓ Postgres is running on $HOST:$PORT (user: $USER_NAME)"

exists() {
  psql -h "$HOST" -p "$PORT" -U "$USER_NAME" -d postgres -Atc "select 1 from pg_database where datname = '$1'" | grep -q 1
}
for d in "$DB" "$TEST_DB"; do
  if exists "$d"; then
    echo "✓ Database $d already exists"
  else
    createdb -h "$HOST" -p "$PORT" -U "$USER_NAME" "$d"
    echo "✓ Created database $d"
  fi
done

AUTH="$USER_NAME"
[ -n "${PGPASSWORD:-}" ] && AUTH="$USER_NAME:$PGPASSWORD"
URL="postgres://$AUTH@$HOST:$PORT/$DB"
TEST_URL="postgres://$AUTH@$HOST:$PORT/$TEST_DB"

# Write or update .env.local without touching other lines (e.g. GOOGLE_GENERATIVE_AI_API_KEY)
touch .env.local
set_var() {
  local key="$1" value="$2"
  if grep -q "^$key=" .env.local; then
    tmp="$(mktemp)"; grep -v "^$key=" .env.local > "$tmp"; echo "$key=$value" >> "$tmp"; cat "$tmp" > .env.local; rm -f "$tmp"
  else
    echo "$key=$value" >> .env.local
  fi
}
set_var DATABASE_URL "$URL"
set_var TEST_DATABASE_URL "$TEST_URL"
grep -q "^AI_MODEL=" .env.local || set_var AI_MODEL "gemini-3.5-flash-lite"
grep -q "^GOOGLE_GENERATIVE_AI_API_KEY=" .env.local || set_var GOOGLE_GENERATIVE_AI_API_KEY ""
echo "✓ .env.local points at $DB"

pnpm db:migrate
echo
echo "All set. Run 'pnpm dev' and open http://localhost:3000 (the 3:45 pm records load on first visit)."
