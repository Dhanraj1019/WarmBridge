# WarmBridge

WarmBridge is a humanitarian donation coordination platform connecting donors,
collection centres, shelters, volunteers, and administrators. It helps teams
coordinate donations, manage inventory, match supplies to needs, and track deliveries.

## Live Demo

[Visit WarmBridge](https://warmbridge.amplify.app)

## Key Features

- **Donation management:** create pledges and track donation status.
- **Collection centre operations:** receive pledged and walk-in donations, issue receipts, and manage inventory.
- **Shelter requirements:** record and prioritize requests for essential supplies.
- **Allocation and delivery:** plan allocations, reserve stock, and track pickup, transport, and receipt.
- **Volunteer workflows:** find eligible deliveries and update delivery progress.
- **Role-based access:** dedicated workspaces for donors, centres, shelters, volunteers, and administrators, with organization management.
- **Analytics and reporting:** review supply, demand, delivery activity, and data quality through charts and report exports.

## Tech Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, TypeScript, Vite, Tailwind CSS, Redux Toolkit |
| Backend | AWS Lambda, Node.js, TypeScript |
| API | Amazon API Gateway |
| Database | Amazon DynamoDB |
| Authentication | Amazon Cognito |
| Hosting | AWS Amplify |
| Infrastructure and testing | AWS SAM, Vitest, React Testing Library |

## AI Tools Used

- **ChatGPT:** conversational guidance for understanding build errors and reviewing troubleshooting approaches.
- **OpenAI Codex:** repository inspection, code and build-configuration updates, automated verification, and documentation edits.

## Local Setup

Use Node.js 22.18+ in the 22.x release line. From the repository root, install both
projects: the frontend imports shared TypeScript contracts from the backend.

```sh
npm --prefix Backend ci
npm --prefix Frontend ci
```

For first-time setup, copy [Frontend/.env.example](Frontend/.env.example) to
`Frontend/.env.local` and configure these public application settings:

- `VITE_API_BASE_URL`
- `VITE_COGNITO_USER_POOL_ID`
- `VITE_COGNITO_USER_POOL_CLIENT_ID`

Keep local environment files private. The current application does not require a
Mapbox token; server credentials must never be placed in frontend variables.

Start the frontend:

```sh
npm --prefix Frontend run dev
```

Run local checks and generate the production frontend in `Frontend/dist`:

```sh
npm --prefix Backend run typecheck
npm --prefix Backend run lint
npm --prefix Backend run test
npm --prefix Frontend run typecheck
npm --prefix Frontend run lint
npm --prefix Frontend run test
npm --prefix Frontend run build
```

Release environment validation is a separate command. Supply the production
variables in the process environment before running it:

```sh
npm --prefix Frontend run validate:release-env
```

## Project Links

- [GitHub repository](https://github.com/Dhanraj1019/WarmBridge)
- [Frontend documentation](Frontend/README.md)
- [Backend documentation](Backend/README.md)
- [Amplify Hosting build specification](amplify.yml)
- [Amplify JSONC configuration](amplify.jsonc)
