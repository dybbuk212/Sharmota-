# 🛡️ Sharmota — Gmail & AOL Hard / Soft Bounce Checker

Upload a list → check hard/soft bounces → **filter by criteria** → **export a clean CSV**.

- **CSV manager** — drag & drop any `.csv`/`.txt` (works with 100k+ row lists, e.g. a US AOL dump).
  Auto-detects the email column, **keeps all your original columns**, MX is cached per domain,
  duplicate rows are flagged.
- **Check** — syntax + live MX + provider (Gmail/AOL/Yahoo/Outlook) + typo (`gmial.com`→`gmail.com`),
  disposable & role-based flags, 0–100 score. Chunked progress for huge files.
- **Filter by criteria** — status (deliverable / risky-soft / hard / invalid / unchecked), provider,
  domain contains, minimum score, search any column, duplicates-only. Clickable stat cards & top domains.
- **Export** — filtered rows (original columns, optionally + Sharmota result columns), emails-only,
  or one-click presets: *Valid only*, *Risky only*, *Hard bounces only*.
- **Single check + bounce-code decoder** for Gmail/AOL replies (`550-5.1.1`, `421-4.7.0`, `552-5.2.2`, AOL `421`/`554`…).

## ▶️ Run locally

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # dist/
```

## 🚀 Deploy — GitHub → Cloudflare Pages

**Exact Cloudflare parameters (build command, output folder, env vars, Worker/D1/VPS settings): see [`CF_PARAMS.md`](CF_PARAMS.md).**

Short version:

```bash
git add . && git commit -m "Sharmota"
git remote add origin https://github.com/YOUR_USERNAME/sharmota.git
git push -u origin main
```

Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → your repo:

- Build command: `npm run build`
- Build output directory: `dist`

Deployed at `sharmota.pages.dev`; every push auto-deploys. **Mode A needs no other parameters.**

## ☁️ Mode B — true SMTP probing (Worker + D1 + VPS)

Cloudflare cannot open port 25, so real Gmail/AOL `RCPT TO` probes run on a small VPS
that talks to a D1-backed Worker. Included in `cloudflare/`:

| File | Purpose |
|---|---|
| `schema.sql` | D1 tables: `email_cache` (14-day cache), `verification_jobs`, `verification_items` |
| `worker.js` | API: `/api/verify` (Stage-1: dedupe/syntax/MX/cache), polling, worker queue endpoints |
| `wrangler.toml` | Worker name, D1 binding `DB`, `CACHE_TTL_SEC=1209600` |
| `verify_worker.py` | VPS SMTP prober (per-domain throttling; AOL MX `mx-aol.mail.gm0.yahoodns.net`, Gmail `gmail-smtp-in.l.google.com`) |

Step-by-step commands + every parameter: [`CF_PARAMS.md`](CF_PARAMS.md).

## ⚠️ Reality check

Gmail/AOL greylist and throttle unauthenticated probes (`421`/`450` = soft, never guess hard),
and often accept-then-bounce later. Sharmota therefore: (1) pre-filters instantly in the browser,
(2) records 4xx as **soft_bounce**, (3) caches results 14 days in D1 so repeat checks cost 0 probes.
There is no setting that bypasses Gmail/AOL rate limits — pacing is the feature.

Only check addresses you have a legitimate reason to email.
