# NutriTrack AI

[MIT License](LICENSE) · [Codex Evidence Pack](documentation/CODEX-EVIDENCE.md) · [Competition release guide](documentation/COMPETITION-RELEASE.md)

The development pilot provides a same-origin React PWA with an operator account
and public email registration with unique usernames, Spring Security JWT sessions and CSRF protection, and
PostgreSQL-backed meal, workout, and body-weight logs. Use synthetic data until
the pilot release checks are complete.

## Service architecture

| Component | Stack | Responsibility |
| --- | --- | --- |
| `frontend/` | React, Vite, Node.js 22 | Installable browser UI served by Java on the same origin as the API |
| `backend/` | Java 21, Spring Boot, Spring Security, Maven | Public API, authentication, ownership, quotas, meal confirmation, fitness and nutrition rules |
| `ai-service/` | Python 3.12, FastAPI, Pillow, OpenCV, Boto3 | Private vision and assistant API. Validates and normalizes photos, calls Bedrock, and validates candidate results |
| PostgreSQL | PostgreSQL 17, Flyway | Business records and capture state, written by Java |

The browser reaches the Java service. Java sends meal inputs or account-scoped
numeric summaries to the AI service over an internal network. Python has no
database connection, browser cookies, or user IDs. The Java service validates
the AI contract again before returning an editable draft. The app keeps
manual logging available during AI downtime.

The internal contract exposes `POST /v1/vision/analyze` for multipart text and
photos, `POST /v1/assistant` for a predefined topic and numeric summary, and
`GET /health` for container readiness. The public routes stay under Java's
`/api/v1` namespace.

## Run the development slice

Open the Codespace or use Docker Compose locally. Copy `.env.example` to `.env`,
set a unique database password, and set the pilot username. Run
`htpasswd -nBC 12 pilot` to generate a password hash interactively. Take the
part after the username and colon, prepend `{bcrypt}`, and put the result in
single quotes as the `PILOT_PASSWORD_HASH` value. Keep the password in your
password manager.

Run `docker compose up --build` and open port 8080 through the private Codespaces
preview or at `http://localhost:8080`. Keep the Codespaces forwarded port private.
Sign in, select a date, and add a meal manually or create an editable draft from
text, a JPEG or PNG upload, or a compatible phone's rear-camera picker. Enter
or review the calories before confirming. Fitness logs record activity duration
and body weight. The PWA provides a reconnect screen when offline.

Supported browsers can record up to 15 seconds of microphone audio for Amazon
Transcribe in Mumbai. The authenticated Java gateway enforces the shared AI
quota and returns editable text; recordings are not persisted by NutriTrack.
Local Compose uses an explicit deterministic speech stub. Typing remains
available on every browser. For packaged food, type the
barcode or read it from a photo on browsers with native barcode detection.
Open Food Facts returns the label values, and the selected portion fills an
editable meal draft. Check the package's units and values before saving.

Meals support optional protein, carbohydrate, and fat values and can be edited
after saving. The daily dashboard shows recorded totals and flags incomplete
macro data. Nutrition settings support optional macro targets and one daily
expenditure method at a time. The adult estimate uses the latest weight
available for the selected date and includes typical activity.

Use **Use your phone camera** on a signed-in device to generate a one-time QR
code for a second device. The phone can submit one photo without account access.
The originating device polls for the draft and can cancel the capture. This
flow uses private HTTPS in deployment. Authenticated users can export their
own profile and log records as JSON.

The read-only nutrition assistant explains assisted summaries of logged
intake, macros, estimated balance, and the seven-day pattern when Bedrock
is enabled. It uses the same account-scoped daily AI quota as photo analysis.

Select **Create account**, enter an email, choose a unique username, and create a password. Verify the email before signing in. Sign in using either username or email. Existing participants receive migrated usernames and can continue signing in with their email.

## Verification and AWS

NutriTrack Sentinel runs scheduled integrity checks on meal totals, fitness
records, durable AI jobs and assistant-history writes. It stores incident
state, retries failed notifications and deduplicates alerts until recovery.
The private Python endpoint can offer bounded operational advice using only an
incident code and aggregate count; deterministic checks continue during AI
outages. The pilot host watchdog also checks the app heartbeat and backup age.
The operator can inspect recent incidents at `/api/v1/sentinel/incidents`.
Pilot alerts use `PILOT_SENTINEL_EMAIL`; local alerts go to Mailpit.

The pilot enforces a shared UTC-day AI request limit (40 by default) alongside
the per-account limit. The reservation covers photo, text and assistant AI
requests, including queued jobs. Manual logging remains available after the
quota is reached. Sentinel diagnostic inference is separately capped at two
attempts per UTC day. The AWS budget alert tracks expenditure separately.

CI runs Python pytest, Java unit tests, PostgreSQL integration tests, Chromium
capture and account tests, and an AI-offline manual logging test. The pilot
runs Java and Python containers on EC2 in us-east-1, with ECR, Bedrock, SES,
CloudWatch and encrypted S3 storage in ap-south-1.

New participants verify their email using SES. The development environment uses
Mailpit. Access uses secure 10-minute JWT cookies and 14-day rotating refresh
tokens. Password recovery and changes revoke account sessions. Account export
and deletion are available in the dashboard. Registration is open, with email verification and rate limits.

Meal analysis jobs persist their state across restarts, use a bounded scheduled
worker, and expire after 24 hours. Python normalizes uploaded images and
performs Bedrock inference. Java owns data and authorization. Private media uses
random S3 object keys, AES-256, a 30-day bucket lifecycle and two-minute signed
links. Raw job inputs are cleared after processing. QR capture uses the same durable analysis worker, with SSE and polling fallback. Direct camera supports a live preview and retake.

Use **Publish pilot image** on a successful main commit, then **Deploy pilot**
on that same commit. The host also runs a daily encrypted backup timer with 90-day S3 retention. The deployment workflow resolves immutable ECR digests,
takes an encrypted database backup, updates both service images, validates
the HTTPS session endpoint and image revisions, and restores the previous
image configuration if startup verification fails.

## Public release gates

AWS SES production access has been granted and the sending identity is verified. Confirm operational alarm delivery,
security scans, physical iPhone Safari testing and a consented weighed-meal
evaluation. Public email registration is enabled; access to account data requires authentication.

The runtime uses TypeScript, multi-item meals and effective-dated nutrition targets. The AI service includes an evaluation harness. For the remaining deployment and validation requirements, see documentation/architecture.md and infrastructure/MUMBAI.md.
