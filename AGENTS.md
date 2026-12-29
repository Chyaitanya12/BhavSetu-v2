# BhavSetu contributor guide

## Project Overview & Tech Stack

BhavSetu is a local-first, open-source web app for Nanded sabji bazar rates. Buyers compare wholesale and retail prices and prepare direct WhatsApp orders for farmers and vendors in English (`en`), Hindi (`hi`) and Marathi (`mr`).

Follow [the v1 specification](docs/spec.md) for all 23 markets across Tier 1 Main Mandis (2), Tier 2 City Local Markets (6) and Tier 3 Nearby Talukas/APMCs (15).

- F1 — Homepage, KPIs & Rate Comparison
- F2 — Basket Calculator & 7/30-day Trends
- F3 — Farmer/Vendor Directory & WhatsApp Slip
- F4 — Four-mode Manage/Update Center (`/manage` modes are Admin, Vendor, Community and Import)

Use React, TypeScript, Vite, Tailwind CSS, Zod, Recharts and Vitest. Deploy statically on Vercel with zero paid API keys or backend secrets. Use bundled JSON seeds and versioned `localStorage` with a confirmed demo reset.

## Exact Commands (planned for PR-02)

These scripts become available with the PR-02 app scaffold.

| Command | Action |
| --- | --- |
| `npm run dev` | Start the local Vite dev server |
| `npm run typecheck` | Run `tsc --noEmit` |
| `npm run lint` | Run `eslint .` |
| `npm run test` | Run `vitest run` |
| `npm run build` | Run `tsc -b && vite build` |
| `npm run check` | Run `typecheck`, `lint`, `test` and `build` in sequence |

Run `npm run check` before finalizing any non-docs pull request.

## Architecture & Conventions

- Keep pricing math, outlier detection, CSV import/export, WhatsApp slip building and storage envelope logic pure in `src/lib/`. Isolate browser and network access. Test new logic with Vitest.
- Validate all external inputs, seeds, forms, CSV rows, imports and `localStorage` data through Zod schemas in `src/lib/schemas.ts`. Handle corrupt reads and failed writes with a visible warning and a safe fallback.
- Put all user-facing strings in `src/i18n/en.json`, `src/i18n/hi.json` and `src/i18n/mr.json`. Keep hardcoded UI labels out of JSX. Test for 100% recursive key and `{{placeholder}}` parity.
- Compare only matching markets, commodities, grades, dates and normalized units. Use `markupPct = ((retailModal - wholesaleModal) / wholesaleModal) * 100`. Return `null` for missing or incomparable rates or zero wholesale. Render `N/A`, never `NaN` or `Infinity`.
- Flag community reports when the reported rate differs from a positive baseline by 60% or more in either direction (±60%). Use the preceding seven days of comparable accepted rates. Require three observations for the market median, then try a qualifying tier median, matching seed modal price and finally `pending_review` without a deviation.
- Prefer small, single-purpose PRs mapped to the relevant lifecycle stages (Understand, Plan, Build, Test, Review, Document, Ship, Automate).

## Safety, Privacy & Data Integrity

- NEVER commit API keys, tokens, `.env` files, admin passwords or other credentials. Do not add paid backend APIs or hidden tracking.
- NEVER commit real personal phone numbers, Aadhaar numbers, bank details or private vendor addresses. Demo contacts must use placeholder digits with `isDemoContact: true`. Never route messages to placeholders. Encode the complete slip once with `encodeURIComponent` and open recipient-free `https://wa.me/?text=…` only on user action.
- NEVER label reference or synthetic demo prices as verified live rates. Keep unconfirmed Tier 2 weekly bazar days at `weeklyBazarStatus: "unverified"`. Show `observedDate` and `source` badges on rate cards. Warn when either rate is over two IST calendar days old or the dates differ by more than two days.
- On CSV export, prefix dangerous text cells with an apostrophe. Check for leading tabs, CR or LF and for `=`, `+`, `-` or `@` after optional whitespace or control characters. Escape CSV delimiters, quotes and newlines separately.
- Require HTTPS for published Google Sheet CSV URLs and final redirects. Reject failed responses, `text/html`, HTML bodies and unexpected headers. Preview all CSV imports and require explicit confirmation before applying changes.

## Code Review Rules

- **P0 (Blocker):** Committed secrets, PII or real phone numbers, XSS or unescaped HTML injection, broken build or typecheck, or unhandled `localStorage` writes that can crash the app.
- **P1 (High):** Missing Zod validation on CSV, import or storage inputs, `NaN` or division by zero in markup or basket math, CSV formula injection, broken Devanagari `wa.me` encoding, or i18n key or placeholder mismatches across `en`, `hi` and `mr`.
- **P2 (Medium):** Unlabeled stale or unverified data, missing date or source badges, missing unit tests for new `src/lib/` logic, inaccessible controls (missing labels, inadequate contrast or missing keyboard focus), or overly monolithic components.
- **Scope Rule:** Focus review comments on changed files and their direct side effects.
