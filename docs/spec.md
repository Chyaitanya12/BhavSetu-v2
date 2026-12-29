# BhavSetu — Product & Technical Specification v1

## Problem Statement

Nanded households encounter fragmented vegetable prices across retail markets and APMC wholesale mandis. Rates may refer to different dates or use different units such as ₹/quintal and ₹/kg. Buyers also face friction finding nearby farmers and vendors, describing quantities and asking about availability in their preferred language.

## Scope & Non-Goals (v1)

BhavSetu is an open-source, local-first web app for the GeeksforGeeks × OpenAI Build with Codex One-Month Challenge. Use React, TypeScript, Vite, Tailwind CSS, Zod, Recharts and Vitest. Deploy as a static app on Vercel with direct access to `/manage`, no paid API keys and no backend secrets.

**In scope**

- Bundled JSON seed data, versioned `localStorage` and a confirmed demo reset.
- A three-tier selector for 23 markets, full English (`en`), Hindi (`hi`) and Marathi (`mr`) switching and automated translation parity tests.
- Summary KPIs, alias search and wholesale versus retail cards.
- Household basket calculator and 7/30-day Recharts trends.
- Demo farmer/vendor directory and localized WhatsApp (`wa.me`) order slips.
- Four `/manage` modes for manual administration and JSON/CSV export, vendor self-updates, community reports with outlier flags, and previewed imports from CSV files or published Google Sheet CSV URLs.

**Out of scope**

Payment gateways, real user authentication or passwords, live scraping, a multi-user cloud backend, real personal phone numbers and other personally identifiable information (PII).

## Planned npm scripts (PR-02)

PR-02 will provide the six scripts defined in [AGENTS.md](../AGENTS.md#exact-commands-planned-for-pr-02).

| Command | Action |
| --- | --- |
| `npm run dev` | Start the local Vite dev server |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run lint` | Run `eslint .` |
| `npm run test` | Run `vitest run` |
| `npm run build` | Run `tsc -b && vite build` |
| `npm run check` | Run `typecheck`, `lint`, `test` and `build` in sequence |

Run `npm run check` before finalizing any non-docs pull request.

## Market Hierarchy

| Tier | Group | Count | Markets |
| --- | --- | ---: | --- |
| 1 | Main Mandis | 2 | APMC Nanded, Itwara Vegetable Market |
| 2 | City Local Markets | 6 | Vazirabad, New Mondha, Taroda Budruk, Anand Nagar Chowk, Deglour Naka, CIDCO |
| 3 | Nearby Talukas/APMCs | 15 | Mudkhed, Hadgaon (Tamsa), Naigaon, Bhokar, Mukhed, Kinwat, Dharmabad, Loha, Kandhar, Biloli, Deglur, Himayatnagar, Mahur, Umri, Ardhapur |

Use 23 stable market IDs. Keep Deglour Naka distinct from Deglur. Count Hadgaon (Tamsa) once.

- Tier 1 (`main_mandi`) uses `weeklyBazarStatus: "daily"` as a seed assumption only. Label the schedule as unconfirmed.
- Tiers 2 and 3 (`city_local` and `taluka_apmc`) start with `weeklyBazarStatus: "unverified"`.
- All three tiers start with `weeklyBazarDays: []`. Neither status establishes that a market is open today. Show trading days or opening claims only after local confirmation with a recorded source and confirmation date.

## Data Model

Plan Zod-validated schemas in `src/lib/schemas.ts`. Validate seed data, stored records, form submissions and imports before use. Store business dates as `YYYY-MM-DD` in `Asia/Kolkata`. Keep edit timestamps separate.

| Schema | Planned fields and rules |
| --- | --- |
| `Market` | Stable ID, tier, localized names, aliases, weeklyBazarStatus, optional weekdays, verification source and date |
| `Commodity` | Stable ID, localized names, search aliases, supported units and optional variety or grade |
| `RateEntry` | Market and commodity IDs, variety/grade, wholesale or retail type, observation date, source, demo flag, original amount and unit, normalized price and unit, optional seed modal price |
| `VendorProfile` | Fictional ID and display name, farmer/vendor role, market ID, offerings, units, asking prices, minimum quantities, availability and update date |
| `OrderDraft` | Demo vendor ID, market ID, locale and item lines with commodity ID, quantity and unit. No buyer identity or contact fields |
| `CommunityReport` | Proposed rate, baseline value and source, signed deviation, outlier flag and review status |
| `ImportBatch` | Batch ID, source type, parsed rows, normalized preview, row errors, duplicate decisions and apply status |

### Bundled JSON contract for PR-02

Validate each file under `data/` as an object with `schemaVersion: 1` and the fields below. Counts describe the bundled snapshots. Apply these seed-specific values only when loading the bundled files.

| File | Root fields and collections |
| --- | --- |
| `markets.json` | `region`, `lastReviewed` (business date), `markets` (23 Market records) |
| `rates-seed.json` | `currency: "INR"`, `disclaimer`, `commodities` (7 Commodity records), `rates` (14 RateEntry records) |
| `vendors-seed.json` | `isSyntheticDemo: true`, `disclaimer`, `vendors` (3 VendorProfile records) |
| `trends-demo.json` | `isSyntheticDemo: true`, `verificationStatus: "synthetic_demo"`, `currency: "INR"`, `unit: "kg"`, `disclaimer`, `series` (3 TrendSeries records) |

The fields below are required. Only `variety` and `grade` accept null. Each collection uses unique string IDs where an `id` field is present. Resolve every `marketId` against `markets[].id` and every `commodityId` against `commodities[].id`. Localized names contain nonempty `en`, `hi` and `mr` strings. Each `searchAliases` value is an array of strings.

| Record | Fields and rules |
| --- | --- |
| Market | `id`, localized `name`, `searchAliases`, `tier`, `taluka`, boolean `hasWholesaleAuction`, `weeklyBazarDays`, `weeklyBazarStatus` and `notes`. Apply the tier rules above. |
| Commodity | `id`, localized `name`, `category: "vegetable"`, `unit: "kg"` and `searchAliases`. |
| RateEntry | `marketId`, `commodityId`, `variety` and `grade` (each string or null), `priceType` (`wholesale` or `retail`), `observedDate`, `originalPrice`, `originalUnit` (`kg` or `quintal`), `unit: "kg"`, `minPrice`, `modalPrice`, `maxPrice`, `source` (`apmc` or `seed_reference`), `sourceNote`, `verificationStatus: "reference"` and `isSyntheticDemo: false`. |
| VendorProfile | `id`, localized `displayName`, `role` (`farmer` or `vendor`), `marketId`, `isDemoContact: true`, placeholder-only `whatsappNumber` string, `deliveryModes` (array of `pickup` or `local_delivery`), `offerings` (Offering array) and `updatedAt` (ISO 8601 timestamp with offset). Never route messages to a placeholder. |
| Offering | `commodityId`, `unit: "kg"`, `askingPrice`, `minQty`, `availabilityStatus` (`available`, `low` or `out_of_stock`) and `availableQty`. Require zero available quantity for `out_of_stock`. |
| TrendSeries | `marketId`, `commodityId` and `points` (30 daily TrendPoint records in chronological order). |
| TrendPoint | `observedDate`, `wholesaleModal` and `retailModal`. Each point inherits the file's currency, unit and synthetic status. Badge chart history as demo data and exclude it from reference comparisons and community baselines. |

Require finite, nonnegative prices with `minPrice <= modalPrice <= maxPrice`. Each reference row repeats a single normalized quote across those three fields. The seed already stores these prices in ₹/kg. Use `originalPrice` and `originalUnit` for provenance and avoid converting the normalized fields again.

## Acceptance Criteria

### F1 — Homepage, KPIs & Rate Comparison

- The selector groups all 23 markets. Switching markets refreshes cards and KPIs without substituting another market's rates.
- Search matches localized names and aliases across all languages. Switching language preserves filters, market and basket.
- Show available commodity count, comparable pair count, mean markup and latest observation date for the filtered selection. Count each eligible pair once and show the sample size. An empty selection shows an explicit empty state.
- Each card shows wholesale and retail prices with units, individual dates, sources and demo badges. Compare matching market, commodity, variety/grade, date and normalized unit only.
- Compute `100 × (retail − wholesale) / wholesale` on comparable pairs. ₹20/kg wholesale and ₹30/kg retail yield +50%. Retain valid negative markup. Exclude unavailable comparisons from the mean.
- The initial seed has **zero comparable pairs**. Retail rates cover Itwara on 2026-12-28 and wholesale rates cover Hadgaon (Tamsa) on 2026-12-22. Show the available side with its date and source, show `N/A` for the missing side, markup and mean markup, and report a pair count of 0. Explain that matching rates are unavailable. Use separate synthetic test fixtures for valid comparisons without mixing chart history into reference rates.

### F2 — Basket Calculator & 7/30-day Trends

- Add, edit and remove quantities, including 250 g and 500 g. Reject nonpositive or nonfinite quantities. Persist the basket across reloads when storage is available.
- Multiply normalized rates by compatible quantities before rounding displayed totals to paise. At ₹20/kg and ₹30/kg, 500 g costs ₹10 and ₹15 respectively. Show the ₹5 difference as an estimate.
- Label incomplete totals, identify missing lines and calculate differences only over the same comparable items. Reprice on market change.
- Recharts plots separate wholesale and retail series for the selected market and commodity over 7 or 30 calendar days ending on the displayed reference date. Leave gaps for missing dates. Provide localized tooltips, an accessible table and an insufficient-data state.

### F3 — Farmer/Vendor Directory & WhatsApp Slip

- Filter fictional farmer and vendor profiles by market and commodity. Show offerings, availability, minimum quantities and last update.
- Preview and copy a slip in the active language with item names, quantities, units and a request to confirm rates and availability. Exclude unsupported items and explain exclusions.
- Open a recipient-free `https://wa.me/?text=…` link only after an explicit action. The buyer chooses the recipient and sends the message in WhatsApp. Keep the copy option available if the handoff fails.

### F4 — Four-mode Manage/Update Center

All modes show that changes affect only the current browser. Mode selection grants no authenticated privileges.

1. **Admin** — Enter and edit dated, sourced rates. Offer explicit ₹/quintal to ₹/kg conversion by dividing by 100 exactly once. Preview ₹2,000/quintal as ₹20/kg. Preserve original units and reject incompatible conversions. Export versioned JSON and UTF-8 CSV. Escape CSV quotes, delimiters and newlines. Neutralize formula-like text with a leading apostrophe when it begins with a tab, CR, LF or a formula marker (`=`, `+`, `-`, `@`) after optional whitespace or control characters. Validate numeric fields separately.
2. **Vendor** — Update a demo profile's offerings, availability and asking prices locally. Keep asking prices separate from accepted market rates.
3. **Community** — Compare a proposed rate with the median of at least three prior accepted daily observations for the same market, commodity, grade, price type and normalized unit. Use the preceding seven calendar days. Flag signed deviation `100 × (reported − baseline) / baseline` at or beyond ±60%. For a ₹20 baseline, ₹8 and ₹32 both trigger flags. Require a positive baseline. Keep reports out of accepted rates and future baselines until explicit review.
4. **Import** — Accept local CSV or a published Google Sheet CSV URL. Require HTTPS for the URL and final response URL, a successful response, non-HTML content and expected CSV headers. Check both content type and body for HTML. Preview conversions, errors, duplicates and proposed changes before applying. Resolve conflicts and correct or exclude invalid rows before explicit confirmation. Cancellation or failure leaves existing rates intact.

## Edge Cases

| Case | Required behavior |
| --- | --- |
| Missing or zero wholesale rate | Return `null` for markup and render `N/A`. Never divide by zero or treat a missing retail value as zero. |
| Stale date or mismatch | Show a warning badge if either rate is over two IST calendar days old or the dates differ by more than two days. Show both dates and suppress markup for any mismatch. Reject future observations. |
| Fewer than three baseline rows | Try the same tier's median using at least three comparable accepted rows in the same window, then the matching seed modal price, then `pending_review` with no deviation. Skip invalid or nonpositive baselines and display the fallback used. |
| Devanagari WhatsApp text | Apply `encodeURIComponent` once to the complete message. Verify decoding preserves Marathi, Hindi, ₹, line breaks, ampersands and percent signs. |
| Corrupt storage or quota exceeded | Validate version and content on load. Isolate invalid sections, preserve recoverable data and fall back to seed or memory with a visible warning. Offer backup and confirmed demo reset limited to BhavSetu keys. |
| CSV BOM and duplicates | Strip a leading UTF-8 BOM. Detect duplicates within a batch and against existing market, commodity, grade, price type, date and normalized unit combinations. Preview skip/replace decisions and prevent silent overwrites. |
| Romanized aliases | Normalize Unicode, case and whitespace. Match `kanda` and `pyaz` to onion and `batata` to potato in every UI language. |

## Non-Functional Requirements

- **Privacy** — Keep PII, personal phone numbers, credentials and secrets out of seed data, storage, exports and logs.
- **Localization** — Require 100% recursive key and `{{placeholder}}` parity across `en`, `hi` and `mr`. Vitest must reject missing, extra or empty translations and mismatched placeholders, including errors, charts and slip templates.
- **Accessibility** — Design mobile-first from 360px upward. Support keyboard navigation, visible focus, labeled controls, readable Devanagari wrapping, non-colour status cues and accessible chart alternatives.
- **Resilience** — Keep core browsing and calculations usable after load without external requests. Version stored data, validate migrations and retain bundled seed data for reset.
- **Testability** — Keep pricing, units, dates, outliers, alias matching, import/export and slip formatting in pure functions under `src/lib/`. Inject dates and isolate browser storage and network access. Cover boundary cases with Vitest.

## Additional Day 1 Risks

- A published sheet may fail because of CORS, permissions, timeouts or oversized responses. Limit fetch duration and size, explain the failure and offer local CSV upload.
- Seed data ages independently of deployment. Preserve observation dates and demo labels across resets. A fresh edit does not establish a fresh rate.
- Bunches and pieces have no implicit kilogram equivalent. Wholesale minimum quantities and transport costs can make the displayed price difference unattainable. Markup does not measure vendor profit.
- Concurrent tabs can overwrite local changes. Detect stale revisions before saving and prompt for reload or review. Explain that clearing browser data can erase local edits.
