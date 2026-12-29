# NutriTrack AI contributor instructions

- Preserve the Java 21 Spring Boot API, Python 3.12 FastAPI AI service, React PWA, and PostgreSQL boundaries. Python performs inference and does not own account or health records.
- Keep all user records scoped to the authenticated owner. Use Flyway migrations for schema changes; do not rewrite an applied migration.
- Meal models return editable estimates. Confirmed logs require explicit user action. Keep manual logging operational when inference fails.
- Never commit credentials, tokens, real user data, or private photos. Use synthetic fixtures and redact operational logs.
- Stay inside the AWS pilot budget: reuse existing infrastructure, enforce account and shared daily inference limits, avoid unbounded background inference, and check the budget before adding paid services.
- Use the existing Docker Compose development workflow. Run `python -m pytest -q` in `ai-service`, `./mvnw test` in `backend`, and `npm test`, `npm run typecheck`, and `npx playwright test` in `frontend` as applicable. The CI workflow runs the integrated smoke checks and security scan.
- Make focused commits. Pass feature CI before promoting to main, publish immutable image digests, and deploy through the existing AWS workflow. Confirm image revision, health, and the user-facing endpoint after rollout.
- Record actual model selection, reasoning effort (when observable), engineering actions, test evidence, and limitations in `documentation/CODEX-EVIDENCE.md`. Do not invent historical model metadata or completed checks.
