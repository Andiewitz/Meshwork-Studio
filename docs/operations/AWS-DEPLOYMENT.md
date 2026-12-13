# AWS Deployment Guide — Free-Tier Offload

This document is the end-to-end deployment guide for all AWS services added to the
existing Meshwork Studio EC2 deployment. Everything here is grounded in the actual
Terraform in `infra/aws/` and the scripts in `scripts/`. Nothing here requires a
second EC2 instance, RDS, ElastiCache, ALB, or NAT gateway.

**Current state:** Terraform and Lambda code exist locally and have been validated.
Nothing has been applied to AWS yet. Work through the five phases below in order.

---

## What Gets Deployed

| Phase | What                                       | AWS Services                         | Cost                  |
| ----- | ------------------------------------------ | ------------------------------------ | --------------------- |
| 1     | Foundation — IAM, SSM, budgets, OIDC       | IAM, SSM, Budgets                    | Free                  |
| 2     | S3 storage — backups + artifact plans      | S3                                   | ~$0.12/month per 5 GB |
| 3     | Observability — logs, alarms, health probe | CloudWatch, EventBridge, SNS, Lambda | Within free tier      |
| 4     | Architecture plan storage wired up         | S3 (from Phase 2)                    | No addition           |
| 5     | Cognito + queued email via SQS/Lambda/SES  | Cognito, SQS, KMS, Lambda, SES       | ~$1–3/month           |

> [!IMPORTANT]
> The ~$1/month KMS key created for the Cognito custom email sender is the only
> near-certain fixed cost. Everything else depends on usage. Budgets alert at 80%
> of your thresholds — they do not stop charges.

---

## Prerequisites

Before touching Terraform, collect the following from your AWS Console:

| Value                      | Where to find it                                      | Used for          |
| -------------------------- | ----------------------------------------------------- | ----------------- |
| AWS account ID (12 digits) | Console top-right → account menu                      | `aws_account_id`  |
| EC2 instance ID (`i-…`)    | EC2 → Instances                                       | `ec2_instance_id` |
| EC2 IAM role name          | EC2 → Instances → IAM Role → role name only (not ARN) | `ec2_role_name`   |
| Public HTTPS origin        | Your domain, e.g. `https://app.yourdomain.com`        | `app_origin`      |
| Sending domain             | e.g. `yourdomain.com`                                 | `email_domain`    |
| Sending address            | e.g. `no-reply@yourdomain.com`                        | `email_from`      |
| Alert recipient email      | Your inbox for alarms and budget alerts               | `alert_email`     |

> [!NOTE]
> Your EC2 instance **must** already have an IAM instance profile/role attached.
> If it currently has no role, create one with no policies and attach it in the
> EC2 console before continuing. The Terraform here adds policies to whatever
> role name you supply; it does not create the role itself.

---

## Phase 0 — Validate Locally (No AWS Credentials Needed)

Do this first. All validation runs against mocked providers; nothing hits AWS.

```bash
# 1. Build and test the Lambda functions
cd infra/aws/functions
npm ci
npm test
npm run build
cd ..

# 2. Validate Terraform syntax and structure
terraform init -backend=false
terraform fmt -check -recursive
terraform validate
terraform test
```

All 12 Lambda tests and both Terraform mocked plan tests should pass.

---

## Phase 1 — Foundation: IAM, SSM, GitHub OIDC, Budgets

**What this does:** Attaches SSM access to your EC2 role so you can use Session Manager
instead of SSH, creates the GitHub OIDC deploy role, sets budget alerts, and writes
runtime configuration into SSM Parameter Store.

**Cost:** Free. IAM, SSM Standard parameters, and Budgets have no service charge.

### Step 1.1 — Fill in your variables

```bash
cd infra/aws
cp terraform.tfvars.example terraform.tfvars
```

Edit `terraform.tfvars`:

```hcl
aws_account_id  = "YOUR_12_DIGIT_ACCOUNT_ID"
ec2_instance_id = "i-YOUR_INSTANCE_ID"
ec2_role_name   = "your-existing-ec2-role-name"
app_origin      = "https://app.yourdomain.com"
email_domain    = "yourdomain.com"
email_from      = "no-reply@yourdomain.com"
alert_email     = "you@yourdomain.com"

# Adjust to match your actual EC2+EBS+IP monthly bill:
monthly_addon_budget   = 5
monthly_account_budget = 30
```

If your AWS account already has a GitHub OIDC provider (check IAM → Identity
providers), add:

```hcl
github_oidc_provider_arn = "arn:aws:iam::YOUR_ACCOUNT_ID:oidc-provider/token.actions.githubusercontent.com"
```

### Step 1.2 — Terraform plan and apply

You need AWS credentials in the environment where you run Terraform. Use either
`aws configure` on your machine or the AWS Console's CloudShell.

```bash
# Configure credentials — one of:
# A) aws configure (local)
# B) AWS CloudShell in browser (credentials auto-provided)

# From infra/aws/:
terraform plan -out=foundation.tfplan

# Review the plan. You should see resources for:
#   IAM policies/roles, SSM parameters, S3 buckets, CloudWatch log groups,
#   alarms, EventBridge schedules, SNS topic, SQS queues, Lambda functions,
#   Cognito pool, KMS key, SES identity, Budgets.

terraform apply foundation.tfplan
```

> [!WARNING]
> `terraform.tfstate` contains resource details — do NOT commit it to Git.
> For shared operations, configure a remote S3 backend before sharing state.

### Step 1.3 — Save Terraform outputs

```bash
terraform output -json > infra/aws/outputs.json
```

Key outputs you will use in later phases:

| Output                       | Used for                                    |
| ---------------------------- | ------------------------------------------- |
| `backup_s3_uri`              | `BACKUP_S3_URI` env var on EC2              |
| `architecture_plans_bucket`  | `ARTIFACT_S3_BUCKET` env var on EC2         |
| `cloudwatch_agent_parameter` | CloudWatch agent SSM parameter name         |
| `github_deploy_role_arn`     | `AWS_DEPLOY_ROLE_ARN` in GitHub Actions     |
| `ssm_deploy_document`        | `AWS_DEPLOY_DOCUMENT` in GitHub Actions     |
| `ses_dkim_records`           | DNS records to publish at your DNS provider |
| `deploy_wrapper`             | Shell script to install on EC2              |

### Step 1.4 — Configure GitHub Actions

In your GitHub repository:

1. **Settings → Environments → New environment**, name it `production`
2. Add these **environment variables** (not secrets):
   - `AWS_DEPLOY_ROLE_ARN` — from `github_deploy_role_arn` output
   - `AWS_INSTANCE_ID` — your EC2 instance ID
   - `AWS_DEPLOY_DOCUMENT` — from `ssm_deploy_document` output
   - `AWS_REGION` — `us-east-1` (or your chosen region)
3. Protect the environment: require a reviewer for production deployments

### Step 1.5 — Install the deploy wrapper on EC2

```bash
# Extract the wrapper from Terraform output
terraform output -raw deploy_wrapper > /tmp/meshwork-deploy

# Install on EC2 via SSH:
scp /tmp/meshwork-deploy ubuntu@your-ec2:/tmp/meshwork-deploy
ssh ubuntu@your-ec2 'sudo mv /tmp/meshwork-deploy /usr/local/sbin/meshwork-deploy \
  && sudo chmod 700 /usr/local/sbin/meshwork-deploy \
  && sudo chown root:root /usr/local/sbin/meshwork-deploy'
```

### Step 1.6 — Verify SSM connectivity

```bash
aws ssm start-session --target YOUR_INSTANCE_ID --region us-east-1
```

If this opens a shell, SSM is working. You can now use Session Manager instead of SSH.

---

## Phase 2 — S3 Storage: Backups + Architecture Plans

**Cost:** Buckets are created by the Phase 1 apply. Storage is ~$0.023/GB-month in
us-east-1; 5 GB of daily archives costs ~$0.12/month.

Terraform has created:

- `meshwork-prod-ACCOUNT_ID-db-backups` — versioned, private, TLS-only, 14-day lifecycle
- `meshwork-prod-ACCOUNT_ID-architecture-plans` — private, encrypted, TLS-only

### Step 2.1 — Enable DynamoDB PITR on the canvas table

The backup runner requires PITR. Terraform does not manage the existing canvas table —
enable it manually:

```bash
aws dynamodb update-continuous-backups \
  --table-name meshwork-canvas \
  --point-in-time-recovery-specification PointInTimeRecoveryEnabled=true \
  --region us-east-1

# Verify:
aws dynamodb describe-continuous-backups \
  --table-name meshwork-canvas \
  --region us-east-1
```

### Step 2.2 — Set environment variables on EC2

Via Session Manager or SSH, add to the application `.env` / PM2 ecosystem file:

```bash
BACKUP_S3_URI=s3://meshwork-prod-ACCOUNT_ID-db-backups/backups/
ARTIFACT_S3_BUCKET=meshwork-prod-ACCOUNT_ID-architecture-plans
AWS_REGION=us-east-1

# IMPORTANT: Remove these if they exist — EC2 must use its instance role:
# AWS_ACCESS_KEY_ID  (must NOT be set)
# AWS_SECRET_ACCESS_KEY  (must NOT be set)
```

### Step 2.3 — Run a manual backup and verify

On EC2:

```bash
cd /home/ubuntu/meshwork-studiov2
npm run db:backup
```

Check S3 for the manifest:

```bash
aws s3 ls s3://meshwork-prod-ACCOUNT_ID-db-backups/backups/ --recursive
# Expected files: auth.dump, workspace.dump, ai.dump, metrics.dump,
#                 globals.sql, canvas-scan.json.gz, manifest.json
```

### Step 2.4 — Install the nightly backup timer

On EC2:

```bash
cd /home/ubuntu/meshwork-studiov2
sudo bash scripts/install-backup-timer.sh
systemctl status meshwork-backup.timer
```

---

## Phase 3 — Observability: CloudWatch, Alarms, Health Probe

**Cost:** Within free tier at low volume.

- 5 GB/month log ingestion: free
- 10 custom metrics: free (you use 2 — mem and disk)
- 10 alarm metrics: free (you have 8)
- 3 dashboards: free
- SNS email: 1,000/month free
- EventBridge Scheduler: 14M invocations/month free

### Step 3.1 — Confirm the SNS email subscription

After `terraform apply`, AWS sends a confirmation email to `alert_email`.
**You must click the confirmation link or no alarms will deliver.**
Check your inbox now.

### Step 3.2 — Install the CloudWatch agent on EC2

The agent configuration is already stored in SSM Parameter Store from Phase 1.

**Option A — via SSM Distributor (no SSH required):**

```bash
# Install the agent:
aws ssm send-command \
  --document-name "AWS-ConfigureAWSPackage" \
  --targets "Key=instanceids,Values=YOUR_INSTANCE_ID" \
  --parameters '{"action":["Install"],"name":["AmazonCloudWatchAgent"]}' \
  --region us-east-1

# Wait ~2 minutes, then start with the SSM-stored config:
aws ssm send-command \
  --document-name "AmazonCloudWatch-ManageAgent" \
  --targets "Key=instanceids,Values=YOUR_INSTANCE_ID" \
  --parameters '{"action":["configure"],"mode":["ec2"],"optionalConfigurationSource":["ssm"],"optionalConfigurationLocation":["/meshwork-prod/cloudwatch-agent"],"optionalRestart":["yes"]}' \
  --region us-east-1
```

**Option B — directly on EC2:**

```bash
sudo /opt/aws/amazon-cloudwatch-agent/bin/amazon-cloudwatch-agent-ctl \
  -a fetch-config -m ec2 -c ssm:/meshwork-prod/cloudwatch-agent -s
```

> [!NOTE]
> The agent config collects from PM2 logs at `/home/ubuntu/.pm2/logs/` and NGINX
> errors at `/var/log/nginx/error.log`. Verify these paths exist on your instance
> before starting. If they differ, update the SSM parameter.

### Step 3.3 — Verify metrics flowing

After ~5 minutes:

```bash
aws cloudwatch get-metric-statistics \
  --namespace Meshwork/prod \
  --metric-name mem_used_percent \
  --dimensions Name=InstanceId,Value=YOUR_INSTANCE_ID \
  --start-time "$(date -u -d '10 minutes ago' +%Y-%m-%dT%H:%M:%S)" \
  --end-time "$(date -u +%Y-%m-%dT%H:%M:%S)" \
  --period 300 \
  --statistics Average \
  --region us-east-1
```

If no data points appear, check the agent log on EC2:

```bash
sudo tail -f /opt/aws/amazon-cloudwatch-agent/logs/amazon-cloudwatch-agent.log
```

### Step 3.4 — Verify the 8 alarms

In AWS Console → CloudWatch → Alarms, you should see:

| Alarm name                  | Triggers when                                            |
| --------------------------- | -------------------------------------------------------- |
| `meshwork-prod-instance`    | EC2 status check fails                                   |
| `meshwork-prod-disk`        | Disk > 85% used                                          |
| `meshwork-prod-health`      | Public HTTPS probe returns failure (checked every 5 min) |
| `meshwork-prod-backups`     | No successful backup in 36 hours                         |
| `meshwork-prod-dlq`         | Email dead-letter queue has messages                     |
| `meshwork-prod-backlog`     | Email queue oldest message > 2 min old                   |
| `meshwork-prod-worker`      | Email Lambda error count > 0                             |
| `meshwork-prod-application` | Node error log count > 5 in 5 min                        |

> [!NOTE]
> `health` and `backups` alarms use `treat_missing_data = breaching` — they will
> fire until metrics start flowing. This is intentional: silence is not healthy.

---

## Phase 4 — Architecture Plan Storage (Wire Up)

The S3 bucket was created in Phase 1. This phase activates it in the app.

### Step 4.1 — Set the env var and restart

On EC2, in your `.env` / PM2 config:

```bash
ARTIFACT_S3_BUCKET=meshwork-prod-ACCOUNT_ID-architecture-plans
AWS_REGION=us-east-1
```

Restart Node:

```bash
pm2 restart meshwork --update-env

# Or via the SSM parameter loader:
node dist/recovery/with-aws-env.cjs /meshwork-prod/runtime pm2 restart meshwork --update-env
```

### Step 4.2 — Smoke test

Create an architecture plan from the workspace UI. Verify the object appears:

```bash
aws s3 ls s3://meshwork-prod-ACCOUNT_ID-architecture-plans/projects/ --recursive
```

---

## Phase 5 — Cognito + Queued Email (SQS / Lambda / SES)

> [!IMPORTANT]
> This phase creates a customer-managed KMS key for the Cognito custom email sender.
> **This key costs approximately $1/month** from the moment it is created, regardless
> of usage. Only proceed if you want queued Cognito verification email. Skipping this
> phase and keeping Go SMTP auth costs $0 more.

**What this adds:**

- Cognito Lite user pool (10,000 MAU/month free)
- SQS email queue + dead-letter queue (1M requests/month free)
- Lambda: intake (custom sender hook) + worker (SES delivery) + monitor
- SES verified sender domain
- KMS key for Cognito code encryption

### Step 5.1 — Publish DKIM records at your DNS provider

```bash
terraform output -json ses_dkim_records
```

This outputs three CNAME records. Add them at your DNS provider (Cloudflare,
Route 53, Namecheap, etc.):

```
NAME:  <TOKEN>._domainkey.yourdomain.com
TYPE:  CNAME
VALUE: <TOKEN>.dkim.amazonses.com
```

(Repeat for all three tokens.)

### Step 5.2 — Request SES production access

By default SES is in sandbox mode (only verified recipients, 200 msg/day):

1. AWS Console → SES → Account dashboard → Request production access
2. Select "Transactional email"
3. Use case: _"Sending email verification codes and password reset links for a
   registered-user architecture diagramming tool. Daily volume under 100 emails."_
4. Approval typically takes 24–48 hours.

### Step 5.3 — Verify the sender domain

After DNS propagates (up to 72 hours):

```bash
aws sesv2 get-email-identity \
  --email-identity yourdomain.com \
  --region us-east-1
# DkimAttributes.Status should be "SUCCESS"
```

### Step 5.4 — Wire Cognito into the Go auth service

After `terraform apply`, the Cognito pool exists. Load its SSM parameters into the
Go auth process:

```bash
# Option A — set env vars manually from terraform output runtime_parameters:
COGNITO_POOL_ID=us-east-1_XXXXXXXXX
COGNITO_CLIENT_ID=XXXXXXXXXXXXXXXXXXXXXXXXXX
COGNITO_DOMAIN=https://meshwork-prod.auth.us-east-1.amazoncognito.com
pm2 restart meshwork-auth --update-env

# Option B — load from SSM automatically:
node dist/recovery/with-aws-env.cjs /meshwork-prod/runtime pm2 restart meshwork-auth --update-env
```

### Step 5.5 — Test the full Cognito signup flow

1. Visit `https://app.yourdomain.com/api/v1/auth/cognito` — the Cognito hosted login should appear
2. Register a new user; a verification email should arrive via SQS → Lambda → SES
3. Enter the code — user is verified and redirected
4. Confirm existing local login still works (existing accounts are unaffected)
5. Test password reset and resend code

### Step 5.6 — Link an existing local account to Cognito

1. Sign in with existing local credentials
2. Visit `https://app.yourdomain.com/api/v1/auth/cognito?link=true&returnTo=/home`
3. Sign in to Cognito with the same verified email
4. Local user ID, workspace grants, and admin status are preserved

### Step 5.7 — Verify email queue health

```bash
# CloudWatch → Alarms: meshwork-prod-dlq and meshwork-prod-backlog should be OK.

# Check Lambda worker logs:
aws logs tail /meshwork-prod/app \
  --since 1h \
  --filter-pattern "worker" \
  --region us-east-1
```

---

## Post-Deployment Acceptance Checklist

```
[ ] Terraform outputs saved (keep infra/aws/outputs.json private, not in Git)
[ ] SNS email subscription confirmed in inbox
[ ] SSM Session Manager connects to EC2 without SSH
[ ] GitHub Actions production environment protected and variables set
[ ] Deploy wrapper installed at /usr/local/sbin/meshwork-deploy on EC2
[ ] DynamoDB PITR enabled on meshwork-canvas table
[ ] Manual backup completed; manifest visible in S3
[ ] Nightly backup timer installed (systemctl status meshwork-backup.timer)
[ ] CloudWatch agent running; mem/disk metrics appearing in console
[ ] All 8 alarms showing in CloudWatch
[ ] Public health probe Lambda firing every 5 min (EventBridge Schedules)
[ ] Architecture plan created from workspace UI; object visible in S3
[ ] (Phase 5) Cognito signup flow complete; verification email received
[ ] (Phase 5) Password reset tested end-to-end
[ ] (Phase 5) Existing local login still works alongside Cognito
[ ] (Phase 5) Account linking tested
[ ] (Phase 5) SES mailbox simulator used to test bounce/complaint handling
[ ] Restore drill run via scripts/restore-drill.ts
[ ] Budget alert email confirmed deliverable (send a test SNS notification)
```

---

## Cost Summary

Estimates assume us-east-1, applicable free-tier allowances are available, and
monthly traffic is low (a portfolio or small-team app).

| Item                                               | Estimate                      |
| -------------------------------------------------- | ----------------------------- |
| IAM, SSM, Budgets, OIDC, EventBridge Scheduler     | $0                            |
| S3 — 5 GB average backup archive storage           | ~$0.12/month                  |
| S3 — architecture plans (small objects)            | ~$0.01/month                  |
| CloudWatch — logs within 5 GB free tier            | $0                            |
| CloudWatch — custom metrics (2 of 10 free)         | $0                            |
| CloudWatch — 8 alarms (all within 10 free)         | $0                            |
| Lambda — health/monitor (~9,000 invocations/month) | $0                            |
| SQS — email queue requests                         | $0 (well within 1M free)      |
| SNS — operator alert emails                        | $0 (within 1,000 free)        |
| DynamoDB PITR on canvas table                      | ~$0.20/GB-month of table data |
| **KMS key — Cognito custom sender (Phase 5 only)** | **~$1.00/month fixed**        |
| SES — verification/reset emails (< 1,000/month)    | ~$0.10–$0.16/month            |
| **Estimated total additions — Phases 1–4**         | **~$0.15–$0.35/month**        |
| **Estimated total additions — Phases 1–5**         | **~$1.25–$1.60/month**        |

> [!WARNING]
> These are estimates, not guarantees. Free allowances are shared across your entire
> AWS account. If you have other workloads, your free-tier headroom may already be
> consumed. The budget alerts in Phase 1 will warn you before you overspend.

---

## What is Explicitly NOT Deployed

| Service                                  | Reason                                                       |
| ---------------------------------------- | ------------------------------------------------------------ |
| RDS / Aurora                             | Always-on managed database — keep Postgres on EC2            |
| ElastiCache                              | Always-on managed cache — keep Redis on EC2                  |
| ALB / NAT Gateway                        | Per-hour charge; not needed for single instance              |
| S3 + CloudFront for frontend             | NGINX on EC2 is sufficient; CloudFront adds transfer cost    |
| API Gateway WebSockets                   | Changes session and presence behavior — not a drop-in swap   |
| ECS / Fargate / EKS                      | Container orchestration overhead not warranted at this scale |
| OpenSearch / managed Grafana             | CloudWatch covers the observability need                     |
| Async canvas exports (SQS → Lambda → S3) | Good future addition; not in this scope                      |
| Step Functions backup workflow           | Optional future addition                                     |

---

## Rollback Notes

- **Phases 1–4:** Fully reversible. `terraform destroy` removes all created resources.
  The existing EC2, Postgres, Redis, DynamoDB canvas table, and NGINX are never modified.
- **Phase 5 (Cognito):** Do not destroy the Cognito user pool while users are actively
  using it — accounts cannot be trivially reconstructed. Retire Cognito deliberately
  through an explicit migration plan, not `terraform destroy`.
- **Backup bucket:** Has `lifecycle { prevent_destroy = true }` — Terraform will refuse
  to destroy it accidentally. Use the AWS Console if deletion is intentional.

---

## Known Gaps (Address Before Relying on Backups for Recovery)

Tracked in [`plans/BACKUP-AND-RESTORE-PLAN.md`](../../plans/BACKUP-AND-RESTORE-PLAN.md):

1. **Canvas S3 objects not in backup** — The backup runner archives DynamoDB canvas
   items but not the S3 objects they reference. A restore from the current archive
   would be missing large canvas document bodies.

2. **Architecture plan S3 objects not in backup** — Same gap for AI plan objects.

3. **No cross-service consistency fence** — Postgres and DynamoDB are dumped
   sequentially without a maintenance window. A write during the backup window can
   produce a snapshot with mismatched versions across services.

4. **Restore drill does not cover S3 objects** — `scripts/restore-drill.ts` restores
   Postgres and DynamoDB only. Treat current backups as Postgres+DynamoDB partial
   recovery until this is addressed.
