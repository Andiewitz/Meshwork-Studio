# Documentation review

Reviewed against the repository code and workflows during the backend remediation work. This is a review of whether a reader can find and follow the instructions. It does not establish that any particular server is configured or deployed.

## Problems found and corrected

- [Recovery](../operations/RECOVERY.md) gave a command that no longer supplied the required stopped-writer setting. It described an older archive that omitted S3 objects and said the drill only checked counts. The guide now explains the maintenance window, version 3 contents, isolated targets, and how to reconcile abandoned reservations.
- [Deployment](../operations/DEPLOYMENT.md) described an old workflow, suggested deleting the current release as a rollback, and promised users would never be logged out. It now explains staging, activation, readiness checks, preserved artifacts, and migration considerations without a destructive copy-and-paste rollback.
- [Testing](TESTING.md) called the default Vitest command the full suite and omitted the system-test services and environment variables. It now separates the test tiers and lists the disposable dependencies.
- [README](../../README.md) and [Contributing](../../CONTRIBUTING.md) gave a Node minimum below `package.json`'s requirement. The README architecture diagram showed database ports that did not reliably describe the deployment. The entry points now state Node 22.12 and explain the components without environment-specific ports.
- [Secrets](../operations/SECRETS.md) advised `FLUSHALL` for Redis rotation, which could remove unrelated state. That instruction was removed. Session validation now reads PostgreSQL, and Redis still supports presence, pub/sub and rate limits.
- The [old recovery plan](../../plans/BACKUP-AND-RESTORE-PLAN.md) described S3 objects as absent from backups even though version 3 includes them. It is labeled historical and points to the current guide. The [AWS README](../../infra/aws/README.md) now points to the same guide instead of repeating an obsolete command.

## Still needs review

- Other operation pages may repeat outdated commands. In particular, review [Scripts](../operations/SCRIPTS.md), [EC2 operations](../operations/EC2_OPERATIONS.md), [CI/CD](../operations/CI_CD.md), and [Service lifecycle](../operations/SERVICE_LIFECYCLE.md) against the actual host and workflows before treating them as a complete runbook.
- The recovery and deployment procedures need a walkthrough by an operator with access to a disposable staging environment. No AWS recovery drill or production deployment was performed in this review.
- The last previously recorded full unit and integration run had three frontend node-rendering failures. Keep that fact visible until the suite passes; do not describe the repository as fully verified.

When changing operations, update the task guide and test the command against a disposable environment. Write down the expected result and what to inspect when it fails. Put historical designs in a clearly labeled location and link readers to the current procedure.
