from io import BytesIO
import json

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import inference
from app.images import MAX_PHOTO_BYTES, InvalidPhoto, prepare_photo
from app.main import app

SUMMARY = {"day": {"date": "2026-12-12", "meals": 1, "kcal": 250.25, "incomplete": 1}, "history": []}


@pytest.fixture
def client(monkeypatch):
    monkeypatch.delenv("BEDROCK_MODEL_ID", raising=False)
    with TestClient(app) as test_client:
        yield test_client


def photo_bytes(size=(32, 64)):
    photo = Image.new("RGB", size, "gray")
    metadata = Image.Exif()
    metadata[274] = 6
    out = BytesIO()
    photo.save(out, format="JPEG", exif=metadata)
    return out.getvalue()


def test_photo_is_rotated_resized_and_discarded_metadata():
    prepared, _ = prepare_photo(photo_bytes((1500, 600)))
    with Image.open(BytesIO(prepared)) as image:
        assert image.size == (480, 1200)
        assert image.mode == "RGB"
        assert not image.getexif()


def test_invalid_and_oversized_photos(client):
    endpoint = "/v1/vision/analyze"
    assert client.post(endpoint, files={"photo": ("bad.png", b"invalid")}).status_code == 400
    assert client.post(endpoint, files={"photo": ("big.jpg", bytes(MAX_PHOTO_BYTES + 1))}).status_code == 413
    with pytest.raises(InvalidPhoto):
        prepare_photo(b"not an image")


def test_signed_integer_tiff_is_rejected_even_with_jpeg_filename(client):
    # GHSA-rr9w-vmjp-9cg9 concerns signed integer ImageMath operations.
    # Restrict upload decoding to JPEG/PNG, independently of the filename/MIME.
    out = BytesIO()
    Image.new("I", (4, 4), -2147483648).save(out, format="TIFF")
    payload = out.getvalue()
    assert client.post("/v1/vision/analyze", files={"photo": ("meal.jpg", payload, "image/jpeg")}).status_code == 400
    assert client.post("/v1/vision/normalize", files={"photo": ("meal.jpg", payload, "image/jpeg")}).status_code == 400


def test_mock_contract(client):
    assert client.get("/health").json() == {"status": "ok"}
    endpoint = "/v1/vision/analyze"
    assert client.post(endpoint, data={"description": " dal "}).json() == {
        "name": "dal", "kcal": None, "notes": "", "source": "mock"
    }
    assert client.post(endpoint, files={"photo": ("meal.jpg", photo_bytes())}).json()["name"] == "Meal photo"
    assert client.post(endpoint, data={"description": " "}).status_code == 400
    assert client.post("/v1/assistant", json={"topic": "MACROS", "summary": SUMMARY}).status_code == 503
    assert client.post("/v1/assistant", json={"topic": "FITNESS", "summary": SUMMARY, "question":"How can I train consistently?", "context":{"goal":"GAIN","goalAdjustmentKcal":300,"workoutMinutes":30,"workoutDays":[]}}).status_code == 503
    assert client.post("/v1/assistant", json={"topic": "WRITE", "summary": SUMMARY}).status_code == 422
    assert client.post("/v1/assistant", json={"topic": "INTAKE", "summary": {**SUMMARY, "email": "example@invalid"}}).status_code == 422


def test_sentinel_diagnostics_accept_only_aggregate_signals(client, monkeypatch):
    endpoint = "/v1/sentinel/diagnose"
    incident = {"code": "AI_JOB_FAILURE", "affectedCount": 3}
    assert client.post(endpoint, json=incident).status_code == 503
    assert client.post(endpoint, json={**incident, "email": "user@example.test"}).status_code == 422
    assert client.post(endpoint, json={**incident, "affectedCount": 0}).status_code == 422
    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")

    def converse(prompt, content):
        assert "read-only" in prompt
        assert json.loads(content[0]["text"]) == incident
        return "Check inference availability and aggregate error metrics."

    monkeypatch.setattr(inference, "_converse", converse)
    assert client.post(endpoint, json=incident).json() == {
        "advice": "Check inference availability and aggregate error metrics."
    }


def test_bedrock_image_and_assistant_contract(client, monkeypatch):
    requests = []

    class Bedrock:
        def converse(self, **request):
            requests.append(request)
            text = (
                '{"name":"Dal","kcal":250.25,"notes":"Portion estimated."}'
                if len(requests) == 1
                else "The recorded total is 250.25 kcal."
            )
            return {"stopReason": "end_turn", "output": {"message": {"content": [{"text": text}]}}}

    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")
    monkeypatch.setattr(inference, "_client", Bedrock)
    result = client.post("/v1/vision/analyze", files={"photo": ("meal.jpg", photo_bytes())})
    assert result.json() == {"name": "Dal", "kcal": 250.25, "notes": "Portion estimated.", "source": "bedrock", "modelId": "test-model", "promptVersion": "meal-draft-v1.1"}
    image = requests[0]["messages"][0]["content"][1]["image"]
    assert image["format"] == "jpeg" and image["source"]["bytes"].startswith(b"\xff\xd8")
    assert requests[0]["modelId"] == "test-model"

    result = client.post("/v1/assistant", json={"topic": "INTAKE", "summary": SUMMARY})
    assert result.json() == {"answer": "The recorded total is 250.25 kcal."}
    assert "toolConfig" not in requests[1]
    assert "250.25" in requests[1]["messages"][0]["content"][0]["text"]


@pytest.mark.parametrize("output", [
    "not JSON",
    '{"name":"Meal","kcal":2,"notes":',
    '{"name":"Meal","kcal":"200","notes":""}',
    '{"name":"Meal","kcal":true,"notes":""}',
    '{"name":"Meal","kcal":NaN,"notes":""}',
    '{"name":"Meal","kcal":Infinity,"notes":""}',
    '{"name":"Meal","kcal":-1,"notes":""}',
    '{"name":"Meal","kcal":99999.991,"notes":""}',
    '{"name":null,"kcal":200,"notes":""}',
    '{"name":"   ","kcal":200,"notes":""}',
    '{"name":"Meal","kcal":200,"notes":null}',
    '{"name":"Meal","kcal":1,"notes":"","unexpected":true}',
    '[{"name":"Meal","kcal":200,"notes":""}]',
    '{"name":"Meal","kcal":1,"notes":""} {"name":"Meal","kcal":2,"notes":""}',
])
def test_rejects_malformed_model_output(client, monkeypatch, output):
    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")
    monkeypatch.setattr(inference, "_converse", lambda *_: output)
    result = client.post("/v1/vision/analyze", data={"description": "meal"})
    assert result.status_code == 503


@pytest.mark.parametrize(("output", "expected_kcal"), [
    ('\r\n```JSON\r\n{"name":"Dal","kcal":412.345,"notes":"Estimated portion."}\r\n```\r\n', 412.35),
    ('Here is the estimate:\n```json\n{"name":"Dal","kcal":1.999,"notes":"Use {label}."}\n```\nReview portions.', 2.0),
    ('[Estimate] {"name":"Dal","kcal":null,"notes":"Portion unclear."} Please verify.', None),
    ('{"name":"Dal","kcal":99999.99,"notes":""}', 99999.99),
])
def test_normalizes_valid_model_drafts(client, monkeypatch, output, expected_kcal):
    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")
    monkeypatch.setattr(inference, "_converse", lambda *_: output)
    result = client.post("/v1/vision/analyze", files={"photo": ("meal.jpg", photo_bytes())})
    assert result.status_code == 200
    assert result.json()["kcal"] == expected_kcal


def test_clips_model_strings_without_splitting_utf16_surrogates(monkeypatch):
    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")
    emoji = "\U0001F371"
    name = "p" * 119 + emoji + "extra"
    notes = "n" * 289 + emoji * 20
    monkeypatch.setattr(inference, "_converse", lambda *_: json.dumps({
        "name": name, "kcal": None, "notes": notes,
    }))
    result = inference.draft_meal("meal", None, "Check.")
    assert result["name"] == "p" * 119
    assert result["notes"] == "Check. " + "n" * 289 + emoji * 2
    assert len(result["notes"].encode("utf-16-le")) == 600
    assert result["kcal"] is None


def test_recovers_one_malformed_photo_response_and_returns_quantities(client, monkeypatch):
    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")
    responses = iter([
        "not JSON",
        '```json\n{"name":"Dal and rice","kcal":412.345,"notes":"Estimated",'
        '"proteinG":15.125,"carbsG":72,"fatG":8,"gramsMin":250,"gramsMax":350,'
        '"ingredients":["lentils","rice"],"cookingMethod":"boiled"}\n```',
    ])
    monkeypatch.setattr(inference, "_converse", lambda *_: next(responses))
    response = client.post("/v1/vision/analyze", files={"photo": ("meal.jpg", photo_bytes())})
    assert response.status_code == 200
    assert response.json() == {
        "name": "Dal and rice", "kcal": 412.35, "notes": "Estimated", "source": "bedrock",
        "proteinG": 15.13, "carbsG": 72, "fatG": 8, "gramsMin": 250, "gramsMax": 350,
        "ingredients": ["lentils", "rice"], "cookingMethod": "boiled",
        "modelId": "test-model", "promptVersion": "meal-draft-v1.1",
    }


def test_does_not_retry_provider_connection_failure(monkeypatch):
    monkeypatch.setenv("BEDROCK_MODEL_ID", "test-model")
    calls = []

    def fail(*_):
        calls.append(1)
        raise inference.InferenceUnavailable("provider_connection")

    monkeypatch.setattr(inference, "_converse", fail)
    with pytest.raises(inference.InferenceUnavailable):
        inference.draft_meal("meal", None, "")
    assert calls == [1]

def test_normalized_media_endpoint(client):
    response = client.post("/v1/vision/normalize", files={"photo": ("meal.jpg", photo_bytes())})
    assert response.status_code == 200
    assert response.headers["content-type"] == "image/jpeg"
    with Image.open(BytesIO(response.content)) as image:
        assert image.size == (64, 32)
        assert not image.getexif()
    assert client.post("/v1/vision/normalize", files={"photo": ("bad.jpg", b"invalid")}).status_code == 400
