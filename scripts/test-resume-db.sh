#!/usr/bin/env bash
set -euo pipefail

if [[ -f .env ]]; then
  set -a
  source .env
  set +a
fi

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL must be configured in .env or the environment." >&2
  exit 1
fi

case "$DATABASE_URL" in
  *"localhost"*|*"127.0.0.1"*) ;;
  *)
    echo "DATABASE_URL must point to a local database for this command." >&2
    exit 1
    ;;
esac

pnpm --filter @lokr/web test:db
