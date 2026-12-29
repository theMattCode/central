# Backend Service

Rust + Axum backend service for Central.

The service is intentionally modular: shared process concerns live at the service root, while feature code lives under `src/domains/*`.

## Structure

- `src/main.rs`: process bootstrap and dependency wiring.
- `src/config`: runtime configuration from environment variables.
- `src/http`: integrated HTTP API router, health endpoint, CORS, and tracing middleware.
- `src/context.rs`: request state shared by domain routers.
- `src/error.rs`: shared application errors and HTTP mapping.
- `src/domains/finance`: account and ledger entry domain model, use case, PostgreSQL repository, and HTTP routes.
- `src/domains/weather`: weather domain model, use case, Open-Meteo adapter, PostgreSQL repository, and HTTP routes.

## API

### Backend

- `GET /healthz`

### Finance Domain

- `GET /api/v1/finance/accounts?date=2026-12-28` (balances on `date`, by default the current UTC date)
- `POST /api/v1/finance/accounts`
- `PUT /api/v1/finance/accounts/:id` (`409` when the currency of an account with entries changes)
- `PUT /api/v1/finance/accounts/order` (body `{ "accountIds": [...] }` with every active account exactly once)
- `POST /api/v1/finance/accounts/:id/archive`
- `POST /api/v1/finance/accounts/:id/restore`
- `GET /api/v1/finance/categories` (names of the active top-level categories; they are created by saving ledger entries)
- `GET /api/v1/finance/ledger-entries?from=2026-05-01&to=2026-05-31`
- `POST /api/v1/finance/ledger-entries`
- `PUT /api/v1/finance/ledger-entries/:id`
- `DELETE /api/v1/finance/ledger-entries/:id`

Finance manages financial accounts and the ledger entries booked on them. Amounts are exposed as decimal strings and
stored in PostgreSQL as positive minor units. The `entryKind` decides which fields a ledger entry has besides
`transactionDate`, `amount`, and the optional `note`; other fields are rejected:

| Field                  | `income`, `expense` | `expense_reversal`   | `transfer`          |
| ---------------------- | ------------------- | -------------------- | ------------------- |
| `description`          | required            | required             | optional            |
| `category`             | required on `POST`  | optional             | -                   |
| `financialAccountId`   | required            | required             | source account      |
| `transferAccountId`    | -                   | -                    | destination account |
| `relatedLedgerEntryId` | -                   | optional, an expense | -                   |

New entries only accept active `EUR` accounts; an existing entry may keep an account that has been archived since. The
`summary` of the list subtracts reversals from the expenses and ignores transfers.

Creating and updating an account accept `"openingBalance": { "amount": "-1234.50", "date": "2026-12-01" }`. The amount is
signed. Updating replaces the account, so a missing or `null` opening balance removes a stored one. Only the account list
returns the `balance`: `current` on the requested date and `monthEndForecast` if ledger entries are recorded after that date
in the same month. It is `null` without an opening balance and before its date. See the [finance domain](../../docs/domains/finance.md).

### Weather Domain

- `GET /api/v1/weather/current?lat=48.4057&lon=9.0542&timezone=Europe/Berlin`
- `GET /api/v1/weather/forecast?lat=48.4057&lon=9.0542&timezone=Europe/Berlin&hoursPast=48&hoursFuture=240`
- `GET /api/v1/weather/stream?lat=48.4057&lon=9.0542&timezone=Europe/Berlin`

Weather responses are cached in PostgreSQL. Current snapshots are served from cache until they are older than 15 minutes; stale or missing entries are refreshed from Open-Meteo and persisted asynchronously.

## Configuration

- `BACKEND_PORT` (default: `5010`)
- `BACKEND_DATABASE_URL` (default: `postgres://central:central@localhost:3001/central`)
- `BACKEND_CORS_ALLOW_ORIGIN` (default: `*`)
- `WEATHER_REFRESH_INTERVAL_SECONDS` (default: `900`)
- `WEATHER_REQUEST_TIMEOUT_SECONDS` (default: `10`)
- `WEATHER_OPEN_METEO_BASE_URL` (default: `https://api.open-meteo.com`)
- `SENTRY_DSN` (default: unset, which disables Sentry; see [error monitoring](../../docs/service-catalog.md#error-monitoring))
- `SENTRY_ENVIRONMENT` (default: `development` for debug builds, `production` for release builds)

These defaults apply to a native `cargo run`. In the dev stack (`pnpm dev`) the backend listens on `8080` inside the
container and is published on host port `3010`; it reaches PostgreSQL at `i12e-postgres:5432`.

## Validate

```bash
pnpm nx run service-backend:format-check
pnpm nx run service-backend:lint
pnpm nx run service-backend:typecheck
pnpm nx run service-backend:test
pnpm nx run service-backend:build
```

`test` needs a running Docker daemon: repository tests (`*/repository_tests.rs`) start a throwaway
`postgres:18.3-alpine` container through [testcontainers](https://rust.testcontainers.org/) and apply
`i12e/postgres/init` and `i12e/postgres/migrations` before each test. Set `DOCKER_HOST` if Docker does not listen on
the default socket.
