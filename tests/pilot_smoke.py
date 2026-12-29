import http.cookiejar
import json
import os
import re
from pathlib import Path
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

BASE = os.environ.get("PILOT_BASE_URL", "http://127.0.0.1:8080").rstrip("/")
MEALS = "/api/v1/meals"
DAY = "2026-12-12"
COOKIES = http.cookiejar.CookieJar()
CLIENT = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(COOKIES)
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


def check_dictation():
    path = "/api/v1/dictation"
    boundary = uuid.uuid4().hex
    headers = {**csrf(), "Content-Type": "multipart/form-data; boundary=" + boundary}

    def recording(data):
        return (f'--{boundary}\r\nContent-Disposition: form-data; name="sampleRate"\r\n\r\n16000\r\n'
                f'--{boundary}\r\nContent-Disposition: form-data; name="audio"; filename="meal.pcm"\r\n'
                'Content-Type: application/octet-stream\r\n\r\n').encode() + data + f'\r\n--{boundary}--\r\n'.encode()

    request(path, "POST", recording(b"\0" * 480001), 400, headers)
    request(path, "POST", recording(b"\0" * 101), 400, headers)
    assert request(path, "POST", recording(b"\0" * 6400), headers=headers) == {"text": "rice and dal"}


def check_async_analysis():
    job_id = str(uuid.uuid4())
    body, headers = multipart(description="Dal and rice")
    path = "/api/v1/analyses?async=true&id=" + job_id
    request(path, "POST", body, 202, headers)
    request(path, "POST", body, 202, headers)
    status_path = "/api/v1/analyses/" + job_id
    for _ in range(60):
        job = request(status_path)
        if job["state"] not in ("QUEUED", "RUNNING"):
            break
        time.sleep(0.5)
    assert job["state"] == "READY", job
    assert job["draft"]["name"] == "Dal and rice"
    request("/api/v1/analyses/" + str(uuid.uuid4()), expected=404)
    body, headers = multipart(description="different")
    request(path, "POST", body, 409, headers)


def check_capture_events():
    headers = {**csrf(), "Content-Type": "application/json"}
    capture = request("/api/v1/capture-sessions", "POST", headers=headers)
    path = "/api/v1/capture-sessions/" + capture["id"]
    with CLIENT.open(urllib.request.Request(BASE + path + "/events"), timeout=5) as stream:
        assert stream.headers["Content-Type"].startswith("text/event-stream")
        for line in stream:
            if line.startswith(b"data:"):
                assert json.loads(line[5:])["state"] == "CREATED"
                break
        else:
            raise AssertionError("No capture event received")
    request(path, "DELETE", expected=204, headers=csrf())


def check_meal_items():
    meal = {"id": str(uuid.uuid4()), "date": DAY, "name": "Rice and dal", "kcal": 0, "mealType": "LUNCH", "mealTime": "12:30:00",
            "items": [{"name": "Rice", "grams": 100, "kcal": 130, "carbsG": 28},
                      {"name": "Dal", "grams": 100, "kcal": 115, "carbsG": 20}]}
    headers = {**csrf(), "Content-Type": "application/json"}
    saved = request(MEALS, "POST", json.dumps(meal).encode(), headers=headers)
    assert saved["kcal"] == 245 and saved["carbsG"] == 48 and saved["portionGrams"] == 200
    assert saved["items"] == meal["items"]
    assert saved["mealType"] == "LUNCH" and saved["mealTime"].startswith("12:30")
    assert request(MEALS, "POST", json.dumps(meal).encode(), headers=headers) == saved
    meal["items"][0]["name"] = "Steamed rice"
    request(MEALS, "POST", json.dumps(meal).encode(), 409, headers)
    assert request(MEALS + "/" + meal["id"], "PUT", json.dumps(meal).encode(), headers=headers)["items"][0]["name"] == "Steamed rice"
    request(MEALS + "/" + meal["id"], "DELETE", expected=204, headers=csrf())


def check_fitness():
    for endpoint, fields, invalid in [
        ("/api/v1/workouts", {"activity": "Strength training", "minutes": 40, "sets": 3, "reps": 10, "loadKg": 20}, {"minutes": 0}),
        ("/api/v1/weights", {"kg": 70.25}, {"kg": -1}),
    ]:
        entry = {"id": str(uuid.uuid4()), "date": DAY, **fields}
        body = json.dumps(entry).encode()
        headers = {**csrf(), "Content-Type": "application/json"}
        saved = request(endpoint, "POST", body, headers=headers)
        assert all(saved[key] == value for key, value in entry.items())
        assert request(endpoint, "POST", body, headers=headers) == saved
        request(endpoint, "POST", json.dumps({**entry, **invalid}).encode(), 400, headers)
        listing = endpoint + "?date=" + DAY
        assert request(listing) == [saved]
        if endpoint == "/api/v1/weights":
            assert request(endpoint + "/trend?date=" + DAY) == [{"date": DAY, "kg": entry["kg"]}]
        request(endpoint + "/" + entry["id"], "DELETE", expected=204, headers=csrf())
        assert request(listing) == []


def mail_token(email, purpose):
    inbox = os.environ.get("MAILPIT_URL", "http://127.0.0.1:8025") + "/api/v1"
    for _ in range(30):
        with urllib.request.urlopen(inbox + "/messages", timeout=3) as response:
            messages = json.load(response)["messages"]
        for item in messages:
            if not any(recipient["Address"] == email for recipient in item["To"]):
                continue
            with urllib.request.urlopen(inbox + "/message/" + item["ID"], timeout=3) as response:
                match = re.search("#" + purpose + r"=([A-Za-z0-9_-]{43})", json.load(response)["Text"])
                if match:
                    return match.group(1)
        time.sleep(0.2)
    raise AssertionError("Mail delivery timed out")


def login_user(email, password, expected=204):
    request("/login", "POST", urllib.parse.urlencode({"username": email, "password": password}).encode(),
            expected, {**csrf(), "Content-Type": "application/x-www-form-urlencoded"})


def auth_post(action, data, expected=204):
    request("/api/v1/auth/" + action, "POST", json.dumps(data).encode(), expected,
            {**csrf(), "Content-Type": "application/json"})


def check_accounts(operator_login):
    headers = {**csrf(), "Content-Type": "application/json"}
    owner_entry = {"id": str(uuid.uuid4()), "date": DAY, "name": "Operator-only meal", "kcal": 100}
    request(MEALS, "POST", json.dumps(owner_entry).encode(), headers=headers)
    request("/logout", "POST", expected=204, headers=csrf())
    email = f"pilot-{uuid.uuid4().hex}@example.test"
    password = uuid.uuid4().hex
    username = "nt_" + uuid.uuid4().hex[:20]
    registration = json.dumps({"email": email, "password": password, "username": username}).encode()
    headers = {**csrf(), "Content-Type": "application/json"}
    request("/api/v1/auth/register", "POST", registration, 201, headers)
    request("/api/v1/auth/register", "POST", registration, 409, headers)
    request("/api/v1/auth/register", "POST", json.dumps({
        "email": uuid.uuid4().hex+"@example.test", "password": password, "username": username.upper()
    }).encode(), 409, headers)
    request("/api/v1/auth/register", "POST", json.dumps({
        "email":email, "password":password, "username":"other_"+uuid.uuid4().hex[:10]
    }).encode(),409,headers)
    login_user(email, password, 401)
    token = mail_token(email, "verify")
    auth_post("verify", {"token": token})
    auth_post("verify", {"token": token}, 400)
    request("/login", "POST", urllib.parse.urlencode({
        "username": username.upper(), "password": password
    }).encode(), 204, {**csrf(), "Content-Type": "application/x-www-form-urlencoded"})
    assert request("/api/v1/account") == {"operator": False,"username":username,"email":email}
    streak = request("/api/v1/account/streak", "POST", headers=csrf())
    assert streak["currentDays"] == streak["bestDays"] == streak["totalDays"] == 1
    assert request("/api/v1/account/streak", "POST", headers=csrf()) == streak
    refresh = next(cookie for cookie in COOKIES if cookie.name == "nt_refresh")
    assert refresh.has_nonstandard_attr("HttpOnly")
    request("/api/v1/auth/refresh", "POST", expected=403)
    auth_post("refresh", {})
    assert next(cookie.value for cookie in COOKIES if cookie.name == "nt_refresh") != refresh.value
    COOKIES.set_cookie(refresh)
    auth_post("refresh", {}, 401)
    assert not request("/api/v1/session")["authenticated"]
    login_user(email, password)
    assert request(MEALS + "?date=" + DAY) == []
    request(MEALS + "/" + owner_entry["id"], "DELETE", expected=404, headers=csrf())
    request("/api/v1/invites", "POST", expected=404, headers=csrf())
    profile = {"displayName": "Pilot participant", "timeZone": "Asia/Kolkata", "dailyKcal": 2000}
    headers = {**csrf(), "Content-Type": "application/json"}
    assert request("/api/v1/profile", "PUT", json.dumps(profile).encode(), headers=headers) == profile
    assert request("/api/v1/profile") == profile
    patched = request("/api/v1/profile","PATCH",json.dumps({"displayName":"Updated participant"}).encode(),headers=headers)
    assert patched == {**profile,"displayName":"Updated participant"}
    request("/api/v1/profile","PATCH",json.dumps({"displayName":profile["displayName"]}).encode(),headers=headers)
    dated_profile = {**profile, "dailyKcal": 2200}
    assert request("/api/v1/profile?date=2026-12-13", "PUT", json.dumps(dated_profile).encode(), headers=headers) == dated_profile
    assert request("/api/v1/profile?date=2026-12-12") == profile
    assert request("/api/v1/profile?date=2026-12-13") == dated_profile
    request("/api/v1/profile?date=2026-12-13", "PUT", json.dumps(profile).encode(), headers=headers)
    health = {"displayName": profile["displayName"], "heightCm": 175, "age": 30,
              "equation": "MALE", "activityFactor": 1.2, "bloodGroup": "O+",
              "allergies": "Test allergy", "medicalConditions": None, "dietaryPreferences": "Vegetarian"}
    assert request("/api/v1/health-profile", "PUT", json.dumps(health).encode(), headers=headers) == health
    assert request("/api/v1/health-profile") == health
    avatar = request("/api/v1/profile/avatar", "PUT", json.dumps({"preset":"leaf"}).encode(), headers=headers)
    assert avatar["preset"] == "leaf" and not avatar["photo"]
    body, avatar_headers = multipart(photo=Path("frontend/public/icon-192.png").read_bytes())
    avatar = request("/api/v1/profile/avatar", "POST", body, headers=avatar_headers)
    assert avatar["photo"] and avatar["preset"] is None
    with CLIENT.open(BASE + "/api/v1/profile/avatar/image") as image:
        assert image.headers["Content-Type"] == "image/jpeg" and image.read(2) == b"\xff\xd8"
    body, avatar_headers = multipart(photo=b"not an image")
    request("/api/v1/profile/avatar", "POST", body, 400, avatar_headers)
    assert request("/api/v1/profile/avatar") == avatar
    request("/api/v1/daily-target?date="+DAY,"PUT",json.dumps({"dailyKcal":None}).encode(),headers=headers)
    weight = {"id":str(uuid.uuid4()),"date":DAY,"kg":70}
    request("/api/v1/weights","POST",json.dumps(weight).encode(),headers=headers)
    target = request("/api/v1/dashboard?date="+DAY)
    assert target["calorieTarget"] > 0 and target["proteinTargetG"] > 0 and target["carbsTargetG"] > 0
    assert target["latestWeightKg"] == 70
    estimate = request("/api/v1/workouts/estimate?date="+DAY+"&activity=Walking&minutes=30")
    request("/api/v1/weights/"+weight["id"],"DELETE",expected=204,headers=csrf())
    weight["id"]=str(uuid.uuid4())
    weight["kg"]=80
    request("/api/v1/weights","POST",json.dumps(weight).encode(),headers=headers)
    heavier = request("/api/v1/dashboard?date="+DAY)
    assert heavier["calorieTarget"] > target["calorieTarget"] and heavier["carbsTargetG"] > target["carbsTargetG"]
    assert request("/api/v1/workouts/estimate?date="+DAY+"&activity=Walking&minutes=30")["activeKcalEstimate"] > estimate["activeKcalEstimate"]
    workout = {"id":str(uuid.uuid4()),"date":DAY,"activity":"Walking","minutes":30}
    saved_workout = request("/api/v1/workouts","POST",json.dumps(workout).encode(),headers=headers)
    progress = request(f"/api/v1/analytics?start={DAY}&end={DAY}")
    assert progress["workoutDays"][0]["activeKcal"] == saved_workout["activeKcalEstimate"]
    assert progress["workoutDays"][0]["minutes"] == 30
    exported = request("/api/v1/account/export")
    assert exported["account"] == email and exported["profile"] == profile
    assert exported["meals"] == []
    assert exported["healthProfile"] == health and exported["profileAvatar"]["jpeg_base64"]
    assert exported["wellnessGoal"]["status"] == "NEW"
    assert exported["assistantHistory"] == []
    assert request("/api/v1/assistant/history?mode=NUTRITION")==[]
    assert request("/api/v1/assistant/history?mode=FITNESS")==[]
    assert len(exported["loginDays"]) == 1
    assert set(exported) == {"version", "account", "accountId", "username", "profile", "nutritionGoals", "nutritionGoalHistory", "calorieTargetHistory", "meals", "mealItems", "workouts", "workoutExercises", "weights", "activity", "loginDays", "healthProfile", "profileAvatar", "wellnessGoal", "assistantHistory"}
    setup = {"health":health,"weight":80,"weightId":str(uuid.uuid4()),"date":DAY,"goal":"LOSE","targetWeight":75}
    assert request("/api/v1/wellness-goal","PUT",json.dumps(setup).encode(),headers=headers)["goal"]=="LOSE"
    goal_dashboard=request("/api/v1/dashboard?date="+DAY)
    assert goal_dashboard["goalAdjustmentKcal"]==-300
    assert goal_dashboard["calorieTarget"]==heavier["calorieTarget"]-300
    setup.update(goal="GAIN",targetWeight=85,weightId=str(uuid.uuid4()))
    assert request("/api/v1/wellness-goal","PUT",json.dumps(setup).encode(),headers=headers)["goal"]=="GAIN"
    assert request("/api/v1/dashboard?date="+DAY)["goalAdjustmentKcal"]==300
    assert request("/api/v1/analyses/photos")==[]
    new_password = uuid.uuid4().hex
    request("/api/v1/account/password", "POST", json.dumps({"currentPassword": "wrong-password", "newPassword": new_password}).encode(), 400, headers)
    request("/api/v1/account/password", "POST", json.dumps({"currentPassword": password, "newPassword": new_password}).encode(), 204, headers)
    assert request("/api/v1/session") == {"authenticated": False}
    for submitted, status in ((password, 401), (new_password, 204)):
        request("/login", "POST", urllib.parse.urlencode({"username": email, "password": submitted}).encode(), status,
                {**csrf(), "Content-Type": "application/x-www-form-urlencoded"})
    auth_post("forgot", {"email": email}, 202)
    replacement = uuid.uuid4().hex
    reset = {"token": mail_token(email, "reset"), "password": replacement}
    auth_post("reset", reset)
    auth_post("reset", reset, 400)
    assert not request("/api/v1/session")["authenticated"]
    login_user(email, new_password, 401)
    login_user(email, replacement)
    for supplied, status in ((new_password, 400), (replacement, 204)):
        request("/api/v1/account/delete", "POST",
                json.dumps({"currentPassword": supplied, "confirmation": "DELETE"}).encode(), status,
                {**csrf(), "Content-Type": "application/json"})
    login_user(email, replacement, 401)
    unknown = "unknown_"+uuid.uuid4().hex[:16]
    for _ in range(12):
        login_user(unknown,replacement,401)
    login_user(unknown,replacement,429)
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
    assert summary["expenditureSensitivityLowKcal"] == 1784 and summary["expenditureSensitivityHighKcal"] == 2180
    assert summary["balanceKcal"] == -1752
    workout = {"id": str(uuid.uuid4()), "date": DAY, "activity": "Training", "minutes": 40,
               "startTime": "10:00:00", "met": 3,
               "exercises": [{"name": "Squat", "sets": 3, "reps": 10, "loadKg": 20}]}
    saved = request("/api/v1/workouts", "POST", json.dumps(workout).encode(), headers=headers)
    assert saved["exercises"] == workout["exercises"] and saved["netKcalEstimate"] > 0
    assert saved["activeKcalEstimate"] == 98.35
    estimate = request("/api/v1/workouts/estimate?date=" + DAY + "&activity=Walking&minutes=30")
    assert estimate["estimatedMet"] == 3.8 and estimate["activeKcalEstimate"] > 100
    assert request("/api/v1/workouts", "POST", json.dumps(workout).encode(), headers=headers) == saved
    request("/api/v1/workouts/" + workout["id"], "DELETE", expected=204, headers=csrf())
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
    next_day = "2026-12-13"
    request("/api/v1/goals?date=" + next_day, "PUT", json.dumps({"maintenanceKcal": 2100}).encode(), headers=headers)
    assert request("/api/v1/goals?date=" + DAY)["heightCm"] == 175
    assert request("/api/v1/goals?date=" + next_day)["maintenanceKcal"] == 2100
    request("/api/v1/goals?date=" + next_day, "PUT", b"{}", headers=headers)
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

    spec = request("/v3/api-docs")
    assert "/api/v1/analyses" in spec["paths"]
    assert "/api/v1/auth/refresh" in spec["paths"]
    listing = MEALS + "?date=" + DAY
    assert request("/api/v1/session") == {"authenticated": False}
    request(listing, expected=401)
    request("/api/v1/assistant", "POST", expected=403)
    request("/api/v1/assistant/history?mode=NUTRITION",expected=401)
    request("/api/v1/foods/barcodes/3017620422003", expected=401)
    request("/api/v1/dictation", expected=401)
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
    sambar = request("/api/v1/foods/catalog?q=sambar")["foods"]
    assert sambar[0]["fdcId"] == 2707430 and sambar[0]["kcalPer100"] == 86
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
    patched = request(MEALS + "/" + meal["id"], "PATCH", json.dumps({"name":"Dal lunch"}).encode(), headers=headers)
    assert patched["name"] == "Dal lunch" and patched["kcal"] == meal["kcal"]
    request(MEALS + "/" + meal["id"], "PATCH", json.dumps({"id":str(uuid.uuid4())}).encode(), 400, headers)
    request(MEALS + "/" + meal["id"], "PATCH", json.dumps({"name":meal["name"]}).encode(), headers=headers)
    assert request(MEALS + "?start=2026-12-11&end=2026-12-13&limit=1&offset=0") == [meal]
    assert request(MEALS + "?start=2026-12-11&end=2026-12-13&limit=1&offset=1") == []
    request(MEALS + "/" + meal["id"], "DELETE", expected=204, headers=csrf())
    assert request(listing) == []
    check_analysis()
    check_dictation()
    check_async_analysis()
    check_capture_events()
    check_meal_items()
    check_fitness()
    check_nutrition()
    check_accounts(login)
    request("/logout", "POST", expected=204, headers=csrf())
    request(listing, expected=401)
    assert request("/api/v1/session") == {"authenticated": False}


if __name__ == "__main__":
    main()
