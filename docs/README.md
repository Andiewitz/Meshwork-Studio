# Meshwork documentation

Choose a starting point based on what you want to do. The getting-started pages
walk through a first task; task guides help with a specific job; references
explain behavior and implementation in more detail.

## Getting started

- **Use Meshwork:** [Create your first project](getting-started/USING-MESHWORK.md),
  save an edit, and share it with another account.
- **Contribute:** [Run Meshwork locally](getting-started/CONTRIBUTING.md), run a
  focused test, and find the contribution process.
- **Operate an installation:** [Understand the services and inspect a host](getting-started/OPERATING.md),
  then choose the right runbook.

## Task guides

| I want to…                                      | Guide                                                                                                 |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Run or troubleshoot tests                       | [Testing](development/TESTING.md)                                                                     |
| Deploy, check a release, or investigate failure | [Deployment](operations/DEPLOYMENT.md)                                                                |
| Inspect or restart an EC2 host                  | [EC2 operations](operations/EC2_OPERATIONS.md)                                                        |
| Understand a script before running it           | [Scripts](operations/SCRIPTS.md)                                                                      |
| Find a CI, deployment, or release run           | [CI/CD](operations/CI_CD.md)                                                                          |
| Check health and service startup                | [Service lifecycle](operations/SERVICE_LIFECYCLE.md) and [Observability](operations/OBSERVABILITY.md) |
| Back up, restore, or reconcile a reservation    | [Recovery](operations/RECOVERY.md)                                                                    |
| Respond to a leaked credential                  | [Credential response](operations/CREDENTIAL-RESPONSE.md)                                              |
| Change documentation                            | [Documentation maintenance](development/DOCUMENTATION.md)                                             |

## Reference

- **Identity and security:** [Auth architecture](AUTH_ARCHITECTURE.md),
  [Security](SECURITY.md), [Secrets](operations/SECRETS.md).
- **Canvas and services:** [Canvas schema](architecture/CANVAS_SCHEMA.md),
  [Canvas engine](architecture/ENGINE.md), [Persistence](architecture/PERSISTENCE.md),
  [Service boundaries](architecture/SERVICE_BOUNDARIES.md),
  [Internal APIs](architecture/INTERNAL_API.md), [Module APIs](architecture/MODULE_APIS.md),
  [Contract boundaries](architecture/CONTRACT_BOUNDARIES.md).
- **Product and design:** [Workspace access](features/WORKSPACES.md),
  [AI](features/JENKOS_AI.md), [Settings](features/SETTINGS.md),
  [Theming](features/THEMING.md), [Design system](../DESIGN.md),
  [Diagramming and JSON audit](development/DIAGRAMMING-AUDIT.md).
- **Infrastructure and operations:** [Infrastructure](infrastructure/INFRASTRUCTURE.md),
  [AWS deployment](operations/AWS-DEPLOYMENT.md),
  [Workspace outbox](operations/WORKSPACE_OUTBOX.md),
  [Account cleanup](operations/ACCOUNT-CLEANUP.md).

References describe the code and configurations available in the repository;
they do not by themselves prove what is deployed. Check their status and the
implementation before relying on them for an operational decision.

## Plans and reviews

[Documentation restructure plan](../plans/DOCUMENTATION-RESTRUCTURE.md) ·
[Documentation review](development/DOCUMENTATION-AUDIT.md) ·
[Test effectiveness review](development/TEST-EFFECTIVENESS-AUDIT.md)

[Archived material](archive/) and the [plans directory](../plans/) provide
historical context and proposed work. They are not a substitute for the current
task guides. Other older planning documents remain under `docs/`; check their
context and status before using them as instructions.
