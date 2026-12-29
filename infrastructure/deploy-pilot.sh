#!/usr/bin/env bash
set -euo pipefail
# Run through SSM on the existing pilot host. Arguments contain only release metadata.
revision="$1"
app_digest="$2"
ai_digest="$3"
compose_b64="$4"
backup_b64="$5"
watchdog_b64="$6"
service_b64="$7"
timer_b64="$8"
[[ "$revision" =~ ^[0-9a-f]{40}$ ]]
[[ "$app_digest" =~ ^sha256:[0-9a-f]{64}$ ]]
[[ "$ai_digest" =~ ^sha256:[0-9a-f]{64}$ ]]
cd /opt/nutritrack
exec 9>.release.lock
flock -n 9
umask 077
stage="$(mktemp -d /opt/nutritrack/.release.XXXXXX)"
export DOCKER_CONFIG="$stage"
trap 'rm -f "$stage/dump" "$stage/config.json" "$stage/compose.yaml" "$stage/env" "$stage/backup-pilot.sh" "$stage/watchdog.sh" "$stage/watchdog.service" "$stage/watchdog.timer"; rmdir "$stage"' EXIT
test -s /etc/nutritrack/secrets/jwt_secret
test "$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' nutritrack-pilot-db-1)" = nutritrack-pilot_pilot-db
docker exec nutritrack-pilot-db-1 pg_dump -U nutritrack -d nutritrack -Fc > "$stage/dump"
aws s3 cp "$stage/dump" "s3://nutritrack-pilot-backups-054041090758/backups/pre-${revision:0:7}-$(date -u +%Y%m%dT%H%M%SZ).dump" --region ap-south-1 --sse AES256 --only-show-errors
printf '%s' "$compose_b64" | base64 -d > "$stage/compose.yaml"
printf '%s' "$backup_b64" | base64 -d > "$stage/backup-pilot.sh"
bash -n "$stage/backup-pilot.sh"
printf '%s' "$watchdog_b64" | base64 -d > "$stage/watchdog.sh"
printf '%s' "$service_b64" | base64 -d > "$stage/watchdog.service"
printf '%s' "$timer_b64" | base64 -d > "$stage/watchdog.timer"
bash -n "$stage/watchdog.sh"
registry=054041090758.dkr.ecr.ap-south-1.amazonaws.com
sed -e "s|^PILOT_IMAGE=.*|PILOT_IMAGE=$registry/nutritrack-pilot@$app_digest|" \
    -e "s|^PILOT_AI_IMAGE=.*|PILOT_AI_IMAGE=$registry/nutritrack-pilot@$ai_digest|" .env > "$stage/env"
grep -Fqx "PILOT_IMAGE=$registry/nutritrack-pilot@$app_digest" "$stage/env"
grep -Fqx "PILOT_AI_IMAGE=$registry/nutritrack-pilot@$ai_digest" "$stage/env"
aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin "$registry" >/dev/null
release() { docker compose --env-file "$stage/env" -f "$stage/compose.yaml" "$@"; }
release config --quiet
release pull --quiet app ai-service
if release up -d --no-deps --wait app ai-service; then
    for attempt in $(seq 1 45); do
        if curl --max-time 5 -fsS https://nutritrack.100-61-193-138.sslip.io/api/v1/session 2>/dev/null | grep -q '"authenticated":false' &&
            curl --max-time 5 -fsS http://127.0.0.1:8080/api/v1/health >/dev/null &&
            [[ "$(docker inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' nutritrack-pilot-app-1 nutritrack-pilot-ai-service-1 | grep -Fc "$revision")" = 2 ]]; then
            cp .env .env.previous
            cp compose.pilot.yaml compose.previous.yaml
            mv "$stage/env" .env
            mv "$stage/compose.yaml" compose.pilot.yaml
            install -m 700 "$stage/backup-pilot.sh" backup-pilot.sh
            install -m 700 "$stage/watchdog.sh" sentinel-watchdog.sh
            install -m 644 "$stage/watchdog.service" /etc/systemd/system/nutritrack-sentinel-watchdog.service
            install -m 644 "$stage/watchdog.timer" /etc/systemd/system/nutritrack-sentinel-watchdog.timer
            systemctl daemon-reload
            systemctl enable --now nutritrack-sentinel-watchdog.timer
            systemctl is-active --quiet nutritrack-sentinel-watchdog.timer
            echo "Verified release $revision"
            exit 0
        fi
        sleep 2
    done
fi
docker compose -f compose.pilot.yaml up -d --no-deps app ai-service
echo "Release failed. Previous images restored." >&2
exit 1
