# Architecture

```
Browser (React 18 + Vite build, served by FastAPI)
   │  /api/* JSON (money as decimal strings)
   ▼
FastAPI routers (backend/app/routers)       thin: parse, call service, serialise
   ▼
Services (backend/app/services)             business rules, transactions, no FastAPI imports
   ▼                     ▼
Calculations            SQLAlchemy models ──► SQLite (WAL) in FINAPP_DATA_DIR
(backend/app/calculations, pure functions)
```

* **Single process, single file.** Uvicorn runs one worker, and SQLite holds
  everything. This suits a Raspberry Pi 4. In production FastAPI also serves the
  built React app (`frontend/dist`), so there is one port and no CORS.
* **Interactive planners run in the browser.** The withdrawal simulator and
  accumulation planner recalculate on every slider move without a server
  round-trip. The server keeps a Python twin of the withdrawal engine for
  reports, checked against the same test vectors.
* **No external calls.** No CDN fonts, analytics or market-data APIs. Inter is
  bundled through `@fontsource/inter`.

## Data model (backend/app/models.py)

| Table | Purpose |
|---|---|
| `household`, `person` | Household and account holders (nominees reference `person`) |
| `financial_institution` | Banks and fund houses, found or created by name (case-insensitive) |
| `asset_category` | Bank-account types and the retirement categories (PF, PPF, …) with an asset class |
| `asset` | **Single source of truth** for every holding. `asset_kind` = bank_account / investment / fixed_deposit; `purpose` = current / retirement |
| `asset_ownership` | Joint-ownership percentages |
| `asset_valuation_history` | Append-only dated values; `asset.current_value` caches the latest |
| `fixed_deposit` | 1:1 extension of an `asset` row (rate, dates, maturity, status, renewal link) |
| `expense_category`, `expense` | Expenses with versioning (`series_id`, `effective_from` / `effective_to`) |
| `liability`, `liability_balance_history` | Loans (future-ready) |
| `financial_snapshot` | Frozen KPI snapshots |
| `retirement_scenario` | Saved simulator and planner scenarios (inputs as JSON) |
| `financial_goal`, `goal_asset_link` | Goals and the assets earmarked for them |
| `assumption`, `app_preference` | Settings |
| `schema_version` | Checked when a backup is restored |

Closing an asset is a soft close (`active = false`, `closed_date`), so history
stays. Permanent deletion is a separate, confirmed action.

## Code map

```
backend/
  app/main.py            app factory, auth middleware, error mapping, SPA serving
  app/config.py          environment variables
  app/database.py        engine, pragmas, DecimalText column type
  app/models.py          tables
  app/schemas.py         request validation (pydantic)
  app/serialization.py   Decimal-preserving JSON responses
  app/seed.py            default categories/assumptions/presets + optional demo data
  app/calculations/      pure, unit-tested maths
  app/services/          business logic (assets, fixed_deposits, expenses, dashboard, …)
  app/routers/           REST endpoints (/api/...) - browse them at /docs
  tools/                 test-vector generator, command-line backup
  tests/                 pytest suite
frontend/
  src/calc/              withdrawal + accumulation engines and their vitest tests
  src/lib/               API client, formatting (₹ lakh/crore), app context
  src/components/        UI kit, tables, charts, forms, layout
  src/pages/             one file per screen (dashboard, assets, planning, analytics, settings)
shared/test-vectors/     cross-language expected results
deploy/                  Raspberry Pi installer, release packaging, dev launcher
```

## Adding a feature

1. Put the maths in `app/calculations` (or `src/calc`) as a pure function with tests.
2. Put persistence and rules in a service. Raise `NotFound`, `ValidationFailed` or
   `Conflict` from `app/errors.py`, and they map to 404 / 422 / 409.
3. Add a thin router and a page that calls it through `src/lib/api.ts`.
