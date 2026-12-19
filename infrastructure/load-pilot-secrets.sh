#!/usr/bin/env bash
set -euo pipefail
umask 077
secret_dir="/etc/nutritrack/secrets"
if [[ "${EUID}" -ne 0 ]]; then
    echo "Run on the AWS pilot instance as root via Systems Manager." >&2
    exit 1
fi
install -d -m 0700 "$secret_dir"
stage="$(mktemp -d "$secret_dir/stage.XXXXXXXX")"
trap 'rm -f -- "$stage/postgres_password" "$stage/pilot_password_hash" "$stage/jwt_secret"; rmdir -- "$stage"' EXIT
aws secretsmanager get-secret-value --region ap-south-1 --secret-id nutritrack/pilot \
    --query SecretString --output text | python3 -c '
import base64
import json
import pathlib
import re
import sys

secret = json.load(sys.stdin)
target = pathlib.Path(sys.argv[1])
for key in ("JWT_SECRET",):
    value = secret.get(key)
    if not isinstance(value, str) or not value or any(c in value for c in "\r\n\x00"):
        raise SystemExit("Invalid or missing " + key)
    if key == "JWT_SECRET" and len(base64.b64decode(value, validate=True)) < 32:
        raise SystemExit("JWT key too short")
    (target / key.lower()).write_text(value, encoding="utf-8")
password = secret.get("POSTGRES_PASSWORD", "")
pilot_hash = secret.get("PILOT_PASSWORD_HASH", "")
if not isinstance(password, str) or not password or any(c in password for c in "\r\n\x00"):
    raise SystemExit("Invalid or missing POSTGRES_PASSWORD")
if not isinstance(pilot_hash, str) or not re.fullmatch(r"\{bcrypt\}\$2[aby]\$[0-9]{2}\$[./A-Za-z0-9]{53}", pilot_hash):
    raise SystemExit("Invalid or missing PILOT_PASSWORD_HASH")
(target / "postgres_password").write_text(password, encoding="utf-8")
(target / "pilot_password_hash").write_text(pilot_hash, encoding="utf-8")
' "$stage"
if [[ -e "$secret_dir/postgres_password" ]] && ! cmp -s "$stage/postgres_password" "$secret_dir/postgres_password"; then
    echo "Rotate the existing PostgreSQL user's password before changing its secret file." >&2
    exit 1
fi
for file in postgres_password pilot_password_hash jwt_secret; do
    chown root:10001 "$stage/$file"
    chmod 0440 "$stage/$file"
    mv -f -- "$stage/$file" "$secret_dir/$file"
done
echo "Pilot secret files installed."
