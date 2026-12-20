# Private pilot deployment with Mumbai AWS services

## Account inputs

| Input | Required value |
| --- | --- |
| AWS account | Target account ID or alias, with the account ID resolved during preflight |
| Bootstrap access | Existing AWS IAM Identity Center/SSO profile name or bootstrap role ARN, plus an authenticated short-lived session |
| GitHub deployment | GitHub environment `pilot`, deploy role ARN, and the approved deployment ref or tag and reviewer. Keep the repository and pilot private |
| Networking | Permission to create a dedicated VPC and subnet, or existing VPC and public subnet IDs approved for the pilot. Confirm the hostname and give access to update its DNS record or name the person who will make that change |
| Bedrock | A Converse model ID or inference-profile ARN that accepts text and images from `ap-south-1`, and whether inference may leave Mumbai. Confirm any required provider entitlement in the target account |
| Cost | Approved monthly amount and currency, budget alert recipient, and initial daily AI attempt quota. Default application quota is 10 attempts per account per UTC day |
| Data and service | Pilot username, authorized participants, backup retention and recovery targets, and an operator to receive alerts. Use HTTPS and Secure cookies |

Share identifiers and decisions only. Supply the login password through a
password manager and put its Spring-compatible BCrypt hash and database
password in AWS Secrets Manager. Never send access keys or secret values in
chat. The app does not need a separate Bedrock API key.

## IAM split

- **One-time bootstrap operator.** Use an SSO role authorized to create or
  approve the GitHub OIDC trust, CloudFormation stack and execution role, and
  provision pilot EC2/VPC/EBS, ECR, S3, Secrets Manager, CloudWatch and AWS Budgets.
  Scope `iam:PassRole` to the pilot CloudFormation execution role and the EC2
  instance role as appropriate. If the DNS zone is in another account or
  provider, establish separate DNS access.
- **CloudFormation execution role.** Grant only the resource creation and
  update actions required by the reviewed deployment template. The existing
  template provisions media storage only. Final deploy permissions are
  determined from the compute and operations resources once those are defined.
- **GitHub deploy role.** Trust `token.actions.githubusercontent.com` with
  audience `sts.amazonaws.com` and subject
  `repo:beharasurajofficial/NutriTrack-AI:environment:pilot`. Protect that
  environment with the approved ref and reviewer when supported. Allow ECR
  authentication and push to the pilot repository, and only the chosen
  rollout operation against the pilot stack or tagged host. Ordinary CI does
  not assume this role.
- **EC2 instance role.** Use Systems Manager for operator access and ECR pull
  permissions for the pilot image repository. Give it
  `secretsmanager:GetSecretValue` on the pilot secrets, and `kms:Decrypt`
  on the associated key if using a customer-managed key. Enable IMDSv2 and
  verify container credential access with the selected network and metadata
  hop settings. Grant `bedrock:InvokeModel` on the approved foundation
  model or inference profile and its required destination model ARNs.
  Restrict CloudWatch writes to the pilot log group.
- **Backup access.** Scope the backup job to put and restore objects in a
  separate encrypted backup prefix, with list access constrained to that
  prefix. Photo analysis currently sends normalized image bytes to Bedrock
  and requires no S3 access. Grant scoped media object permissions only if
  storing media is enabled later.

## Settings and verification

The Python container receives `AWS_REGION=ap-south-1` and the approved
`BEDROCK_MODEL_ID`. The Java container receives `PILOT_AI_DAILY_LIMIT`
and calls `http://ai-service:8000` over a private Compose network. Read `PILOT_USERNAME`,
`PILOT_PASSWORD_HASH`, and the database connection settings from the pilot
configuration and secrets. Set `PILOT_SECURE_COOKIE=true`. Current development
Compose is intended for localhost only.

Amazon Nova Lite via `apac.amazon.nova-lite-v1:0` is a candidate if you approve
APAC routing. AWS lists geographic cross-Region inference from Mumbai for this
model. If inference must stay in Mumbai or India, select a model or profile
that satisfies that constraint and verify its destination ARNs before enabling it.

Before inviting participants, validate the account and IAM identity, estimate
costs for the instance and storage, verify the model with one text and one
synthetic-image request, verify HTTPS and mobile installation, exercise manual
logging with Bedrock disabled, and restore a test database backup. The current
app has one infrastructure-provisioned operator account. The operator can issue
one-time codes so each participant registers with individual credentials.

## Rollout on the existing pilot instance

The confirmed setup uses an existing EC2 instance in `us-east-1` behind Caddy
and a separate S3 backup bucket. Keep the Caddy upstream on `127.0.0.1:8080`.
PostgreSQL and FastAPI have no host port mappings. The media-storage template is not
part of this rollout.

1. Set the GitHub `pilot` environment variable `AWS_DEPLOY_ROLE_ARN` to the
   existing ECR publishing role ARN. Review the release commit and CI result.
   Verify the environment allows only `main`. If required reviewers are
   available, configure the designated reviewer. Keep the actual instance
   rollout an explicit operator action through Systems Manager.
2. After the publish workflow is on `main`, dispatch **Publish pilot image**
   using `main`. Copy the two digest references from the run summary.
   The workflow publishes the Java app and Python AI images to the same
   scoped ECR repository, without changing the EC2 host.
3. Start a Systems Manager session on the confirmed pilot instance. Put the
   reviewed infrastructure files in a root-controlled directory such as
   `/opt/nutritrack/infrastructure`. Verify AWS CLI, Python 3, Docker Engine,
   and Docker Compose v2 are installed. Verify the operator account and region
   against the deployment approval. Run these commands from the host as root,
   filling only the approved image URI and backup bucket:

   ```bash
   cd /opt/nutritrack/infrastructure
   export AWS_REGION=ap-south-1
   export PILOT_IMAGE='ACCOUNT.dkr.ecr.ap-south-1.amazonaws.com/nutritrack-pilot@sha256:JAVA_DIGEST'
   export PILOT_AI_IMAGE='ACCOUNT.dkr.ecr.ap-south-1.amazonaws.com/nutritrack-pilot@sha256:PYTHON_DIGEST'
   export PILOT_BACKUP_BUCKET='APPROVED_BACKUP_BUCKET'
   export BEDROCK_MODEL_ID=''
   bash load-pilot-secrets.sh
   registry="${PILOT_IMAGE%%/*}"
   set -o pipefail
   aws ecr get-login-password | docker login --username AWS --password-stdin "$registry" || exit 1
   docker compose -f compose.pilot.yaml pull || exit 1
   docker compose -f compose.pilot.yaml up -d --wait || exit 1
   ```

4. Verify the HTTPS URL and secure cookie behavior. With AI disabled, log and
   remove a synthetic meal and fitness entry. Check installation and camera
   capture on a phone. Run `bash check-pilot-backup.sh` to upload an encrypted
   dump, retrieve it, compare the bytes, and restore into a disposable test
   database. Confirm backup retention and schedule separately before real data
   is collected.
5. Export the approved `BEDROCK_MODEL_ID` and run
   `docker compose -f compose.pilot.yaml up -d --no-deps ai-service` to enable live
   inference. Confirm a synthetic text draft and image draft through the web
   app. Record both running digests and the model ID. To roll back, restore the
   previous Compose revision with its approved image digests, after checking
   Flyway migration compatibility.

The secret loader expects the JSON fields `POSTGRES_PASSWORD` and
`PILOT_PASSWORD_HASH` in `nutritrack/pilot`. It writes restricted files
for the containers and stops if an existing PostgreSQL password would be
replaced without rotation. The budget notification needs an email address
before creation.

For an inference failure, the AI container logs the failure category and, when
Bedrock rejects a request, the provider error code and request ID. In CloudShell,
filter the pilot log group using a start time in epoch milliseconds:

```bash
aws logs filter-log-events --region ap-south-1 --log-group-name /nutritrack/pilot \
  --start-time "$(date -d '2 hours ago' +%s)000" \
  --filter-pattern '"inference unavailable"'
```

References:

- [GitHub Actions OIDC trust for AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)
- [AWS Bedrock Converse permissions and image handling](https://docs.aws.amazon.com/bedrock/latest/userguide/conversation-inference.html)
- [AWS Bedrock regional model support](https://docs.aws.amazon.com/bedrock/latest/userguide/models-regions.html)
- [Amazon Nova Lite model card](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.html)
- [Checking cross-Region inference destinations](https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-support.html)
- [AWS Systems Manager instance permissions](https://docs.aws.amazon.com/systems-manager/latest/userguide/setup-instance-permissions.html)

## Automated pilot release

After CI passes on main, dispatch the Publish pilot image workflow and wait
for both immutable image digests. Dispatch Deploy pilot on the same revision.
The workflow requires the pilot OIDC role to describe the ECR images, invoke
AWS-RunShellScript on the existing EC2 instance and retrieve command status.
The host retains its existing credentials, media bucket setting, database
volume, and JWT signing key. Keep the preceding compose file and environment
for rollback. Database migrations must remain backward-compatible.

The pilot sender uses Amazon SES in ap-south-1. Sandbox restrictions require
verified recipients. In production use the verified sender identity and
request production access before accepting general signups. The host
uses restricted IAM permissions for SES and private S3 media.

## Daily backup operations

The installed nutritrack-backup.timer starts an encrypted PostgreSQL backup at 02:00 UTC daily, with a short randomized delay. The backup script excludes transient auth sessions, refresh tokens, email links, invitations, capture sessions and analysis jobs. The S3 backup prefix has a 90-day expiration policy. Deployment snapshots preserve the complete database for rollback and use the same retention. To verify the schedule, inspect systemctl list-timers nutritrack-backup.timer and the journal for nutritrack-backup.service.

The NutriTrackPilotMonitoring CDK stack manages EC2 status-check and sustained CPU alarms. Its SNS operations email subscription is confirmed. The existing monthly AWS budget alert remains configured for 20 USD.
