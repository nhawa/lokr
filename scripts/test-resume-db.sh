#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${LOKR_TEST_DATABASE_URL:-}" ]]; then
  echo "LOKR_TEST_DATABASE_URL must name a dedicated test database." >&2
  exit 1
fi

if [[ "$LOKR_TEST_DATABASE_URL" == *"localhost"* || "$LOKR_TEST_DATABASE_URL" == *"127.0.0.1"* ]]; then
  echo "Run migrations against the dedicated test database before this command." >&2
else
  echo "LOKR_TEST_DATABASE_URL must point to a local dedicated test database." >&2
  exit 1
fi

export DATABASE_URL="$LOKR_TEST_DATABASE_URL"
pnpm --filter @lokr/web test:db
