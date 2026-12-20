# NutriTrack architecture implementation review

Reference: NutriTrack AI - E2E Architecture, version 1.0, 02 December 2026. The original attachment is the baseline. The separately deployed Python service owns inference, reflecting the subsequent architecture decision.

| PDF page | Requirement | Implementation status |
| --- | --- | --- |
| 1 | Adult nutrition and fitness pilot | Public verified email accounts with unique usernames, profile and goals, PWA, manual and AI food capture, fitness and history are implemented. |
| 2–4 | Workspace and development | Java 21, Python 3.12, Node 22, React TypeScript, PostgreSQL 17, Flyway, pinned Maven wrapper and lockfiles, devcontainer, GitHub Actions, dev-only OpenAPI. |
| 5 | Service boundaries | React gateway, Java modular application, PostgreSQL, private Python inference, managed Bedrock, and S3. Bedrock calls originate in Python instead of the proposed Spring AI adapter. |
| 6 | Multimodal food pipeline | Text, browser voice transcription, upload, direct camera, QR capture, barcode, bounded image processing, candidate ingredients/grams, editable draft, durable async jobs, model/prompt metadata, local USDA catalog matches. Live USDA search requires a FoodData Central API key. |
| 7 | QR protocol | Single-use hashed tokens and scoped grants, expiry, cancellation, owner-only SSE, polling fallback, persisted photo jobs, private signed image access. The capture uses READY and CANCELLED states for draft handoff; confirmation happens through the ordinary meal transaction. |
| 8 | Relational data | UUID account identities and owner integrity FKs, owner-scoped meals and items, goal/target history, timestamped meal data, fitness, capture, jobs/media references, hashed refresh sessions, audit events. Workout entries support distinct exercise children, repetitions, load, start time and optional net-energy estimates. Media references are held on analysis jobs. |
| 9 | API contracts | Auth registration, verification, recovery, logout and refresh; profile and goals; jobs, meals, date-range pagination, QR events, fitness, dashboard, analytics, food and assistant endpoints. Profile and meal edits use PUT (the existing API contract). OpenAPI is exposed in development. Error handling uses validated status codes and request IDs for inference. |
| 10 | Energy and fitness | Adult Mifflin-St Jeor estimates, choice of manual, activity factor or component accounting, non-overlap checks, macro and remaining-target calculations, 10% illustrative sensitivity range, week/history views, read-only assistant. |
| 11 | Security and privacy | JWT HttpOnly cookies, hashed rotating refresh tokens, CSRF, rate limits, account export and deletion, owner integrity constraints, metadata stripping, secure S3 with lifecycle, audit events, encrypted backups, CI secret scan and dependency audits where configured. |
| 12 | AWS deployment | EC2 pilot in us-east-1, Mumbai ECR, Bedrock and media storage, SES, operational CloudWatch alarms and SNS, $20 monthly budget alert, OIDC image and rollout workflows, daily scheduled encrypted backups and 90-day retention. Java CDK media and monitoring templates are present. Existing EC2 and account resources need a separate controlled import if complete CDK ownership is required. |
| 13 | Quality | JUnit/Mockito, pytest, Vitest, Chromium and mobile WebKit integration, ownership, CSRF, migration, replay and fallback checks, live synthetic Bedrock/S3/SES test, isolated backup restoration. Physical-device permission tests and consented weighed-meal accuracy measurements remain release gates. |
| 14 | Delivery | Tested feature phases were promoted using feature branch CI, main image publication, and SSM rollout. The existing pilot host supports public registration by user request. |

## Outstanding release dependencies

- AWS SES production access is granted; transactional verification and recovery mail is enabled.
- A USDA FoodData Central production API key is needed to enable live catalog search.
- The evaluation harness requires consented images with weighed portion and calorie reference data. No accuracy figures are asserted before that evaluation.
- Test on the intended physical iPhone and desktop browser, including camera and microphone permissions and network reconnect.
- Review the privacy notice and retention policy for the intended public audience. Public registration uses unique usernames and requires verified email.
- Adopt the existing EC2 instance, network, ECR, IAM and backup bucket into infrastructure as code through a separately reviewed import. Avoid creating duplicate stateful resources.

The baseline explicitly excludes native mobile stores, wearables, payments, social functionality, GPU training and autonomous medical advice.
