#!/usr/bin/env bash
set -euo pipefail
cd /opt/nutritrack
exec 9>.release.lock
flock -w 600 9
umask 077
dump="$(mktemp)"
trap 'rm -f -- "$dump"' EXIT
docker exec nutritrack-pilot-db-1 pg_dump -U nutritrack -d nutritrack -Fc \
    --exclude-table-data=public.auth_sessions --exclude-table-data=public.refresh_tokens \
    --exclude-table-data=public.auth_links --exclude-table-data=public.auth_limits \
    --exclude-table-data=public.capture_sessions --exclude-table-data=public.analysis_jobs --exclude-table-data=public.meal_photo_links \
    --exclude-table-data=public.pilot_invites > "$dump"
test -s "$dump"
key="backups/daily-$(date -u +%Y%m%dT%H%M%SZ).dump"
aws s3 cp "$dump" "s3://nutritrack-pilot-backups-054041090758/$key" --region ap-south-1 --sse AES256 --only-show-errors
date +%s > .backup-last-success.tmp
mv .backup-last-success.tmp .backup-last-success
echo "Encrypted database backup uploaded: $key"
