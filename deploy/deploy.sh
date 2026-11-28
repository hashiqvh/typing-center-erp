#!/bin/bash
set -euo pipefail
umask 077
cd /opt/typing-center-erp
exec 9>/var/lock/typing-erp-deploy.lock
flock -w 600 9
release="${SSH_ORIGINAL_COMMAND:-${1:-}}"
[[ "$release" =~ ^[a-f0-9]{40}$ ]] || { echo 'Expected a full Git commit SHA'; exit 2; }
export RELEASE_SHA="$release"
export DOCKER_CONFIG
DOCKER_CONFIG=$(mktemp -d)
trap 'rm -rf "$DOCKER_CONFIG"' EXIT
# The short-lived Actions token arrives only on stdin, not in command arguments.
docker login ghcr.io -u hashiqvh --password-stdin >/dev/null
compose() { docker compose --env-file .env -f compose.production.yaml "$@"; }
previous=$(cat .current-release 2>/dev/null || true)
compose pull app tools db proxy
compose up -d --wait db
if [[ -n "$previous" ]]; then
  /usr/local/sbin/typing-erp-backup
fi
# Schema migrations must remain backward compatible with the previous application image.
compose run --rm --no-deps tools sh -c 'npm run db:migrate && npx tsx scripts/apply-grants.ts'
if ! compose up -d --no-deps --wait --wait-timeout 180 app; then
  echo 'Application health check failed.'
  if [[ -n "$previous" ]]; then
    export RELEASE_SHA="$previous"
    compose up -d --no-deps --wait --wait-timeout 180 app
    echo 'Previous application restored. Database migrations were NOT reversed.'
  fi
  exit 1
fi
compose up -d --no-deps proxy
printf '%s\n' "$previous" > .previous-release
printf '%s\n' "$release" > .current-release
printf 'Deployed %s\n' "$release"
