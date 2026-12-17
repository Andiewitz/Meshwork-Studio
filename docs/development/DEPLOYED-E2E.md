# Opt-in deployed browser journey

The ordinary CI browser job runs against local disposable PostgreSQL, Redis,
DynamoDB Local, and the Go identity service. It verifies the two-account
project journey and must remain the default check. A deployed journey is a
separate, manually started operation because it creates and deletes remote
account and project data.

## Required inputs

- An exact HTTPS BASE_URL for a nonproduction deployment. The runner must
  compare its normalized origin with an independently configured
  DEPLOYED_E2E_ALLOWED_ORIGIN and abort unless they match. It must reject
  localhost, production hostnames, URL credentials, and redirects to another
  origin.
- Two explicitly provisioned disposable accounts. Supply their credentials
  through CI secret bindings. Do not register accounts or read mail as part of
  this check.
- A controlled AI provider configured on that deployment. Its key must be
  scoped to a low-cost test project and its response must be deterministic.
  The test prompt should identify itself as a test and invoke only the
  predictable canvas operation supported by that provider.
- A cleanup API or documented UI action that removes the test project and
  revokes both sessions. Run it in finally, preserve the original test
  failure if cleanup also fails, and report cleanup failure distinctly.

## Journey and safety checks

1. Verify the exact origin before making any request. Use a unique run suffix
   for created data and never use real user accounts or production data.
2. Sign in to both pre-provisioned accounts and verify their sessions through
   the application's own auth endpoint.
3. Create a project with the owner account, save a small canvas, and read it
   back. Share with the second account, verify the permitted access, then
   change that account to viewer and verify a write is rejected.
4. Send one fixed AI request through the configured controlled provider. Verify
   the expected response and resulting canvas change. Set a strict request
   count and timeout. Do not retry provider requests automatically.
5. Delete the project, revoke sessions, and verify cleanup. Keep credentials,
   session cookies, provider responses containing secrets, and verification
   links out of logs and artifacts.

This check does not establish real email delivery, production provider quotas,
AWS recovery permissions, or production readiness. Those require separate
explicit authorization and isolated evidence. The deployed journey should not
be enabled in pull-request CI. Run it only after configuring all inputs in a
protected manual workflow and reviewing its exact target and cleanup behavior.
