# Meshwork Studio

Meshwork Studio is a visual tool for designing system architecture diagrams.
Projects contain a canvas where people can arrange components and connections,
save their work, and share access with other accounts.

![An order travels from the storefront through the gateway and Orders API to Postgres and a fulfillment queue in the Meshwork editor](docs/getting-started/order-processing.png)

[Trace an order through the system](docs/getting-started/USING-MESHWORK.md#trace-an-order-through-a-system)
and add a Redis cache to the fulfillment worker.

## Explore the editor

- [Map a GitHub repository](docs/getting-started/USING-MESHWORK.md#map-a-github-repository) and compare the scan with an optional Gemini review.
- [Work with Jenkos](docs/getting-started/USING-MESHWORK.md#work-with-jenkos) to clarify a design, check diagram connections and research current documentation.
- [Share a diagram](docs/getting-started/USING-MESHWORK.md#share-with-someone) using an expiring guest link or invite a collaborator by email.

## Start here

- **Use Meshwork:** [Create your first project](docs/getting-started/USING-MESHWORK.md).
- **Contribute:** [Run the project locally](docs/getting-started/CONTRIBUTING.md),
  run a test, and find the contribution process.
- **Operate an installation:** [Understand the services and inspect a host](docs/getting-started/OPERATING.md).
- **Find a specific guide or reference:** [Documentation home](docs/README.md).

## Run locally

You need Git, Node.js 22.12 or later, npm, and Docker with Compose. From a
terminal on your computer:

```bash
git clone https://github.com/Andiewitz/Meshwork-Studio.git
cd Meshwork-Studio
npm ci
npm run setup
docker compose up --build
```

When the services have started, open `http://localhost:5000`. The setup command
creates a local-only `.env` with development credentials. Account verification
may require local email configuration. For expected results, troubleshooting,
example tests, and how to stop the stack, follow the
[contributor walkthrough](docs/getting-started/CONTRIBUTING.md).

### Option 2: Native Node/Go Development

For hot reload, Docker can supply the data services while Node and Go run on
your machine. This requires Go 1.26 or later and the local `.env` created above.
From the repository root:

```bash
docker compose up -d meshwork-postgres meshwork-dynamodb-local meshwork-redis
make -C server/services/auth run
# In another terminal, from the repository root:
npm run dev
```

The Go identity service is needed for sign-in. Stop the processes with Ctrl+C;
`docker compose down` stops the containers while retaining their data. Adding
`-v` deletes the local data volumes, so use it only when you intend to erase
them. See [testing](docs/development/TESTING.md) for commands and prerequisites
for each test tier.

## How the application fits together

The React client talks to a Node application and a separate Go identity service.
PostgreSQL stores service data, DynamoDB stores canvas documents, and Redis
supports rate limits and live collaboration. NGINX routes traffic in the Docker
and host configurations. For the details, start with the
[architecture references](docs/README.md#reference).

## Contributing and security

Read [Contributing](CONTRIBUTING.md) for the pull request and commit process,
and the [Code of Conduct](CODE_OF_CONDUCT.md) for community expectations. To
report a security issue, follow the [security policy](SECURITY.md).

## License and trademarks

Meshwork Studio is licensed under the [MIT License](LICENSE). Product and brand
names used in diagrams or documentation belong to their respective owners; their
use does not imply endorsement or affiliation.
