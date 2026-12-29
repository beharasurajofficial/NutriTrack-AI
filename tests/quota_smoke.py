"""Verify global quota rejection rolls back owner usage and async job creation."""
import os
import urllib.parse
import uuid
from pilot_smoke import csrf, multipart, request
from sentinel_smoke import sql


def main():
    login = urllib.parse.urlencode({"username": os.environ["PILOT_USERNAME"],
                                    "password": os.environ["PILOT_PASSWORD"]}).encode()
    request('/login', 'POST', login, 204,
            {**csrf(), 'Content-Type': 'application/x-www-form-urlencoded'})
    day = "(now() AT TIME ZONE 'UTC')::date"
    before = sql(f'SELECT COALESCE(sum(attempts),0) FROM analysis_usage WHERE utc_day={day}')
    prior = sql(f'SELECT attempts FROM global_analysis_usage WHERE utc_day={day}')
    sql(f'INSERT INTO global_analysis_usage VALUES ({day},300) ON CONFLICT(utc_day) DO UPDATE SET attempts=300')
    try:
        body, headers = multipart(description='Quota test')
        job = str(uuid.uuid4())
        request('/api/v1/analyses', 'POST', body, 429, headers)
        request('/api/v1/analyses?async=true&id=' + job, 'POST', body, 429, headers)
        assert sql(f'SELECT COALESCE(sum(attempts),0) FROM analysis_usage WHERE utc_day={day}') == before
        assert sql(f"SELECT count(*) FROM analysis_jobs WHERE id='{job}'") == '0'
        assert sql(f'SELECT attempts FROM global_analysis_usage WHERE utc_day={day}') == '300'
    finally:
        if prior:
            sql(f'UPDATE global_analysis_usage SET attempts={int(prior)} WHERE utc_day={day}')
        else:
            sql(f'DELETE FROM global_analysis_usage WHERE utc_day={day}')
    print('Global quota rejection and transaction rollback verified')


if __name__ == '__main__':
    main()
