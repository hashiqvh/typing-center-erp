#!/bin/bash
set -euo pipefail
cd /opt/typing-center-erp
exec 9>/var/lock/typing-erp-domains.lock
flock -n 9 || exit 0
export RELEASE_SHA
RELEASE_SHA=$(cat .current-release)
docker compose --env-file .env -f compose.production.yaml run --rm --no-deps tools npx tsx scripts/reverify-domains.ts
