import http.cookiejar
import json
import os
from pathlib import Path
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = os.environ.get("PILOT_BASE_URL", "http://127.0.0.1:8080").rstrip("/")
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


def multipart(description="", photo=None):
    boundary = uuid.uuid4().hex
    data = (
        f'--{boundary}\r\nContent-Disposition: form-data; name="description"\r\n\r\n'
        f'{description}\r\n'
    ).encode()
    if photo is not None:
        data += (
            f'--{boundary}\r\nContent-Disposition: form-data; name="photo"; filename="meal.png"\r\n'
            'Content-Type: image/png\r\n\r\n'
        ).encode() + photo + b'\r\n'
    return data + f'--{boundary}--\r\n'.encode(), {
        **csrf(), "Content-Type": "multipart/form-data; boundary=" + boundary
    }


def check_analysis():
    path = "/api/v1/analyses"
    body, headers = multipart(description="Dal and rice")
    assert request(path, "POST", body, headers=headers) == {
        "name": "Dal and rice", "kcal": None, "notes": "", "source": "mock"
    }
    photo = Path("frontend/public/icon-192.png").read_bytes()
    body, headers = multipart(photo=photo)
    assert request(path, "POST", body, headers=headers)["name"] == "Meal photo"
    body, headers = multipart(photo=b"not an image")
    request(path, "POST", body, 400, headers)
    body, headers = multipart()
    request(path, "POST", body, 400, headers)


def check_fitness():
    for endpoint, fields, invalid in [
        ("/api/v1/workouts", {"activity": "Strength training", "minutes": 40, "sets": 3, "reps": 10, "loadKg": 20}, {"minutes": 0}),
        ("/api/v1/weights", {"kg": 70.25}, {"kg": -1}),
    ]:
        entry = {"id": str(uuid.uuid4()), "date": DAY, **fields}
        body = json.dumps(entry).encode()
        headers = {**csrf(), "Content-Type": "application/json"}
        assert request(endpoint, "POST", body, headers=headers) == entry
        assert request(endpoint, "POST", body, headers=headers) == entry
        request(endpoint, "POST", json.dumps({**entry, **invalid}).encode(), 400, headers)
        listing = endpoint + "?date=" + DAY
        assert request(listing) == [entry]
        if endpoint == "/api/v1/weights":
            assert request(endpoint + "/trend?date=" + DAY) == [{"date": DAY, "kg": entry["kg"]}]
        request(endpoint + "/" + entry["id"], "DELETE", expected=204, headers=csrf())
        assert request(listing) == []


def check_accounts(operator_login):
    headers = {**csrf(), "Content-Type": "application/json"}
    code = request("/api/v1/invites", "POST", headers=headers)["code"]
    owner_entry = {"id": str(uuid.uuid4()), "date": DAY, "name": "Operator-only meal", "kcal": 100}
    request(MEALS, "POST", json.dumps(owner_entry).encode(), headers=headers)
    request("/logout", "POST", expected=204, headers=csrf())
    email = f"pilot-{uuid.uuid4().hex}@example.test"
    password = uuid.uuid4().hex
    registration = json.dumps({"email": email, "password": password, "code": code}).encode()
    headers = {**csrf(), "Content-Type": "application/json"}
    request("/api/v1/auth/register", "POST", registration, 201, headers)
    request("/api/v1/auth/register", "POST", registration, 400, headers)
    request("/login", "POST", urllib.parse.urlencode({
        "username": email.upper(), "password": password
    }).encode(), 204, {**csrf(), "Content-Type": "application/x-www-form-urlencoded"})
    assert request("/api/v1/account") == {"operator": False}
    assert request(MEALS + "?date=" + DAY) == []
    request(MEALS + "/" + owner_entry["id"], "DELETE", expected=404, headers=csrf())
    request("/api/v1/invites", "POST", expected=403, headers=csrf())
    profile = {"displayName": "Pilot participant", "timeZone": "Asia/Kolkata", "dailyKcal": 2000}
    headers = {**csrf(), "Content-Type": "application/json"}
    assert request("/api/v1/profile", "PUT", json.dumps(profile).encode(), headers=headers) == profile
    assert request("/api/v1/profile") == profile
    exported = request("/api/v1/account/export")
    assert exported["account"] == email and exported["profile"] == profile
    assert exported["meals"] == []
    assert set(exported) == {"version", "account", "profile", "nutritionGoals", "meals", "workouts", "weights", "activity"}
    new_password = uuid.uuid4().hex
    request("/api/v1/account/password", "POST", json.dumps({"currentPassword": "wrong-password", "newPassword": new_password}).encode(), 400, headers)
    request("/api/v1/account/password", "POST", json.dumps({"currentPassword": password, "newPassword": new_password}).encode(), 204, headers)
    assert request("/api/v1/session") == {"authenticated": False}
    for submitted, status in ((password, 401), (new_password, 204)):
        request("/login", "POST", urllib.parse.urlencode({"username": email, "password": submitted}).encode(), status,
                {**csrf(), "Content-Type": "application/x-www-form-urlencoded"})
    request("/logout", "POST", expected=204, headers=csrf())
    request("/login", "POST", operator_login, 204, {
        **csrf(), "Content-Type": "application/x-www-form-urlencoded"
    })
    assert request("/api/v1/profile")["displayName"] == ""
    request(MEALS + "/" + owner_entry["id"], "DELETE", expected=204, headers=csrf())


def check_nutrition():
    goals = {"heightCm": 175, "age": 30, "equation": "MALE", "activityFactor": 1.2,
             "proteinTargetG": 100, "fatTargetG": 60}
    headers = {**csrf(), "Content-Type": "application/json"}
    request("/api/v1/goals", "PUT", json.dumps({**goals, "maintenanceKcal": 2000}).encode(), 400, headers)
    assert request("/api/v1/goals", "PUT", json.dumps(goals).encode(), headers=headers)["heightCm"] == 175
    weight = {"id": str(uuid.uuid4()), "date": DAY, "kg": 70.25}
    request("/api/v1/weights", "POST", json.dumps(weight).encode(), headers=headers)
    meal = {"id": str(uuid.uuid4()), "date": DAY, "name": "Dal", "kcal": 230, "proteinG": 12, "carbsG": 30,
            "sourceKind": "catalog", "sourceRef": "172421", "portionGrams": 200}
    assert request(MEALS, "POST", json.dumps(meal).encode(), headers=headers) == meal
    path = "/api/v1/dashboard?date=" + DAY
    summary = request(path)
    assert summary["day"]["incomplete"] == 1
    assert summary["day"]["fatG"] is None
    assert summary["expenditureKcal"] == 1982
    assert summary["balanceKcal"] == -1752
    report = request(f"/api/v1/analytics?start={DAY}&end={DAY}")
    assert report["loggedDays"] == 1 and report["averageLoggedKcal"] == 230
    assert report["weights"][0]["kg"] == 70.25
    sleep = {"id": str(uuid.uuid4()), "date": DAY, "kind": "SLEEP", "startMinute": 0, "durationMinutes": 60}
    walking = {"id": str(uuid.uuid4()), "date": DAY, "kind": "WALKING", "startMinute": 600,
               "durationMinutes": 30, "met": 3}
    steps = {"id": str(uuid.uuid4()), "date": DAY, "kind": "STEPS", "steps": 5000}
    for activity in (sleep, walking, steps):
        assert request("/api/v1/activity", "POST", json.dumps(activity).encode(), headers=headers)["id"] == activity["id"]
    request("/api/v1/activity", "POST", json.dumps({**walking, "id": str(uuid.uuid4())}).encode(), 409, headers)
    assert request(path)["expenditureKcal"] == 1982
    request("/api/v1/goals", "PUT", json.dumps({**goals, "componentMode": True}).encode(), headers=headers)
    assert request(path)["expenditureKcal"] == 1747
    for activity in (sleep, walking, steps):
        request("/api/v1/activity/" + activity["id"], "DELETE", expected=204, headers=csrf())
    request("/api/v1/assistant", "POST", json.dumps({"date": DAY, "topic": "MACROS"}).encode(), 503, headers)
    meal["fatG"] = 4
    assert request(MEALS + "/" + meal["id"], "PUT", json.dumps(meal).encode(), headers=headers) == meal
    assert request(path)["day"]["incomplete"] == 0
    request(MEALS + "/" + meal["id"], "DELETE", expected=204, headers=csrf())
    request("/api/v1/weights/" + weight["id"], "DELETE", expected=204, headers=csrf())
    request("/api/v1/goals", "PUT", b"{}", headers=headers)


def main():
    for _ in range(60):
        try:
            csrf()
            break
        except (OSError, AssertionError):
            time.sleep(1)
    else:
        raise RuntimeError("Pilot API did not start")

    listing = MEALS + "?date=" + DAY
    assert request("/api/v1/session") == {"authenticated": False}
    request(listing, expected=401)
    request("/api/v1/assistant", "POST", expected=403)
    request("/api/v1/foods/barcodes/3017620422003", expected=401)
    login = urllib.parse.urlencode({
        "username": os.environ["PILOT_USERNAME"],
        "password": os.environ["PILOT_PASSWORD"],
    }).encode()
    request("/login", "POST", login, 204, {
        **csrf(), "Content-Type": "application/x-www-form-urlencoded"
    })
    assert request("/api/v1/session") == {"authenticated": True}
    catalog = request("/api/v1/foods/catalog?q=chana")
    assert catalog["foods"][0]["fdcId"] == 173757
    assert catalog["foods"][0]["kcalPer100"] == 164
    if os.environ.get("PILOT_TEST_AI_OFFLINE") == "1":
        body, headers = multipart(description="Dal and rice")
        request("/api/v1/analyses", "POST", body, 503, headers)
        meal = {"id": str(uuid.uuid4()), "date": DAY, "name": "AI-offline manual meal", "kcal": 123}
        headers = {**csrf(), "Content-Type": "application/json"}
        assert request(MEALS, "POST", json.dumps(meal).encode(), headers=headers) == meal
        request(MEALS + "/" + meal["id"], "DELETE", expected=204, headers=csrf())
        return
    request("/api/v1/foods/barcodes/3017620422004", expected=400)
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
    check_analysis()
    check_fitness()
    check_nutrition()
    check_accounts(login)
    request("/logout", "POST", expected=204, headers=csrf())
    request(listing, expected=401)
    assert request("/api/v1/session") == {"authenticated": False}


if __name__ == "__main__":
    main()
