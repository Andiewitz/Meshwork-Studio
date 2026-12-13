# Start here: operating Meshwork

This page helps a new operator understand the installation and choose the next
guide. It describes the repository's single-host deployment approach; an actual
installation may differ. Ask the environment owner for the AWS account and
region, host name, SSH user and key, application directory, public URL, and
incident contact. Confirm whether the environment is staging or production.
Never put credentials into a ticket or shared terminal transcript.

## Where commands run

Your **computer** holds your checkout and tools. The **host** is the remote
machine running the application. SSH connects a terminal on your computer to
the host. A command shown for the host must be run after connecting; a local
build or local Docker state does not tell you whether the remote site is healthy.

See [Connect to the host](../operations/EC2_OPERATIONS.md#connect-to-the-host)
for an SSH example and placeholders. Do not assume a host name or directory
from a repository example is the live one.

## What runs

- **NGINX** receives web requests and routes them to the application services.
- The **Node application** serves workspace and canvas operations. The **Go
  identity service** handles sign-in and sessions. PM2 manages these processes
  in the documented host setup.
- **PostgreSQL** holds service data, **DynamoDB** holds canvas documents, and
  **S3** can hold larger canvas objects and backups. **Redis** supports rate
  limits and collaboration features.

These are separate components: one process being alive does not prove all data
stores or sign-in work. For implementation details and limits of health checks,
see [service lifecycle](../operations/SERVICE_LIFECYCLE.md).

## First inspection

1. Confirm the target environment and coordinate with the person responsible
   for ongoing deployments, incidents, or backups.
2. Connect to the host and follow [Inspect the host](../operations/EC2_OPERATIONS.md#inspect-the-host).
   That section explains the process list, logs, and release check. These are
   inspection commands; investigate errors before restarting anything.
3. Follow [Check a deployment](../operations/DEPLOYMENT.md#check-a-deployment)
   to test the public site and an authorized workspace. The host check alone
   does not prove the public user journey works.

If the host is unreachable, verify the target and network access with the
infrastructure owner. If a readiness check fails, keep the output and logs,
identify the failing component, and follow the links above. Avoid including
credentials or personal data when sharing logs.

## Choose the next task

| Task                                     | Guide                                                       | Effect to expect                                                            |
| ---------------------------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| Inspect or restart a host                | [EC2 operations](../operations/EC2_OPERATIONS.md)           | Restarts can interrupt users.                                               |
| Deploy or investigate a failed release   | [Deployment](../operations/DEPLOYMENT.md)                   | Activation changes the running release; rollback requires migration review. |
| Read a CI or deployment run              | [CI/CD](../operations/CI_CD.md)                             | GitHub workflow inspection; no host changes.                                |
| Back up or rehearse a restore            | [Recovery](../operations/RECOVERY.md)                       | The offline backup stops writers; restore drills need isolated targets.     |
| Understand a script before running it    | [Scripts](../operations/SCRIPTS.md)                         | Some scripts upload code or restart services.                               |
| Rotate or respond to a leaked credential | [Credential response](../operations/CREDENTIAL-RESPONSE.md) | Coordinate with the owner of the affected credential.                       |

Do not start or restart writers during an offline backup. Coordinate any
production change and verify the actual host configuration first.
