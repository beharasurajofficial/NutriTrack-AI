# NutriTrack AI

The development pilot provides a same-origin React PWA with an operator account
and invitation-only registration, Spring Security sessions and CSRF protection, and
PostgreSQL-backed meal, workout, and body-weight logs. Use synthetic data until
the pilot release checks are complete.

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

CI exercises the containerized API against PostgreSQL and runs Chromium through
draft confirmation, fitness logging, and offline behavior. Development Compose
uses a loopback port with HTTP cookies. Its AI provider is the demo adapter,
which supplies a draft name and leaves calories blank.

The AWS deployment target is Mumbai (`ap-south-1`). See the
[Mumbai deployment checklist](infrastructure/MUMBAI.md) for the role boundaries,
pilot settings, and account information needed before deployment. The backend
uses the AWS SDK credential chain when `BEDROCK_MODEL_ID` is supplied. Photo
analysis normalizes JPEG and PNG in Java and sends the resulting image directly
to Bedrock. Photos and draft text are not persisted by the analysis endpoint.

## Public release gates

The pilot uses invitations and short-lived server sessions. Before public
registration, add email verification and password recovery, credential abuse
controls, self-service account deletion, and a published privacy and retention
policy. Test migration and restore from a pilot backup, and verify that
monitoring and incident contacts are active. Confirm signup, dictation, photo
capture, and the Bedrock assistant on the deployed host using physical devices.

Additional architecture work includes USDA and curated Indian nutrition
catalogs, private Python vision, richer activity and exercise logs, and the
component-based expenditure method. QR capture currently uses polling and
passes transient image bytes to the analysis service.
