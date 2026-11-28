#!/bin/bash
set -euo pipefail
umask 077
cd /opt/typing-center-erp
exec 8>/var/lock/typing-erp-backup.lock
flock -w 300 8
export RELEASE_SHA
RELEASE_SHA=$(cat .current-release)
compose() { docker compose --env-file .env -f compose.production.yaml "$@"; }
mkdir -p backups
stamp=$(date -u +%Y%m%dT%H%M%SZ)
backup="backups/$stamp.dump"
compose exec -T db pg_dump -U postgres -d typing_center_erp -Fc > "$backup.partial"
compose exec -T db pg_restore --list < "$backup.partial" >/dev/null
mv "$backup.partial" "$backup"
docker run --rm --network none -v typing_erp_private_uploads:/uploads:ro --entrypoint tar "ghcr.io/hashiqvh/typing-center-erp-tools:$RELEASE_SHA" -czf - -C /uploads . > "backups/$stamp.uploads.tar.gz.partial"
mv "backups/$stamp.uploads.tar.gz.partial" "backups/$stamp.uploads.tar.gz"
# Only completed backup files are retained/pruned. Off-server replication is separate.
find backups -type f \( -name '*.dump' -o -name '*.uploads.tar.gz' \) -mtime +7 -delete
printf 'Database and upload backup completed: %s\n' "$stamp"
