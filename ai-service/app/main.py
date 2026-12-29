from datetime import date as CalendarDate
import logging
from typing import Annotated, Literal

from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile
from pydantic import BaseModel, ConfigDict, Field, FiniteFloat
from starlette.concurrency import run_in_threadpool
from fastapi.responses import Response

from .images import MAX_PHOTO_BYTES, InvalidPhoto, prepare_photo
from .inference import InferenceUnavailable, draft_meal, explain

app = FastAPI(title="NutriTrack internal AI", version="1.0.0", docs_url=None, redoc_url=None)
logger = logging.getLogger("uvicorn.error")


class MealDraft(BaseModel):
    name: str
    kcal: FiniteFloat | None
    notes: str
    source: Literal["mock", "bedrock"]
    proteinG: FiniteFloat | None = None
    carbsG: FiniteFloat | None = None
    fatG: FiniteFloat | None = None
    gramsMin: FiniteFloat | None = None
    gramsMax: FiniteFloat | None = None
    ingredients: list[str] | None = None
    cookingMethod: str | None = None
    modelId: str | None = None
    promptVersion: str | None = None


class DayTotal(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: CalendarDate
    meals: int
    kcal: FiniteFloat
    proteinG: FiniteFloat | None = None
    carbsG: FiniteFloat | None = None
    fatG: FiniteFloat | None = None
    incomplete: int


class NutritionSummary(BaseModel):
    model_config = ConfigDict(extra="forbid")
    day: DayTotal
    history: list[DayTotal] = Field(max_length=7)
    calorieTarget: int | None = None
    remainingKcal: FiniteFloat | None = None
    expenditureKcal: FiniteFloat | None = None
    expenditureSensitivityLowKcal: FiniteFloat | None = None
    expenditureSensitivityHighKcal: FiniteFloat | None = None
    balanceKcal: FiniteFloat | None = None
    proteinTargetG: int | None = None
    carbsTargetG: FiniteFloat | None = None
    fatTargetG: int | None = None


class WorkoutDay(BaseModel):
    model_config = ConfigDict(extra="forbid")
    date: CalendarDate
    workouts: int
    minutes: int
    activeKcal: FiniteFloat | None = None


class AssistantTurn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question: str = Field(max_length=500)
    answer: str = Field(max_length=2400)


class AssistantContext(BaseModel):
    model_config = ConfigDict(extra="forbid")
    goal: Literal["LOSE", "GAIN", "MAINTAIN"] | None = None
    goalAdjustmentKcal: int = 0
    workoutMinutes: int
    workoutDays: list[WorkoutDay] = Field(max_length=7)
    history: list[AssistantTurn] = Field(default_factory=list, max_length=3)


class AssistantRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic: Literal["INTAKE", "MACROS", "ENERGY", "HISTORY", "NUTRITION", "FITNESS"]
    summary: NutritionSummary
    question: str | None = Field(default=None, max_length=500)
    context: AssistantContext | None = None


class AssistantReply(BaseModel):
    answer: str


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.post("/v1/vision/normalize")
async def normalize(photo: Annotated[UploadFile, File()]) -> Response:
    raw = await photo.read(MAX_PHOTO_BYTES + 1)
    if len(raw) > MAX_PHOTO_BYTES:
        raise HTTPException(413, "Photo is larger than 8 MB")
    try:
        clean, _ = await run_in_threadpool(prepare_photo, raw)
    except InvalidPhoto as exc:
        raise HTTPException(400, str(exc)) from exc
    return Response(content=clean, media_type="image/jpeg")


@app.post("/v1/vision/analyze", response_model=MealDraft, response_model_exclude_unset=True)
async def analyze(
    description: Annotated[str, Form(max_length=500)] = "",
    photo: Annotated[UploadFile | None, File()] = None,
    request_id: Annotated[str | None, Header(alias="X-Request-ID", max_length=64)] = None,
) -> dict:
    description = description.strip()
    normalized, quality_note = None, ""
    if photo is not None:
        raw = await photo.read(MAX_PHOTO_BYTES + 1)
        if len(raw) > MAX_PHOTO_BYTES:
            raise HTTPException(413, "Photo is larger than 8 MB")
        try:
            normalized, quality_note = await run_in_threadpool(prepare_photo, raw)
        except InvalidPhoto as exc:
            raise HTTPException(400, str(exc)) from exc
    if not description and normalized is None:
        raise HTTPException(400, "Provide a description or photo")
    try:
        return await run_in_threadpool(draft_meal, description, normalized, quality_note)
    except InferenceUnavailable as exc:
        logger.warning("Meal inference unavailable: reason=%s request_id=%s", exc.reason, request_id or "none")
        raise HTTPException(503, "Meal estimate unavailable") from exc


@app.post("/v1/assistant", response_model=AssistantReply)
def assistant(body: AssistantRequest) -> dict:
    try:
        return {"answer": explain(body.topic, body.summary.model_dump(mode="json"), body.question,
                                  body.context.model_dump(mode="json") if body.context else None)}
    except InferenceUnavailable as exc:
        if exc.reason != "model_disabled":
            logger.warning("Assistant inference unavailable: reason=%s", exc.reason)
        raise HTTPException(503, "Nutrition assistant unavailable") from exc


class SentinelIncident(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: Literal["MEAL_TOTAL_MISMATCH", "INVALID_FITNESS_LOG", "AI_JOB_STALLED", "AI_JOB_FAILURE", "ASSISTANT_HISTORY_WRITE_FAILED", "AI_SERVICE_UNREACHABLE"]
    affectedCount: int = Field(gt=0)


@app.post("/v1/sentinel/diagnose")
def sentinel_diagnose(body: SentinelIncident) -> dict:
    from .inference import diagnose_incident
    try:
        return {"advice": diagnose_incident(body.code, body.affectedCount)}
    except InferenceUnavailable as exc:
        raise HTTPException(503, "Diagnostic unavailable") from exc
