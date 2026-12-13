# CI, deployment, and releases

This page explains the workflow files in `.github/workflows`. GitHub branch
protection and environment approvals are configured outside this repository;
check GitHub for the rules actually enforced.

## How to find a run

CI (continuous integration) is the set of automated checks GitHub runs when
code changes. A workflow is an automation defined in a YAML file; it contains
jobs, and each job contains steps. Deployment puts a built version of the
application on a host. A release records and publishes a version; it is a
separate workflow here.

In the GitHub repository, open **Actions**, select **CI/CD Pipeline**, and open
the run for your change. Check its branch, commit, and result at the top. Select
a failed job, then expand its steps to find the first failure and its log. For a
deployment, select **Deploy to Production (AWS EC2)** or **Deploy to Staging
(AWS EC2)** in the workflow list and inspect the corresponding run. Access to
workflow logs and protected environments depends on your GitHub permissions.

## What runs

`CI/CD Pipeline` runs on pushes and pull requests targeting `main` or `develop`.
Its `Required Checks` job aggregates the following jobs:

| Job                                             | What it checks                                                             |
| ----------------------------------------------- | -------------------------------------------------------------------------- |
| Lint and Type Check                             | ESLint, TypeScript, and service boundaries.                                |
| Dependency Audit and Secrets Scan               | Production dependency audit and verified-secret scan.                      |
| Auth Service Checks                             | Go lint, security scans, race tests, and Docker build.                     |
| Unit & Integration Tests                        | Node tests with disposable database, Redis, and DynamoDB services.         |
| Browser Smoke Test                              | A browser journey against the Node and Go services and local dependencies. |
| Coverage Check                                  | Line coverage against the workflow's current 46% threshold.                |
| Build Application and Docker Build Verification | Application and container builds.                                          |

The browser job creates temporary keys; it does not need production credentials.
See [Testing](../development/TESTING.md) for local commands. A passing
workflow is useful evidence, not a guarantee that a deployment is healthy.

## How deployment is triggered

After `CI/CD Pipeline` completes, the deployment workflows check its result,
head branch, and source repository. A successful run with head branch `main`
can trigger production; `develop` can trigger staging. The workflows check out
the CI run's head SHA (the identifier of its source commit) and build the release
from it. Their conditions do not
explicitly filter the original event type, so do not rely on a blanket claim
that every pull-request-triggered run is excluded: review the run's branch,
source, and environment protections before relying on it.

| Environment | Workflow                | SSH secrets                                                   |
| ----------- | ----------------------- | ------------------------------------------------------------- |
| Production  | `deploy-production.yml` | `EC2_HOST`, `EC2_USER`, `EC2_SSH_KEY`                         |
| Staging     | `deploy-staging.yml`    | `EC2_STAGING_HOST`, `EC2_STAGING_USER`, `EC2_STAGING_SSH_KEY` |

The table names GitHub secrets: protected configuration values supplied to the
workflow. `VITE_API_URL` is a build-time setting used by the frontend. To check
whether the correct values and approvals exist, an authorized maintainer should
inspect the relevant GitHub environment settings; do not paste secret values
into job logs or issues. Environment secrets and approvals must be
configured in GitHub; see [Secrets](SECRETS.md). Production deployments are
serialized without canceling an in-progress run. Staging uses cancellation for
an in-progress run. Both activate staged files under the backup lock.

The production workflow checks public `/ready` after activation. A smoke test
is a small check that exercises a basic user journey; here Playwright runs it in
a browser. The production Playwright smoke step is marked `continue-on-error`, so a green deployment workflow does
**not** prove that smoke test passed. Inspect that step and perform the checks in
[Deployment](DEPLOYMENT.md#check-a-deployment).

## Release

The `Release` workflow is configured to run Semantic Release after a successful
production deployment workflow on `main`. Conventional Commit messages inform
versioning and release notes. Inspect the actual workflow run and published
release to confirm it happened; a deployment result alone does not establish
that a release was published.

## When a job fails

Open the failed job and identify its first error. Reproduce the named check
locally where practical. For browser failures, inspect the trace and response
status before changing selectors or authentication. For deployment failures,
preserve the workflow output and follow [Deployment: if activation fails](DEPLOYMENT.md#if-activation-fails).
Retry runner or network failures only after checking their cause. A retry does
not fix a repeatable test, migration, authorization, or build failure.

When editing a workflow, check its triggers, SHA selection, secret scope,
concurrency, and failure handling. Update the relevant guide and validate the
changed path in a branch or disposable staging environment.
