#!/bin/sh
set -eu
: "${BACKUP_DATABASE_URL:?Set a backup-role PostgreSQL connection URL}"
: "${BACKUP_DIRECTORY:?Set an encrypted backup destination}"
umask 077
mkdir -p "$BACKUP_DIRECTORY"
backup_file="$BACKUP_DIRECTORY/typing-erp-$(date -u +%Y%m%dT%H%M%SZ).dump"
pg_dump --dbname="$BACKUP_DATABASE_URL" --format=custom --file="$backup_file"
printf 'Backup created: %s\n' "$backup_file"
