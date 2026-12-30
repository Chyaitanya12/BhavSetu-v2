---
name: bhavsetu-data-i18n-guard
description: >-
  Use for BhavSetu pre-PR checks and changes to Nanded market, commodity,
  rate, vendor or trend JSON, src/i18n/{en,hi,mr}.json translations,
  pricing, storage, or CSV import and export logic.
---

# BhavSetu data and translation checks

Review the changed files and their direct effects against `AGENTS.md` and
`docs/spec.md`. Apply the relevant checks below and report failures with file
and line references. For a review-only request, leave files unchanged.

## Data integrity

- Check `data/markets.json` for 23 unique IDs across 2 `main_mandi`, 6
  `city_local` and 15 `taluka_apmc` markets. Keep city schedules
  `weeklyBazarStatus: "unverified"` with `weeklyBazarDays: []` until confirmed.
- Resolve market and commodity IDs against the market list and the commodities
  in `data/rates-seed.json`. Check price ordering and preserve observation dates,
  sources and reference badges. Never describe seed rates as live.
- In `data/vendors-seed.json`, require `isDemoContact: true` and only
  `919000000001`, `919000000002` or `919000000003`. Out-of-stock quantity must be zero.
- Keep `data/trends-demo.json` separate from price baselines. Preserve
  `isSyntheticDemo: true` and `verificationStatus: "synthetic_demo"` for the chart badge.

## Trilingual parity

- Compare nested keys and each string's `{{placeholder}}` names across
  `src/i18n/en.json`, `hi.json` and `mr.json`. Check for empty strings and
  hardcoded JSX labels, including accessible names and error messages.
- Verify Devanagari search and Romanized aliases. Check that कांदा, प्याज,
  kanda and pyaz still find onion.

## Safety and math

- Check `src/lib/` pricing, basket and trend calculations for missing values,
  zero denominators and non-comparable pairs. Use `null` for unavailable
  results and render localized `N/A`. Never display `NaN` or `Infinity`.
- Validate storage and import inputs with Zod. Handle blocked storage and
  quota errors. Demo reset must preserve `bhavsetu:v1:locale`.
- Flag deviations at or beyond ±60% from a positive baseline. Require three
  comparable accepted observations in the preceding seven days for a market
  or tier median. Use the matching seed modal only as fallback.
- Round-trip RFC 4180 CSV with BOM, commas, doubled quotes and embedded newlines.
  Neutralize text beginning with tabs, CR, LF or formula prefixes
  (`=`, `+`, `-`, `@`) after optional whitespace or control characters.
- Require HTTPS for published Google Sheet CSV links and final redirects.
  Reject HTTP failures, HTML content types, HTML bodies and unexpected headers.
  Verify conversion occurs once and only explicitly confirmed valid rows apply.

## Verification

Run from the repository root. For a focused check, run the relevant suites together.

```sh
npm run test -- tests/seed-schemas.test.ts tests/i18n-parity.test.ts tests/pricing.test.ts tests/csv-import.test.ts tests/storage-outliers-csv.test.ts
```

Before finalizing a PR, run the full checks and report the results.

```sh
npm run check
git diff --check
```

Inspect changed and untracked files for API keys, credentials, emails, real
phone numbers and local machine paths. Report locations without exposing values.
