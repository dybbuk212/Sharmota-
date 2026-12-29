# ☁️ Sharmota — Cloudflare Parameters (exact values)

Two modes. **Mode A works instantly with zero parameters.** Mode B adds true SMTP probing.

| | Mode A — Static app only (default) | Mode B — + Worker, D1 & SMTP VPS |
|---|---|---|
| What you deploy | This React app on Cloudflare **Pages** | Pages **+ Worker API + D1** + Python worker on a VPS |
| Checking | Syntax + live MX + typo/disposable/provider (in the browser) | Everything in A, **plus real SMTP `RCPT TO`** probes |
| Parameters needed | None | Tables below |

---

## Mode A — Pages parameters

GitHub repo → Cloudflare **Workers & Pages → Create → Pages → Connect to Git**:

| Parameter | Value |
|---|---|
| Project name | `sharmota` |
| Root directory | `/` (this folder) |
| Framework preset | Vite |
| **Build command** | `npm run build` |
| **Build output directory** | `dist` |
| Node version | `20` (already in `.nvmrc`) |
| Environment variables | *(none required)* |

Result: `https://sharmota.pages.dev` — every `git push` auto-deploys.

---

## Mode B — Worker + D1 parameters

All commands run inside the `cloudflare/` folder:

```bash
cd cloudflare
npx wrangler login

# 1. Create the D1 (SQLite) database — copy the database_id it prints
npx wrangler d1 create sharmota-db

# 2. Paste that id into wrangler.toml  →  database_id = "..."
#    (already set: name=sharmota-api, binding=DB, database_name=sharmota-db)

# 3. Create tables
npx wrangler d1 execute sharmota-db --remote --file=./schema.sql

# 4. Secret shared with your Python worker (only Worker ↔ VPS traffic)
npx wrangler secret put WORKER_SECRET        # enter a long random value

# 5. Deploy the API
npx wrangler deploy
# → prints your URL, e.g. https://sharmota-api.YOURACCOUNT.workers.dev
```

### Worker (`wrangler.toml`) parameters

| Parameter | Value | Meaning |
|---|---|---|
| `name` | `sharmota-api` | Worker name / subdomain |
| `main` | `worker.js` | Entry point |
| `compatibility_date` | `2024-11-01` | Runtime version |
| `d1_databases[].binding` | `DB` | Binding name used in code as `env.DB` |
| `d1_databases[].database_name` | `sharmota-db` | Your D1 name |
| `d1_databases[].database_id` | *(from `d1 create`)* | Paste after step 1 |
| `vars.CACHE_TTL_SEC` | `1209600` | 14 days — cached results cost 0 probes (`0` = never cache) |
| Secret `WORKER_SECRET` | long random string | `Authorization: Bearer …` for worker endpoints only |
| *(optional)* `vars.VERIFIER_API_URL` | `https://api.example-verifier.com/v1/verify` | Stage-2b verifier API (no VPS) |
| *(optional)* Secret `VERIFIER_API_KEY` | your API key | Used with the URL above |

### API routes

| Route | Who calls it | Auth |
|---|---|---|
| `POST /api/verify` `{emails:[…]}` → `{jobId,total}` | React app | public (Stage-1 pre-filter runs here) |
| `GET /api/verify/:jobId` → `{counts,items}` | React app (polls every 3s) | public |
| `GET /api/worker/pending?limit=10` | Python VPS worker | `Bearer WORKER_SECRET` |
| `POST /api/worker/result` `{id,email,domain,status,smtp_code,reason}` | Python VPS worker | `Bearer WORKER_SECRET` |
| `POST /api/verify/run` | you / cron (Stage-2b only) | `Bearer WORKER_SECRET` |
| `GET /api/health` | anyone | — |

Statuses everywhere: `valid` · `soft_bounce` · `hard_bounce` · `unknown` · `pending`.
SMTP mapping: `250 → valid`, `4xx → soft_bounce`, `5xx → hard_bounce`.

### Connect the frontend (Mode B)

Set **one** Pages environment variable, then redeploy:

| Parameter | Value |
|---|---|
| `VITE_API_BASE` | `https://sharmota-api.YOURACCOUNT.workers.dev` |

…or just paste the Worker URL into the app's API box (CSV tab → “send to Sharmota API”) — it's stored in the browser only.

---

## Mode B (VPS SMTP worker) parameters

On any server/VPS **with outbound port 25 open** (most home ISPs and some clouds block it):

```bash
pip install requests dnspython
export CF_WORKER_URL="https://sharmota-api.YOURACCOUNT.workers.dev"
export WORKER_SECRET="same value as wrangler secret WORKER_SECRET"
export FROM_ADDR="verify@yourdomain.com"      # domain you own (SPF/DKIM help)
export EHLO_DOMAIN="yourdomain.com"
nohup python3 verify_worker.py > sharmota.log 2>&1 &
```

| Parameter | Value |
|---|---|
| `CF_WORKER_URL` | Your deployed Worker URL (no trailing slash needed) |
| `WORKER_SECRET` | Must match the Worker secret exactly |
| `FROM_ADDR` | `MAIL FROM` identity — use a domain you control |
| `EHLO_DOMAIN` | Defaults to the `FROM_ADDR` domain |

Built-in pacing: ~2–3s between Gmail/AOL probes, ~0.5–1s elsewhere. **Do not speed this up** — Gmail/AOL throttle by IP and will answer `421`/`450` (which we correctly record as *soft*, never hard) or block you.

Known MX hosts used: Gmail `gmail-smtp-in.l.google.com` · AOL/Yahoo `mx-aol.mail.gm0.yahoodns.net`
(also covers `aim.com`, `verizon.net`, `netscape.net`, `compuserve.com`).

---

## Quick terminal checks (no app needed)

```bash
dig +short MX aol.com          # → mx-aol.mail.gm0.yahoodns.net
dig +short MX gmail.com        # → gmail-smtp-in.l.google.com

{ sleep 1; echo "EHLO yourdomain.com"; sleep 1; echo "MAIL FROM:<verify@yourdomain.com>"
  sleep 1; echo "RCPT TO:<target@aol.com>"; sleep 1; echo "QUIT"; } \
  | nc -w 5 mx-aol.mail.gm0.yahoodns.net 25
# 250 accepted · 4xx soft · 5xx hard
```

## Costs

Pages + Worker + D1 free tier is plenty for Stage 1. The VPS is the only piece with a cost
(any small VPS with port 25 open works) — or skip it with Stage-2b API mode, priced per check.
