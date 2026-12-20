# Architecture decisions

## Services

React TypeScript is served by the Java Spring Boot gateway. Java owns authorization, persistent records, nutrition calculations, capture sessions, asynchronous analysis jobs and private media authorization. Python FastAPI owns validation, image normalization and Bedrock inference. Python has no direct PostgreSQL access. Both services are independently built and deployed.

The original design mentions Spring AI in Java. The implementation uses Boto3 inside the Python boundary, preserving the user's later request for a dedicated Python modelling service.

## Authentication

Registration is public. New participants choose a case-insensitive unique username and verify their email. The Java backend issues short-lived JWTs and rotates opaque hashed refresh tokens. Sessions are checked against PostgreSQL for revocation. CSRF uses a separate server-side session. The AWS instance role sends transactional verification and recovery messages through SES, with production access granted.

## Nutrition and retention

Meal items preserve portions and nutrition provenance. The gateway sums confirmed item calories and tracks missing macro values. Dated goals preserve historic targets. Model estimates remain editable, and catalog matches require the user to confirm preparation and portion.

Analysis jobs are durable, with bounded execution and idempotent submission. Ambiguous interrupted model calls are marked failed to avoid repeating provider charges. Jobs clear raw inputs after processing and expire after 24 hours. Image objects use AES-256 encryption, user-scoped signed access and a lifecycle rule for orphan cleanup.

## Deployment

The private pilot uses the existing EC2 host in us-east-1 and AWS services in ap-south-1. GitHub Actions builds images after integration checks, and the approved pilot environment deploys immutable image digests using OIDC and SSM. Java CDK and CloudFormation describe media storage. The existing EC2 host and other previously provisioned resources require further infrastructure-as-code adoption.

## Evaluation

Provide a consented weighed meal dataset using the fields in ai-service/evaluation/manifest.example.csv. Include the image relative to the manifest, acceptable names separated by a vertical bar, measured portion grams, measured or reference calories and explicit consent. Keep these files outside Git.

Run from an environment with private access to the Python API:

```bash
python ai-service/evaluation/evaluate_meals.py /path/to/manifest.csv --max-samples 10 --base-url http://127.0.0.1:8000
```

Choose a small sample limit when Bedrock is enabled. The tool reports identification, portion and calorie errors, coverage and latency. An optional user-supplied cost per request provides an estimate. Actual provider billing may differ because requests can be retried. Real accuracy and cost measurements require a real consented dataset.
