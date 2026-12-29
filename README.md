# 🛡️ Sharmota — Gmail & AOL Hard / Soft Bounce Checker

Upload a list → check hard/soft bounces → **filter by criteria** → **export a clean CSV**.

The main interface is a dark email-marketing dashboard: subscriber growth, campaign performance, bounce/open/click rates, and a live **List Health** panel fed by the checker.

## ✨ Features

- **CSV manager** — drag & drop `.csv`, `.txt`, or `.tsv`; paste a list; or load the built-in sample. Auto-detects the email column, supports manual column remapping, keeps every original column, and flags duplicates.
- **Browser checker (Mode A)** — syntax validation, live MX lookup through Google/Cloudflare DNS-over-HTTPS, Gmail/AOL/Yahoo/Outlook provider fingerprinting, typo suggestions (`gmial.com` → `gmail.com`), disposable and role-based flags, and a 0–100 score.
- **14-day MX cache** — results are cached locally per domain. Repeat checks do not repeat DNS requests.
- **Optional server checker (Mode B)** — connect the UI to the included Cloudflare Worker + D1 API, poll the verification queue, and optionally run the VPS SMTP worker for real `RCPT TO` probes.
- **Filters** — clickable status cards, provider, domain contains, minimum score, search across every column, and duplicates-only.
- **Exports** — filtered rows with result columns, original columns only, emails only, copy-to-clipboard, and one-click Valid / Risky / Hard-bounce presets.
- **Single check + decoder** — full address breakdown plus Gmail/AOL/Yahoo/generic SMTP response decoding (`550-5.1.1`, `421-4.7.0`, `552-5.2.2`, AOL `421`/`554`, and more).
- **Production-ready static hosting** — Vite single-file production build, SPA fallback, web manifest, icon, robots file, CI, and Wrangler configuration.

## 🧱 Architecture

| Mode | What runs | What it verifies | Cost |
|---|---|---|---|
| **A — default** | This React app as static assets on a Cloudflare Worker | Syntax, provider, typo, disposable/role flags, live MX, local score | Free |
| **B — optional** | Mode A + `cloudflare/worker.js` + D1 + VPS/API | Mode A plus queued SMTP `RCPT TO` probing or a third-party verifier API | Free tier + optional VPS/API |

Cloudflare Workers cannot open outbound port 25. Real SMTP probing therefore runs on your own VPS and talks to the D1-backed Worker. There is no flag that bypasses Gmail/AOL throttling.

## ▶️ Run locally

Requirements: **Node.js 22.19+** (pinned in `.nvmrc`) and npm.

```bash
npm ci
npm run dev
# http://localhost:5173
```

Production checks:

```bash
npm run check        # TypeScript + production build
npm run preview
npx wrangler deploy --dry-run --outdir /tmp/sharmota-dry-run
```

The production site is written to `dist/`.

## 🚀 Deploy to Cloudflare (recommended: Workers Builds)

The repository already contains `wrangler.json`:

- Worker name: `sharmota`
- Assets directory: `./dist`
- SPA fallback: `single-page-application`

In Cloudflare:

1. Open **Workers & Pages → Create → Workers → Connect to Git**.
2. Select **`dybbuk212/Sharmota-`**.
3. Production branch: **`main`**
4. Root directory: **`/`**
5. Build command: **`npm run build`**
6. Deploy command: **`npx wrangler deploy`**
7. Node version: **22** (from `.nvmrc`)
8. Environment variables: **none required for Mode A**
9. Save and deploy.

Every push to `main` then creates a production deployment. Pull requests can create preview deployments.

Direct deploy from a terminal:

```bash
npm ci
npm run build
npx wrangler login
npx wrangler deploy
```

Exact parameters and Mode B setup: [`CF_PARAMS.md`](CF_PARAMS.md).

## ☁️ Mode B — Worker + D1 + SMTP VPS

The backend lives in `cloudflare/`:

| File | Purpose |
|---|---|
| `cloudflare/worker.js` | `/api/verify`, queue polling, worker queue/result endpoints, optional verifier API |
| `cloudflare/schema.sql` | D1 tables: `email_cache`, `verification_jobs`, `verification_items` |
| `cloudflare/wrangler.toml` | Worker name, D1 binding, cache TTL |
| `cloudflare/verify_worker.py` | VPS SMTP prober with per-domain pacing |
| `server/check-smtp.mjs` | Optional self-hosted Node SMTP diagnostic |

Quick setup:

```bash
cd cloudflare
npx wrangler login
npx wrangler d1 create sharmota-db
# Paste the returned database_id into cloudflare/wrangler.toml
npx wrangler d1 execute sharmota-db --remote --file=./schema.sql
npx wrangler secret put WORKER_SECRET --config wrangler.toml
npx wrangler deploy --config wrangler.toml
```

Connect the frontend by setting the Pages/Workers build variable:

```dotenv
VITE_API_BASE=https://sharmota-api.YOURACCOUNT.workers.dev
```

…or open **Bounce Checker → Mode B**, paste the Worker URL, and click **Test API**. The URL is stored only in that browser.

VPS worker:

```bash
pip install requests dnspython
export CF_WORKER_URL="https://sharmota-api.YOURACCOUNT.workers.dev"
export WORKER_SECRET="same value as: wrangler secret put WORKER_SECRET"
export FROM_ADDR="verify@yourdomain.com"
export EHLO_DOMAIN="yourdomain.com"
python3 cloudflare/verify_worker.py
```

## 📁 Project structure

```text
src/
  components/       SVG charts and slide-style UI primitives
  lib/              checker, CSV, decoder, dashboard data, API client, shared health store
  views/            DashboardView, CheckerView, SingleCheckView
cloudflare/          optional Worker API, D1 schema, VPS SMTP worker
server/              optional Node SMTP diagnostic
public/              icon, manifest, robots
.github/workflows/   CI build + Wrangler dry-run
wrangler.json        Cloudflare Worker static-assets deployment
```

## ⚠️ Reality check

Gmail/AOL/Yahoo greylist and throttle unauthenticated probes (`421`/`450` = soft, never guess hard), and many providers accept first and bounce later. Sharmota therefore:

1. pre-filters instantly in the browser;
2. records every 4xx as a **soft bounce**;
3. caches domain MX results for 14 days;
4. paces optional SMTP probes instead of trying to bypass provider limits.

Only check addresses you have a legitimate reason to email. In Mode A, no list data leaves the browser.
