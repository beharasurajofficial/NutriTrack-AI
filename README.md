# NutriTrack AI

The development pilot provides a same-origin React PWA with an operator account
and invitation-only registration, Spring Security sessions and CSRF protection, and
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

Supported browsers can dictate meal descriptions using their speech recognition
service. Typing remains available on every browser. For packaged food, type the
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

The operator can generate a one-time signup code under **Profile and daily
calorie target**. Share it privately with the intended tester. Participants
select **Sign up with invitation** and create their own email/password login.
Invitation codes expire after 24 hours and each account has its own logs and
profile. Keep the operator username stable so its existing logs stay accessible.

## Verification and AWS

CI runs pytest for the Python service, exercises the containerized API against
PostgreSQL and FastAPI, and runs Chromium through draft confirmation, cross-device
capture, fitness logging, and offline behavior. It also stops the AI service
and checks that manual logging remains available. Development Compose
uses a loopback port with HTTP cookies. Its AI provider is the demo adapter,
which supplies a draft name and leaves calories blank.

The existing EC2 pilot host is in `us-east-1`. The stack uses Mumbai
(`ap-south-1`) for ECR and the Bedrock entry point. The
[deployment checklist](infrastructure/MUMBAI.md) covers promotion of the Java
and Python image digests. Python uses the AWS credential chain when
`BEDROCK_MODEL_ID` is supplied. Image bytes are transient. QR capture stores
only the bounded draft and short-lived status.

The optional media bucket is defined as a Java AWS CDK stack in
`infrastructure/cdk/`. CI synthesizes its CloudFormation template with no
AWS credentials. The existing pilot keeps transient photo processing and
its separately provisioned backup bucket.

## Public release gates

The pilot uses invitations and short-lived server sessions. Before public
registration, add email verification and password recovery, credential abuse
controls, self-service account deletion, and a published privacy and retention
policy. Test migration and restore from a pilot backup, and verify that
monitoring and incident contacts are active. Confirm signup, dictation, photo
capture, and the Bedrock assistant on the deployed host using physical devices.

Additional architecture work includes the USDA and curated Indian nutrition
catalogs, richer activity and exercise logs, the component-based expenditure
method, and CDK management of the existing host infrastructure. QR capture
currently uses polling.
