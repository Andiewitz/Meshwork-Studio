# Dependency PR triage

This work is on `codex/dependency-cleanup`, based on `origin/main` at `b0b1e83`.
The open Dependabot branches were created against older `main` revisions, so
their lockfile patches are not being replayed directly. Resolve current package
versions against this branch and keep unrelated major upgrades in separate
commits.

## Commits completed

1. `5871793 chore(deps): refresh Radix and CSS tooling` updates Radix Label,
   Radix Slot and Autoprefixer to the current versions allowed by the existing
   ranges.
2. `43ea261 chore(deps): remove redundant dotenv types` removes `@types/dotenv`;
   `dotenv` supplies its own declarations. `lint-staged` stays at 16 because
   17.5.1 requires Node 22.22.1 while this project supports Node 22.12.0.
3. `5bdd13c chore(deps): update hook form resolvers` updates the client resolver
   within major version 5.
4. `146382c ci(deps): update checkout action` updates checkout references to v7.
5. `564eb97 ci(deps): update cache and artifact actions` updates cache to v6 and
   artifact upload to v7.
6. `67c21a7 ci(deps): update CodeQL and release actions` updates CodeQL to v4
   and semantic release action to v6.

The action refs exist upstream, and all workflow/action YAML files parse. This
branch has not run those workflows on GitHub.

## Next commit groups

1. **Auth service modules**: update `chi`, `pgx`, Prometheus, `x/crypto` and
   `oauth2` together, then run Go tests, lint and security checks. No Go files
   changed yet: this host lacks a working Go CLI, and the Go container's module
   proxy redirected archives to a host denied by the enforced network policy.
2. **Server/session libraries**: assess `connect-redis` 9 separately because it
   crosses a major API version.
3. **Client framework changes**: isolate React 19 and types, Vite 8 and plugin
   React 6, Tailwind 4, panel library 4, and Framer Motion 13 into separate
   compatibility commits with focused tests.
4. **Retire stale proposals**: compare open PRs with the updated manifests, then
   close or refresh superseded PRs and remove refs for closed PRs only after
   their status is confirmed.

Do not bring the Node 25 Docker PR forward as-is: current `Dockerfile` already
uses Node 22, which satisfies the repository's declared engine.
