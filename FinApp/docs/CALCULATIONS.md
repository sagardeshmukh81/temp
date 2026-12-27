# Calculation rules and assumptions

Every figure FinApp shows comes from a pure function in one of two places:

| Area | Python (server, reports) | TypeScript (browser, interactive) |
|---|---|---|
| Money helpers | `backend/app/calculations/money.py` | `frontend/src/calc/decimal.ts` |
| Dashboard KPIs, allocation | `calculations/portfolio.py` | – |
| Fixed deposits | `calculations/fixed_deposits.py` | – |
| Expenses | `calculations/expenses.py` | – |
| Historical net worth | `calculations/networth.py` | – |
| Goals | `calculations/goals.py` | – |
| Withdrawal simulator | `calculations/withdrawal.py` | `calc/withdrawal.ts` |
| Accumulation planner | – | `calc/accumulation.ts` |

The two withdrawal engines are checked against the same 13 cases in
`shared/test-vectors/withdrawal.json` (by `pytest` and by `vitest`). They must agree
to the paisa. Only regenerate that file (`python backend/tools/generate_test_vectors.py`)
after you deliberately change a rule.

## Money

* Money is held as `Decimal` and stored in SQLite as text, never as a binary float.
  The API sends amounts as strings such as `"2700000.0000"`.
* The browser uses `decimal.js` with 40 significant digits. Values are rounded to
  paise (half-up) only for display and export.
* **A missing value is never treated as zero.** Totals report how many items had no
  value (`missing`). Savings rate, emergency-fund months and similar ratios show
  "—" when an input is unknown.
* Indian formatting: `₹1,00,000` in full, or `₹2.70 Cr` / `₹45.0 L` in compact
  mode (switch in the top bar).

## Dashboard and portfolio

* Each asset is **one row** in the `asset` table. The bank-account, retirement and FD
  registers are views of that table, so an asset (for example a retirement FD) is
  counted once in Total Assets. It can still appear in several *breakdowns*, such as
  Retirement Corpus and Active FDs.
* The current position counts an asset when it is active, its *Include in net worth*
  box is ticked, and, for an FD, its status is **Active**. Matured, Closed and
  Renewed FDs are excluded.
* A position on a past date uses each asset's latest valuation on or before that
  date. It counts assets open on that date (opened ≤ date < closed).
* **Liquid assets** are current (non-retirement) assets whose liquidity type is
  Cash, Emergency fund or Liquid.
* **Investment portfolio** is every counted asset of kind *investment*, current or
  retirement.
* **Net worth** = total counted assets − outstanding liabilities.
* **Monthly savings** = monthly household income (an assumption in Settings) −
  current monthly recurring expenses. **Savings rate** = savings ÷ income.
* **Joint ownership**: the holder breakdown splits each asset by its ownership
  percentages. Any share not assigned to a person shows as *Unassigned*, so the
  split never adds or loses value.
* An FD's value in totals is its **principal**. Accrued interest is not added until
  maturity, when the actual maturity amount is recorded as a valuation.

## Valuation history

* Saving an asset with a new value **adds** a dated valuation row. Old rows are never
  overwritten. The asset's current value is its latest valuation (by date, then by
  entry order).
* A back-dated valuation fills in history and does not replace a newer value.
  Valuations dated in the future are rejected.
* Historical net worth is rebuilt from these rows at each month end (or today, for
  the current month). Liabilities use their balance history the same way.
* Snapshots store a frozen copy of the KPIs for a date. They are kept even if records
  are later corrected.

## Fixed deposits

* Expected interest = expected maturity amount − principal.
* The optional maturity estimate is `P × (1 + r/n)^(n·t)` with `t = days / 365`,
  compounding quarterly by default (monthly, half-yearly and annual are also
  available). Any broken final period earns simple interest. Deposits shorter than
  180 days earn simple interest `P × (1 + r·t)`. The entered maturity amount always
  wins; the estimate only pre-fills the form.
* Reminder: an Active FD maturing within *N* days (Settings → Assumptions, default
  30) is **due**. An Active FD past its maturity date is **overdue**.
* Renewing closes the old deposit with status *Renewed* and creates a new FD linked
  to it (`renewed_from_id`). Only the new one is counted.

## Expenses

* Monthly equivalent: monthly = amount, quarterly = amount ÷ 3, annual =
  amount ÷ 12. Annual total = monthly equivalent × 12.
* **One-time expenses are never included in recurring totals.** They are reported
  separately by year and month.
* Category exclusions (for example rent or EMI) remove those categories from the
  totals and report them as *excluded* on the side.
* **History**: changing the amount, frequency, category or person of a recurring
  expense creates a new version from the effective date (default: today). The
  previous version ends on that date (its `effective_to` is exclusive). A same-day edit corrects the current version in place.
  Description and notes edits never create versions. The trend charts use the
  version that was in force at each month end, so past months keep their old
  amounts.
* Deactivating an expense ends it from today. Its history is kept.

## Goals

* Allocated amount = manual amount + Σ(linked asset value × allocation %). Linked
  assets with no value are reported as missing.
* Years remaining = days to the target date ÷ 365.25.
* Projected value = allocated × (1 + r)^years, using the goal's return or the
  default goal return assumption.
* Shortfall = max(0, target − projected value).
* Required monthly SIP = `shortfall × i / ((1 + i)^n − 1)`, with
  `i = (1 + r)^(1/12) − 1` and `n` = whole months remaining, paid at month end.
* Status: *on track*, *shortfall*, *achieved* (date passed and target met),
  *overdue* (date passed and target not met), or *no target date*.

## Withdrawal and inflation simulator

Inputs: corpus `C0`, monthly expense `M`, annual return `r`, inflation `g`,
horizon `T` years.

### Annual model (default)

Withdrawals are taken at the **end** of each year. The year-1 withdrawal is
`W1 = 12 × M`. Each later year's withdrawal grows with inflation:
`W_t = W1 (1+g)^(t-1)`.

```
C_t = max(0, C0(1+r)^t − W1 · ((1+r)^t − (1+g)^t) / (r − g))     when r ≠ g
C_t = max(0, C0(1+r)^t − W1 · t · (1+r)^(t-1))                    when |r − g| < 1e-9
Interest_t = Opening_t × r          Real (today's ₹) C_t / (1+g)^t
```

The ledger calls the closed form for every year. The tests check it against a
year-by-year iteration.

### Monthly model

* Monthly rate: **effective** `(1+r)^(1/12) − 1` (default; 12 months compound to
  exactly `r`) or **nominal** `r / 12`.
* Withdrawal in month *m*: by default the expense steps up once every 12 months,
  `M (1+g)^floor((m−1)/12)`. The *smooth* option applies `M (1+g)^((m−1)/12)`
  every month.
* Timing: **end** of month (default: interest on the opening balance, then the
  withdrawal) or **start** (withdraw first, then interest on the rest).

### Both models

* The corpus never goes negative. The final withdrawal is whatever is left, and
  withdrawals stop after depletion.
* **Crossover year**: the first year whose scheduled withdrawal is at least that
  year's interest. From then on the corpus is drawn down in nominal terms.
* **Depletion year / month**: the first period that ends at zero.
* Peak corpus, total withdrawals, total interest, expense increase and the real
  (inflation-adjusted) ending value are reported for every run.

### Tax modes (illustrative, not a tax calculation)

| Mode | Modelled return |
|---|---|
| None | the gross return |
| Flat drag | gross − *x* percentage points |
| Gross → post-tax | gross × (1 − tax rate) |
| Asset class | Σ weightᵢ × grossᵢ × (1 − taxᵢ) ÷ Σ weights, over Equity / Debt / Hybrid / FD / Arbitrage |

Tax is applied as a lower annual return. Real Indian taxation (slabs, LTCG
exemptions, holding periods, indexation, TDS, surcharge) is **not** modelled. The
defaults in Settings → Assumptions are placeholders to adjust.

### Scenarios

Saved scenarios store their own inputs. Running, comparing or editing a scenario
never changes the default assumptions, and projections never write to asset,
FD or expense records. The three presets (Conservative 8%, Equity tilt 11%,
High inflation 7.5%) are ordinary scenarios that can be duplicated.

## Accumulation planner

* Interest compounds monthly at the effective monthly rate, so a full year grows
  by exactly `(1 + r)`.
* One-time and annual contributions go in at the **start** of their year. Monthly
  SIPs go in at the **end** of each month.
* Each stream steps up by its *annual increase %* every year after its start year.
  *Instalments* caps the number of payments. *Stop at retirement* ends the stream
  after the retirement year.
* Returns can be fixed, custom per year, or random. Random returns are drawn
  each year from Normal(mean, volatility), floored at −95%. A seeded generator
  (mulberry32) makes runs repeatable. The P10 / P50 / P90 bands come from up to
  5,000 runs and use ordinary floating point, because they are statistical
  estimates. The deterministic ledger uses decimals.
* *Today's rupees* columns divide by `(1 + inflation)^year`.
* The starting corpus defaults to the live retirement portfolio total. You can
  override it per plan without changing any record.

## Known simplifications

* No intra-year cash-flow timing for expenses beyond the monthly model.
* FD values are principal until maturity (no accrued-interest valuation).
* Liabilities are tracked by balance only (no EMI amortisation schedule yet).
* Inflation and returns are constant unless you choose custom or random
  accumulation returns.
