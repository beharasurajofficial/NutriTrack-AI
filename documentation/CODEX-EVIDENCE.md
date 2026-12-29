# Codex Evidence Pack

## Product and architecture

NutriTrack AI supports nutrition and fitness tracking, image-assisted logging, account-specific assistants and manual entry when AI is unavailable. Java owns authentication, persistence, authorization and business rules; Python owns private inference. See [architecture](architecture.md), [PDF implementation status](PDF-implementation-status.md), and the [repository history](https://github.com/beharasurajofficial/NutriTrack-AI/commits/main/).

## Engineering evidence

| Stage | Evidence |
| --- | --- |
| Requirements and architecture | Architecture and PDF implementation status documents; Java/Python service separation in `compose.yaml` |
| Implementation | Existing commit history; React, Java, Python and Flyway source |
| Security | Owner constraints, JWT authentication, password recovery, rate limiting, private S3 and CI secret scans |
| Testing | Python tests, Java tests, `tests/pilot_smoke.py`, browser E2E and GitHub Actions workflow |
| Operations | ECR digest deployment, SSM rollback, encrypted S3 backups and Sentinel |
| Sentinel iteration | [Initial CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52501887551) found a Java compilation defect; [second CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52504581354) found a test startup race. Both defects produced focused follow-up commits. [Feature CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52505988158) passed on commit `624c5ad`, including synthetic incident detection, delivery to Mailpit, deduplication and resolution, Python API tests, browser tests and CDK synthesis. |
| Sentinel rollout | [AWS deployment](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52507445293) passed for `624c5ad`. Independent host verification returned healthy HTTP, active watchdog and backup timers, matching container revisions, and an accepted SES test message. A separate HTTPS request returned 200. |
| Shared quota and competition evidence | [Feature CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52507275355) and [main CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52507943435) passed on `8a57cba`, including transaction rollback on global quota exhaustion and secret scanning. |
| Public licensed release | [Final CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52525852170), [publication](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52525851651), [AWS rollout](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52526563596), and [release tag](https://github.com/beharasurajofficial/NutriTrack-AI/releases/tag/v1.0.0-competition.1) verified for `d25beb7`. |

## Model and reasoning evidence

Historical development settings were recovered on December 29, 2026 by reading only `model`, `effort`, `timestamp`, and turn identifier fields from the owner's local Codex session metadata, deduplicated by turn ID. No message contents, private reasoning, credentials, or raw session logs are published. The recorded configuration is distinct from the product's Amazon Bedrock model.

| Recorded Codex model identifier | Reasoning effort | Distinct turns | Observed UTC date range |
| --- | --- | ---: | --- |
| `gpt-6.2-sol` | low | 59 | Dec 12–19, 2026 |
| `gpt-6.2-sol` | medium | 13 | Dec 19–29, 2026 |
| `gpt-6.3-astra` | medium | 2 | Dec 19, 2026 |
| **Total observed** | | **74** | |

The extracted records establish actual selected model and effort values for these turns, including the current work on December 29. They do not establish why every historical selection was made or the quality of hidden reasoning. The original metadata stays in the user's environment.

For future tasks, select the actual model available in Codex and record the selector setting, reasoning effort, task, commit and validation result. Prefer modest effort for documentation or isolated UI changes, medium effort for routine API and test development, and higher effort for cross-service architecture, security and difficult deployment debugging. Re-evaluate effort when evidence shows the problem is more complex than initially expected.

| Task | Effort selection guide | Validation |
| --- | --- | --- |
| Documentation and focused UI | Low or medium; use a fast available model | Review rendered UI or document against requirements |
| API, schema and test changes | Medium; use a coding-capable available model | Flyway migration and relevant unit/integration tests |
| AI integration and evaluations | Medium or high; use a model suited to cross-service work | Contract tests and consented weighed-meal evaluation |
| Security and architecture | High; use a model suited to analytical review | Threat review, role boundaries, security and regression tests |
| Debugging, performance, deployment | Medium initially; increase for unexplained cross-service failures | Reproduction, measurable result, CI and live checks |

The matrix is a prospective selection guide, not a claim about past settings.

## Current Codex session record

- Owner prompt: “Proceed with NutriTrack Sentinel first, configure failure alerts to beharasurajofficial@gmail.com, and implement the remaining competition requirements phase by phase. Test, push to main and deploy to AWS within my $20 budget.”
- Capability evidence: repository inspection, multi-file Java/Python changes, database migration, synthetic integration test, CI log diagnosis, Git commits, AWS budget inspection and SNS configuration.
- Engineering decision: use deterministic checks for reliable monitoring; reserve optional Bedrock diagnosis for aggregate incident metadata and cap it at two attempts per day. Preserve Java ownership of log records and Python ownership of model inference.
- Human approval: the owner authorized publication after passing security checks and provided December 30, 2026 as the workshop date.
- The owner chose the MIT License.
- The exact configuration records were recovered subsequently and are summarized in the model and reasoning evidence section above.

## Evidence inventory

| Evidence class | Items |
| --- | --- |
| Verified existing | Repository source, migration files, commit identifiers and the linked observed CI runs |
| Recoverable | Earlier prompts from authorized session history, prior CI logs and deployment run records |
| Missing | Historical reasons for individual model selections; physical iPhone and successful live speech transcript; verified submission receipt |
| Future capture | Wider measured photo validation, physical-device speech/video evidence and actual submission receipt |

## Bounded live text inference check — December 29, 2026

Three synthetic 100-gram food descriptions used the reference values in the curated catalog migration `V7__food_catalog.sql`. The private AI service used `apac.amazon.nova-lite-v1:0` and returned all three numerical estimates. A separate fixed-code Sentinel diagnostic returned a 635-character read-only response.

| Synthetic text input | Reference kcal | Estimated kcal | Request seconds |
| --- | ---: | ---: | ---: |
| Cooked white rice, no added fat | 129 | 130 | 1.41 |
| Boiled plain chickpeas | 164 | 164 | 0.98 |
| Boiled plain lentils | 116 | 116 | 0.83 |

Mean absolute error was 0.33 kcal for these three simple text inputs. This is a smoke measurement against curated references; image recognition and real-world portion accuracy need a consented weighed-meal evaluation. The check used no user data.

## Competition verification session

The owner requested camera and microphone testing, food photo accuracy evaluation, evidence pack updates and a final score. Camera capture on the signed-in live app succeeded at 640×480; voice recognition returned the application's typed-input fallback. Eight public Nutrition5k test images produced seven numeric estimates; mean absolute error was 69.11 kcal, with substantial portion error. See the [verification report and strict scorecard](COMPETITION-VERIFICATION.md) for dataset attribution, exact image identifiers, methods, results, scope and the remaining risks. The original estimated score was 82/100 before historical configuration recovery and the measured-portion follow-up.

Regression test iteration: [first CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52536783639) identified a Playwright launch-options scope error. [Second CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52537996290) passed eight browser tests, including simulated camera capture and speech transcription, and identified an ambiguous locator in the camera-denial test. The locator was scoped to the direct capture panel. [Verification pull request #7](https://github.com/beharasurajofficial/NutriTrack-AI/pull/7) contains the final checks and review trail.

## Reliability and measured-portion improvement session

Owner reported that dictation displayed “Dictation was unavailable. You can type your description.” and requested the remaining priorities. The previous browser-native speech service failed in the connected browser even though hardware endpoints were available. The new authenticated Java integration uses bounded Amazon Transcribe streaming over PCM, returns editable text, and shares the existing daily AI quota. Python remains the meal-vision and assistant inference service. Browser capture uses a same-origin AudioWorklet and releases microphone tracks on completion, error, or navigation. Local Compose explicitly uses simulated transcription. The [initial CI run](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52543559775) passed nine browser tests, including the new focused dictation checks, and found an older regression test that still expected the removed browser speech API. That test was corrected to exercise the new path.

To improve photo estimate accuracy without introducing another expensive model, sixteen real Nutrition5k photos were evaluated with an explicit measured portion, including eight additional deterministic test dishes. The same deployed Nova Lite model and prompt were used. The combined comparable mean absolute calorie error fell from 60.51 to 39.04 kcal; weighted absolute percentage error fell from 34.20% to 22.07%. These results establish the value of asking for a known weight; they do not establish an improvement for photos without such information. See [expanded evaluation](COMPETITION-VERIFICATION.md#measured-portion-follow-up) for sample identifiers and metrics. The UI includes the optional measured total portion and meal details, preserves the supplied weight, and pre-fills it in the catalog workflow when available.

The medium Pillow ImageMath advisory remains open upstream; the photo decoder already restricts inputs to JPEG and PNG and has no ImageMath calls. A new regression check supplies a signed integer TIFF under a misleading JPEG filename and verifies rejection at both image endpoints. This provides code-path mitigation evidence while awaiting a patched dependency.

### Final reliability delivery

[PR #8](https://github.com/beharasurajofficial/NutriTrack-AI/pull/8), [main CI](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52557045334), [image publication](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52557046499), and [AWS deployment](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52557574162) succeeded at revision `8457b8602a3a91bdd6e0e8289956e1143c8afec6`. Independent SSM command `788a72c6-31e5-4d60-861d-35b6eb6344cd` checked both deployed image labels and health, authenticated a disposable synthetic account, submitted 2.28 seconds of the [public AWS SDK speech sample](https://github.com/awslabs/amazon-transcribe-streaming-sdk/blob/develop/tests/integration/assets/test.wav), obtained HTTP 200 and the transcript “This is a test.” in 2.62 seconds, then removed the synthetic account. This verifies the production speech provider and authenticated API. The owner subsequently tested the live dictation interface by speaking the requested meal description and reported that it transcribed correctly. This is direct user-reported physical speech verification; the specific device and physical iPhone coverage remain unverified.

The [demo recording workflow](https://github.com/beharasurajofficial/NutriTrack-AI/actions/runs/52557051656) passed and produced a 2.94 MB captioned WebM from a disposable Compose environment. The [updated competition candidate release](https://github.com/beharasurajofficial/NutriTrack-AI/releases/tag/v1.0.0-competition.2) includes the [synthetic demonstration video](https://github.com/beharasurajofficial/NutriTrack-AI/releases/download/v1.0.0-competition.2/competition-demo.webm). The redacted single-file PDF containing public user/assistant chat, turn timestamps, recorded models, effort, token counts and capability categories is generated locally for the owner to upload; it is intentionally excluded from the public repository.

## Future session evidence template

| Field | Record |
| --- | --- |
| Date and task | Actual date, user objective and scoped prompt excerpt |
| Baseline | Commit, symptom or measured result before work |
| Codex settings | Observed model and reasoning effort, rationale for choice |
| Actions | Tools used, files changed, decisions, human review |
| Validation | Exact commands and run links, outcomes, failed attempts and corrections |
| Delivery | Commit, PR, deployment or release link, measured after-result |
| Limits | Unverified claims, residual risks and required human checks |

## Reproducibility and submission

- [Live pilot](https://nutritrack.100-61-193-138.sslip.io/)
- [CI runs](https://github.com/beharasurajofficial/NutriTrack-AI/actions/workflows/ci.yml)
- [Image publication](https://github.com/beharasurajofficial/NutriTrack-AI/actions/workflows/publish-pilot.yml)
- [AWS deployment](https://github.com/beharasurajofficial/NutriTrack-AI/actions/workflows/deploy-pilot.yml)

The owner corrected the workshop attendance date to **December 1, 2026**. Git records the initial repository commit on December 1, 2026 (`856a041`) and the pilot bootstrap on December 12, 2026 (`324d2ed`); the observed Codex project session begins December 12. The recorded start dates fit the supplied one-month workshop window. The corresponding calendar-month deadline is January 1, 2027; confirm the organizer's exact time and timezone and retain the submission receipt. Public repository visibility and the final release were independently verified.
