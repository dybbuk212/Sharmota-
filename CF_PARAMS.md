# ☁️ Sharmota — Cloudflare Parameters

Repository: **`dybbuk212/Sharmota-`**  
Recommended deployment: **Cloudflare Worker with static assets** using the root `wrangler.json`.

Two operating modes:

- **Mode A** works immediately with zero parameters.
- **Mode B** adds the included Worker API + D1 and an optional VPS SMTP prober.

---

## Mode A — static app (default)

### `wrangler.json`

| Parameter | Value | Meaning |
|---|---|---|
| `name` | `sharmota` | Worker name; must match the Cloudflare dashboard Worker name |
| `compatibility_date` | `2025-04-01` | Stable Workers runtime date |
| `assets.directory` | `./dist` | Vite production output |
| `assets.not_found_handling` | `single-page-application` | Direct visits/refreshes serve `index.html` |

### Cloudflare Workers Builds (Git integration)

Cloudflare dashboard → **Workers & Pages → Create → Workers → Connect to Git**.

| Setting | Value |
|---|---|
| Git repository | `dybbuk212/Sharmota-` |
| Git branch | `main` |
| Root directory | `/` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Node version | `22` (`.nvmrc`) |
| Build variables / secrets | none |
| Worker name | `sharmota` (from `wrangler.json`) |

Do **not** add a second build/deploy step in GitHub Actions. Cloudflare Workers Builds handles deployment after the build. The included GitHub Actions workflow only verifies `npm ci`, `npm run build`, and `wrangler deploy --dry-run`.

### Local validation

```bash
npm ci
npm run build
npx wrangler deploy --dry-run --outdir /tmp/sharmota-dry-run
npx wrangler login
npx wrangler deploy
```

### Optional legacy Pages deployment

If you prefer Cloudflare Pages instead of Workers:

| Setting | Value |
|---|---|
| Project name | `sharmota` |
| Production branch | `main` |
| Root directory | `/` |
| Framework preset | Vite |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node version | `22` |
| Environment variables | none |

The root `wrangler.json` is for Workers; Pages Git integration can use the dashboard settings above.

---

## Mode B — Worker API + D1

All commands below run inside `cloudflare/`.

### 1. Create D1

```bash
cd cloudflare
npx wrangler login
npx wrangler d1 create sharmota-db
```

Copy the returned `database_id` into `cloudflare/wrangler.toml`.

### 2. Create tables

```bash
npx wrangler d1 execute sharmota-db --remote --file=./schema.sql
```

### 3. Set the worker secret

```bash
npx wrangler secret put WORKER_SECRET --config wrangler.toml
```

Use a long random value. Never commit it.

### 4. Deploy the API

```bash
npx wrangler deploy --config wrangler.toml
```

The command prints a URL such as:

```text
https://sharmota-api.YOURACCOUNT.workers.dev
```

### `cloudflare/wrangler.toml`

| Parameter | Value | Meaning |
|---|---|---|
| `name` | `sharmota-api` | API Worker name |
| `main` | `worker.js` | Entry point |
| `compatibility_date` | `2025-04-01` | Stable Workers runtime date |
| `d1_databases[].binding` | `DB` | Binding used as `env.DB` |
| `d1_databases[].database_name` | `sharmota-db` | D1 database name |
| `d1_databases[].database_id` | output of `d1 create` | Paste after step 1 |
| `vars.CACHE_TTL_SEC` | `1209600` | 14 days; cached results cost 0 probes |
| secret `WORKER_SECRET` | long random string | Auth for worker-only endpoints |
| optional `VERIFIER_API_URL` | `https://api.example-verifier.com/v1/verify` | Stage-2b HTTP verifier |
| optional secret `VERIFIER_API_KEY` | your API key | Used with the URL above |

### API routes

| Route | Caller | Auth |
|---|---|---|
| `POST /api/verify` | React app | public; Stage-1 pre-filter |
| `GET /api/verify/:jobId` | React app polling | public |
| `GET /api/worker/pending?limit=10` | VPS Python worker | `Bearer WORKER_SECRET` |
| `POST /api/worker/result` | VPS Python worker | `Bearer WORKER_SECRET` |
| `POST /api/verify/run` | you / cron, Stage-2b only | `Bearer WORKER_SECRET` |
| `GET /api/health` | anyone | none |

Backend statuses: `valid`, `soft_bounce`, `hard_bounce`, `unknown`, `pending`.

SMTP mapping: `250` → valid, `4xx` → soft bounce, `5xx` → hard bounce.

### Connect the frontend

Set this build variable on the static Worker/Pages project, then redeploy:

```dotenv
VITE_API_BASE=https://sharmota-api.YOURACCOUNT.workers.dev
```

Or use the UI:

1. Open **Bounce Checker**.
2. Enable **Mode B — use Cloudflare Worker + D1 API**.
3. Paste the Worker URL.
4. Click **Test API**.
5. Load a list and click **Run check**.

The URL is saved in browser local storage only. No Worker secret is needed by the frontend.

---

## Mode B — VPS SMTP worker

Cloudflare cannot open port 25, so real `RCPT TO` probes run on a VPS with outbound port 25.

```bash
pip install requests dnspython
export CF_WORKER_URL="https://sharmota-api.YOURACCOUNT.workers.dev"
export WORKER_SECRET="same value as wrangler secret put WORKER_SECRET"
export FROM_ADDR="verify@yourdomain.com"
export EHLO_DOMAIN="yourdomain.com"
python3 cloudflare/verify_worker.py
```

| Variable | Value |
|---|---|
| `CF_WORKER_URL` | deployed API Worker URL, no trailing slash required |
| `WORKER_SECRET` | exact Worker secret |
| `FROM_ADDR` | a `MAIL FROM` address on a domain you control |
| `EHLO_DOMAIN` | defaults to the `FROM_ADDR` domain |

Built-in pacing: roughly 2–3 seconds between Gmail/AOL probes and 0.5–1 seconds elsewhere. Do not remove it.

Known MX hosts:

- Gmail: `gmail-smtp-in.l.google.com`
- AOL/Yahoo: `mx-aol.mail.gm0.yahoodns.net`

---

## Costs and limits

- Static Worker assets, Worker API, and D1 have free tiers suitable for Stage 1.
- A VPS is the only required paid piece for real SMTP probing.
- Stage-2b can use a paid bulk-verification API instead of a VPS.
- Gmail/AOL/Yahoo may return `421`/`450` under load. Sharmota records these as **soft**, never as a guessed hard bounce.
