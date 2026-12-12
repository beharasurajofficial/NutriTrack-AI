import http.cookiejar
import json
import os
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = "http://127.0.0.1:8080"
MEALS = "/api/v1/meals"
DAY = "2026-12-12"
CLIENT = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
)


def request(path, method="GET", body=None, expected=200, headers=None):
    req = urllib.request.Request(BASE + path, body, headers or {}, method=method)
    try:
        response = CLIENT.open(req, timeout=5)
    except urllib.error.HTTPError as error:
        response = error
    with response:
        assert response.status == expected, (method, path, response.status, expected)
        payload = response.read()
        return json.loads(payload) if payload and expected == 200 else None


def csrf():
    token = request("/api/v1/csrf")
    return {token["headerName"]: token["token"]}


def main():
    for _ in range(60):
        try:
            csrf()
            break
        except (urllib.error.URLError, AssertionError):
            time.sleep(1)
    else:
        raise RuntimeError("Pilot API did not start")

    listing = MEALS + "?date=" + DAY
    request(listing, expected=401)
    login = urllib.parse.urlencode({
        "username": os.environ["PILOT_USERNAME"],
        "password": os.environ["PILOT_PASSWORD"],
    }).encode()
    request("/login", "POST", login, 204, {
        **csrf(), "Content-Type": "application/x-www-form-urlencoded"
    })
    meal = {"id": str(uuid.uuid4()), "date": DAY, "name": "Dal", "kcal": 230.5}
    body = json.dumps(meal).encode()
    request(MEALS, "POST", body, 403, {"Content-Type": "application/json"})
    headers = {**csrf(), "Content-Type": "application/json"}
    assert request(MEALS, "POST", body, headers=headers) == meal
    assert request(MEALS, "POST", body, headers=headers) == meal
    request(MEALS, "POST", json.dumps({**meal, "kcal": 1}).encode(), 409, headers)
    assert request(listing) == [meal]
    request(MEALS + "/" + meal["id"], "DELETE", expected=204, headers=csrf())
    assert request(listing) == []
    request("/logout", "POST", expected=204, headers=csrf())
    request(listing, expected=401)


if __name__ == "__main__":
    main()
