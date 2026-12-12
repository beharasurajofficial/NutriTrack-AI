# NutriTrack AI

The pilot bootstrap provides a same-origin meal log with one operator-provisioned
account, Spring Security sessions and CSRF protection, PostgreSQL migrations, and
idempotent meal creation. It is for development with synthetic data.

## Run the development slice

Open the Codespace or use Docker Compose locally. Copy `.env.example` to `.env`,
set a unique database password, and set the pilot username. Run
`htpasswd -nBC 12 pilot` to generate a password hash interactively. Take the
part after the username and colon, prepend `{bcrypt}`, and put the result in
single quotes as the `PILOT_PASSWORD_HASH` value. Keep the password in your
password manager.

Run `docker compose up --build` and open port 8080 through the private Codespaces
preview or at `http://localhost:8080`. Sign in, add a meal, change the date,
and sign out. Keep the Codespaces forwarded port private.

## Verification and AWS

CI exercises the containerized sign-in, CSRF, meal creation, duplicate submission,
deletion, and sign-out against PostgreSQL. The Compose configuration is for
development and uses a loopback port with HTTP cookies.

The initial AWS region is Mumbai (`ap-south-1`). The storage template defines
private S3 media storage with encryption, HTTPS enforcement, and 30-day object
expiration. It is separate from database backups. App integration, deployment
roles, secrets, HTTPS hosting, and a tested backup/restore flow are pending.
Do not deploy this development Compose configuration to AWS as-is.

Before a pilot release, complete profiles and fitness tracking, the React PWA,
Python image handling, editable AI drafts and nutrition providers, camera/voice/
QR/barcode flows, privacy controls, monitoring, and phone testing. Verify the
AWS account, spending limit, hostname, and regional Bedrock model access before
provisioning infrastructure.
