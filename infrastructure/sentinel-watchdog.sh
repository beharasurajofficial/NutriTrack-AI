#!/usr/bin/env bash
set -euo pipefail
umask 077
state=/var/lib/nutritrack-sentinel
mkdir -p "$state"
recipient="${PILOT_SENTINEL_EMAIL:-beharasurajofficial@gmail.com}"
sender="${AUTH_FROM:-beharasurajofficial@gmail.com}"
now=$(date +%s)
if [[ ! -f "$state/installed" ]]; then printf '%s\n' "$now" > "$state/installed"; fi

check() {
    local code="$1" bad="$2" message="$3" count=0
    if [[ "$bad" == false ]]; then
        rm -f -- "$state/$code.count" "$state/$code.alerted"
        return
    fi
    if [[ -f "$state/$code.count" ]]; then read -r count < "$state/$code.count"; fi
    count=$((count+1))
    printf '%s\n' "$count" > "$state/$code.count"
    if (( count < 2 )) || [[ -f "$state/$code.alerted" ]]; then return; fi
    if aws sesv2 send-email --region ap-south-1 --from-email-address "$sender" \
        --destination "ToAddresses=$recipient" \
        --content "$(python3 -c 'import json,sys; print(json.dumps({"Simple":{"Subject":{"Data":sys.argv[1]},"Body":{"Text":{"Data":sys.argv[2]}}}}))' "NutriTrack Sentinel - $code" "$message")" >/dev/null; then
        touch "$state/$code.alerted"
        echo "SENTINEL_WATCHDOG_ALERT_SENT code=$code"
    else
        echo "SENTINEL_WATCHDOG_ALERT_RETRY code=$code" >&2
    fi
}

unavailable=false
if ! curl --max-time 10 -fsS http://127.0.0.1:8080/api/v1/health >/dev/null; then unavailable=true; fi
check APPLICATION_HEARTBEAT_MISSING "$unavailable" "The local application heartbeat failed twice. Check the app and database containers and CloudWatch logs."
last=$(cat "$state/installed")
if [[ -f /opt/nutritrack/.backup-last-success ]]; then read -r last < /opt/nutritrack/.backup-last-success; fi
stale=false
if [[ ! "$last" =~ ^[0-9]+$ ]] || (( now-last > 129600 )); then stale=true; fi
check BACKUP_STALE "$stale" "No successful daily encrypted database backup has been recorded within 36 hours. Check the backup service and S3."
