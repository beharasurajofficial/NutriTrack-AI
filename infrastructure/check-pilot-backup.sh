#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${PILOT_IMAGE:?Set the approved ECR image digest used by the running Compose project}"
: "${PILOT_BACKUP_BUCKET:?Set the approved pilot backup bucket}"
compose=(docker compose -f "$(dirname "${BASH_SOURCE[0]}")/compose.pilot.yaml")
dump="$(mktemp)"
download="$(mktemp)"
test_db="nutritrack_restore_$(date -u +%s)_$$"
created=false
cleanup() {
    if [[ "$created" == true ]]; then
        "${compose[@]}" exec -T --user postgres db dropdb -U nutritrack --if-exists "$test_db" ||
            echo "Restore database requires cleanup: $test_db" >&2
    fi
    rm -f -- "$dump" "$download"
}
trap cleanup EXIT
destination="s3://$PILOT_BACKUP_BUCKET/backups/$test_db.dump"
"${compose[@]}" exec -T --user postgres db pg_dump -U nutritrack -d nutritrack -Fc \
    --exclude-table-data=public.capture_sessions > "$dump"
aws s3 cp "$dump" "$destination" --region ap-south-1 --sse AES256 --only-show-errors
aws s3 cp "$destination" "$download" --region ap-south-1 --only-show-errors
cmp -s "$dump" "$download"
"${compose[@]}" exec -T --user postgres db createdb -U nutritrack "$test_db"
created=true
"${compose[@]}" exec -T --user postgres db pg_restore -U nutritrack -d "$test_db" \
    --exit-on-error --single-transaction < "$download"
"${compose[@]}" exec -T --user postgres db psql -U nutritrack -d "$test_db" -v ON_ERROR_STOP=1 \
    -c 'SELECT count(*) FROM flyway_schema_history; SELECT count(*) FROM meals; SELECT count(*) FROM workouts; SELECT count(*) FROM weight_logs;'
printf 'Backup restored successfully from %s\n' "$destination"
