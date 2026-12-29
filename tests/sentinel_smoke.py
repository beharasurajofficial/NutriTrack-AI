"""Exercise the incident lifecycle against CI's disposable Postgres and Mailpit."""
import json
import subprocess
import time
from urllib.request import urlopen


def sql(query):
    return subprocess.check_output([
        'docker', 'compose', 'exec', '-T', 'db', 'psql', '-U', 'nutritrack',
        '-d', 'nutritrack', '-Atq', '-v', 'ON_ERROR_STOP=1', '-c', query,
    ], text=True).strip()


def wait_for(predicate):
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        if predicate():
            return
        time.sleep(1)
    raise AssertionError('Sentinel did not complete the expected transition')


def alerts():
    with urlopen('http://127.0.0.1:8025/api/v1/messages', timeout=5) as response:
        messages = json.load(response)['messages']
    return [m for m in messages if m['Subject'] == 'NutriTrack Sentinel - MEAL_TOTAL_MISMATCH'
            and any(address['Address'] == 'sentinel@example.test' for address in m['To'])]


def main():
    wait_for(lambda: sql("SELECT to_regclass('public.sentinel_incidents') IS NOT NULL") == 't')
    owner = 'sentinel-fixture@example.test'
    meal = '00000000-0000-4000-8000-000000000025'
    sql(f"INSERT INTO pilot_owners(owner,account_id) VALUES ('{owner}',gen_random_uuid());"
        f"INSERT INTO meals(owner,id,meal_date,name,kcal) VALUES ('{owner}','{meal}',CURRENT_DATE,'Fixture',100);"
        f"INSERT INTO meal_items(owner,meal_id,position,name,kcal) VALUES ('{owner}','{meal}',0,'Fixture',200);")
    try:
        wait_for(lambda: sql("SELECT count(*) FROM sentinel_incidents WHERE code='MEAL_TOTAL_MISMATCH' AND alert_sent_at IS NOT NULL AND resolved_at IS NULL") == '1')
        wait_for(lambda: len(alerts()) == 1)
        time.sleep(4)
        assert len(alerts()) == 1, 'Repeated scans sent duplicate mail'
        sql(f"UPDATE meals SET kcal=200 WHERE owner='{owner}' AND id='{meal}'")
        wait_for(lambda: sql("SELECT count(*) FROM sentinel_incidents WHERE code='MEAL_TOTAL_MISMATCH' AND resolved_at IS NOT NULL") == '1')
        with urlopen('http://127.0.0.1:8080/api/v1/health', timeout=5) as response:
            assert json.load(response)['status'] == 'ok'
    finally:
        sql(f"DELETE FROM pilot_owners WHERE owner='{owner}'")
    print('Sentinel alert, deduplication, recovery and heartbeat verified')


if __name__ == '__main__':
    main()
