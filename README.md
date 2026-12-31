# BhavSetu

**EN · हिन्दी · मराठी** — A local-first agricultural price dashboard for Nanded, Maharashtra.

BhavSetu helps households compare wholesale and retail vegetable prices, estimate a shopping basket and prepare an order enquiry for a demo farmer or vendor. Built for the GeeksforGeeks × OpenAI Build with Codex One-Month Challenge.

> **Reference data only.** The bundled prices are dated snapshots, not live mandi rates. Check the market, observation date and source before using a price. Confirm current prices and availability independently.

## Live demo & release

[Live demo](https://bhavsetu-olive.vercel.app) · [Release v1.0.0](https://github.com/Chyaitanya12/Bhavsetu/releases/tag/v1.0.0)

## Run locally

Use a recent Node.js 22 LTS release (22.22.2 or later in the 22.x line) with npm. From the repository root, install the locked dependencies and start Vite.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Start at `/` or choose **Manage** to open `/manage`. No backend, paid APIs, environment variables or secrets are required.

## Try the four features

### F1 · Compare market rates

Search for `kanda`, `pyaz` or `कांदा` to find onion, or `batata` for potato. Switch languages or narrow the results to one of **23 markets**.

| Tier | Count | Examples |
| --- | ---: | --- |
| Main mandis | 2 | APMC Nanded, Itwara Vegetable Market |
| City local markets | 6 | Vazirabad, New Mondha, CIDCO |
| Nearby talukas and APMCs | 15 | Hadgaon (Tamsa), Mudkhed, Ardhapur |

Weekly bazar days for all six `city_local` markets remain `unverified`. Selecting a market with no observations shows an empty state.

The summary shows tracked vegetables, comparable pairs, average markup, stale rates, date mismatches and the latest observation. Cards show ₹/kg, dates and sources. Warnings flag observations over two calendar days old or dates more than two days apart.

**Why does markup show N/A?** The 14 seed quotes cover seven vegetables. Retail prices are from Itwara on 28 December 2026 and wholesale prices from Hadgaon (Tamsa) on 22 December 2026. That gives **zero comparable pairs**. Markup requires matching market, commodity, date, variety, grade and unit, plus a positive wholesale price.

![English rate board with market filters and dated retail and wholesale prices](docs/screenshots/home-en.png)

*The board flags a six-day gap between the Itwara and Hadgaon prices.*

<details>
<summary>Mobile dashboard in Marathi</summary>

![Marathi mobile dashboard with मराठी selected](docs/screenshots/home-mr-mobile.png)

*The mobile summary shows seven vegetables and zero comparable pairs.*

</details>

### F2 · Estimate a household basket and explore trends

Enter quantities in kg, including fractions such as `0.5`. The basket shows retail and wholesale totals separately, identifies missing prices and calculates savings only for comparable items. Quantities persist in this browser until you clear the basket or reset the demo.

Switch between 7 and 30 days for onion, potato or tomato. The chart and daily table use a separate **synthetic demo** series (`synthetic_demo`) ending 28 December 2026. A window with too few points shows an insufficient-data message.

![Household basket totals beside a seven-day synthetic onion price chart](docs/screenshots/basket-trends.png)

*Savings show as N/A because the retail and wholesale prices come from different markets and dates.*

### F3 · Preview an order enquiry

Select an in-stock listing from the three fictional profiles. Choose quantity and fulfillment, then preview or copy the order slip in the active language.

BhavSetu appends the full encoded draft, including Devanagari text, to `https://wa.me/?text=`. WhatsApp opens without a recipient. Choose who receives the message before sending. Do not call or send messages to the sample numbers. BhavSetu does not process payments or confirm orders.

![Demo vendor directory, order preview and corresponding WhatsApp message](docs/screenshots/vendors-whatsapp.png)

*The same sample enquiry for 30 kg of onions appears in the preview and in WhatsApp.*

### F4 · Manage local data

The four tabs at `/manage` operate in the current browser. They do not provide authenticated roles or publish changes to other users.

| Tab | What to try |
| --- | --- |
| Admin | Enter dated minimum, modal and maximum rates. Convert ₹/quintal to ₹/kg, export formula-protected CSV or a JSON backup, or confirm a demo reset. |
| Vendor | Update stock, quantity, asking price and fulfillment modes. Out-of-stock listings have zero available quantity. |
| Community | Preview a reported price against a positive baseline. Deviations of **±60% or more** are flagged. Reports stay local and pending review, separate from accepted rates. |
| Import | Upload a CSV or use a published Google Sheet HTTPS CSV link. Review errors and duplicates, choose skip or overwrite, then explicitly confirm valid rows. |

For a safe import walkthrough, export **Rates CSV** from Admin and load it in Import. The existing rows appear as duplicates. Use **Clear** to discard the preview.

Imports accept up to 2 MiB, require the export columns and reject HTML responses. The preview rejects rows whose `observedDate` falls after the current date in India (`Asia/Kolkata`). Only valid rows can be applied. Enable conversion for raw quintal rows. If sharing settings or browser cross-origin rules block a sheet, upload the CSV locally.

![Manage page with Admin selected alongside Vendor, Community and Import rates](docs/screenshots/manage-tabs.png)

*Admin lets you enter prices per kg or per quintal, export rates and reset the demo.*

## Data and privacy

The app reads bundled JSON and overlays local changes. Browser storage uses separate versioned keys.

- `bhavsetu:v1:locale` remembers the language across reloads.
- `bhavsetu:v1:basket` remembers basket quantities.
- `bhavsetu:v1:state` holds local app data. Demo reset clears both the basket and app state and preserves the language. Export a backup before resetting or clearing browser data.

Use fictional data only. A published CSV request contacts its host, and opening a WhatsApp link hands the draft to an external service.

## Architecture

React and TypeScript run on Vite with Tailwind CSS. Zod validates data, Recharts draws trends, and Vitest with Testing Library covers domain logic and browser interactions.

```text
src/lib/             Pricing, baskets, trends, schemas, storage, CSV and order slips
src/components/      Rate board, directory and manage/ tabs
src/i18n/            English, Hindi and Marathi dictionaries, helpers and provider
data/                Markets, commodities and rates, demo vendors and synthetic trends
tests/               Unit, translation parity and component tests
.github/workflows/   GitHub Actions CI
.agents/skills/      Project-specific Codex checks
```

## Verification and automation

Run the full check before a pull request. It runs type checking, linting, tests and a production build in sequence.

```sh
npm run check
```

To build only, run `npm run build`. Vite writes the static output to `dist/`.

- [CI workflow](.github/workflows/ci.yml) runs `npm ci` and `npm run check` on Node 22 for pull requests targeting `main`, pushes to `main` and manual runs.
- [BhavSetu Codex skill](.agents/skills/bhavsetu-data-i18n-guard/SKILL.md) covers seed integrity, translation parity, pricing and import safety.
- [Contributor guide](AGENTS.md) documents commands and review rules. The [specification](docs/spec.md) and [evidence log](docs/evidence-log.md) record acceptance criteria, checks and open findings.

## License

[MIT](LICENSE)
