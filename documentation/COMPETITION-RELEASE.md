# Competition release checklist

## Demo with synthetic entries

1. Start the app using the README Docker Compose instructions or open the deployed pilot from an authorized network.
2. Create a unique account, verify email, sign in and complete or skip the initial profile setup.
3. Log a meal manually and inspect the calorie and macro progress cards. In a Bedrock-enabled environment, upload a meal photo, review the image and editable candidate, then confirm.
4. Add a workout and weight; inspect calorie expenditure, workout history and progress. Ask both read-only assistants about the recorded history.
5. Review the profile, export the synthetic data and delete the demo account when finished.
6. For the Sentinel demonstration, run `python3 tests/sentinel_smoke.py` against a disposable local Compose environment with the Sentinel scan interval set to 1000 milliseconds. Verify the incident email in Mailpit, the deduplicated incident, and recovery. Do not insert faults into a production user database.

## Release evidence and prerequisites

- Feature and main CI must pass; record run URLs and the deployed Git revision.
- Verify the release's anonymous session endpoint and Sentinel health, S3 backup and restore procedure, and AWS budget before launch.
- Scan the full Git history for detected secrets before enabling public repository visibility. Never publish real user data or authentication material.
- Record the exact workshop date (December 30, 2026) and submission receipt; confirm the official competition deadline with the organizer.
- The physical iPhone/desktop camera and microphone permission checks require the intended devices. Browser automation covers Chromium and mobile WebKit but does not substitute for device testing.
- For measured AI accuracy, use the consented, weighed meal manifest at `ai-service/evaluation/manifest.example.csv` with representative dishes and documented reference weights/calories. Run `evaluate_meals.py` with an explicit sample cap against a private enabled AI service, record the model configuration, sample count, success rate and error metrics. Never use generated labels as ground truth. Do not publish raw identifiable meal photos.
- A FoodData Central production API key is an optional future dependency; the curated catalog is available now.

The repository and Docker Compose source provide a runnable release without AWS credentials. The cloud pilot's configured model enables live image analysis and the assistants; the default local model is disabled and manual logging remains operational.
