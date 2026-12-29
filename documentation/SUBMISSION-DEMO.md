# Submission demonstration guide

## Two-minute presentation

| Time | Show | Explain |
| --- | --- | --- |
| 0:00–0:15 | Landing and account | NutriTrack addresses the effort required to record nutrition and fitness consistently. |
| 0:15–0:40 | Nutrition dashboard, Log meals and camera upload | Capture a meal, enter measured grams if available, review the candidate values, then confirm. |
| 0:40–0:55 | Dictation | Record a short description, stop, review editable text and estimate the meal. If showing a local demo, identify its simulated transcript. |
| 0:55–1:15 | Fitness dashboard and workout history | Log activity and body weight; show calorie burn and progress graphs. |
| 1:15–1:35 | Nutrition and fitness assistants, Sentinel | Explain bounded read-only insights, deterministic integrity checks, incident history and owner notification. |
| 1:35–2:00 | Repository and verification evidence | Present CI, deployment, measured photo-only and weight-assisted benchmark, model/effort evidence, and known limitations. |

For an on-device demo, use an authorized synthetic account with no private health records. Avoid exposing credentials, browser session tokens, or real user logs. The live application and runnable repository are linked in the Evidence Pack.

## Architecture diagram

```mermaid
flowchart LR
    UI[React PWA] --> API[Java Spring Boot API]
    API --> DB[(PostgreSQL)]
    API --> AI[Python FastAPI meal and assistant inference]
    AI --> Bedrock[Amazon Bedrock]
    API --> Voice[Amazon Transcribe streaming]
    API --> S3[Private S3 media and backups]
    API --> Sentinel[Sentinel scheduled monitoring]
    Sentinel --> DB
    Sentinel --> SES[Amazon SES alerts]
    Sentinel --> AI
    CW[CloudWatch and host watchdog] --> SES
```

The AWS-hosted Java and Python services are deployed as separate containers. Transcribe performs the speech recognition through the supported Java SDK, while meal and assistant model calls remain in the private Python service.

The `Record competition demo` GitHub Actions workflow records a silent, captioned browser demonstration in a disposable Compose environment and uploads `competition-demo.webm`. It uses synthetic log records, the public research photo identified above, a fake microphone, and the local mock inference mode. This captures the interface and recording flow without exposing real accounts or claiming that simulated output is a live model response.
