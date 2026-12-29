// Sharmota Worker API — Cloudflare Worker + D1
// Stage 1 (here): dedupe, syntax, MX via DoH, 14-day D1 cache → pending queue.
// Stage 2a: your VPS Python worker (verify_worker.py) probes SMTP port 25.
// Stage 2b (optional): POST /api/verify/run with VERIFIER_API_* set uses a
//                      bulk-verification HTTP API instead (no VPS needed).
//
// Deploy: see ../CF_PARAMS.md

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS },
  });
}

async function hasMxRecord(domain) {
  try {
    const res = await fetch(
      `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=MX`,
      { headers: { Accept: 'application/dns-json' } }
    );
    const data = await res.json();
    return Array.isArray(data.Answer) && data.Answer.some((a) => a.type === 15);
  } catch {
    return false;
  }
}

function authorized(request, env) {
  if (!env.WORKER_SECRET) return false;
  return request.headers.get('Authorization') === `Bearer ${env.WORKER_SECRET}`;
}

// Optional Stage-2b: map a verifier-API response into Sharmota statuses.
async function checkViaApi(email, env) {
  const url = env.VERIFIER_API_URL;
  const key = env.VERIFIER_API_KEY;
  if (!url || !key) return null;
  const res = await fetch(`${url}?api=${encodeURIComponent(key)}&email=${encodeURIComponent(email)}`);
  const data = await res.json().catch(() => ({}));
  const result = String(data.result || data.status || '').toLowerCase();
  if (result === 'ok' || result === 'valid') return { status: 'valid', smtp_code: 250, reason: 'Mailbox verified (API)' };
  if (result === 'invalid' || result === 'hard_bounce') return { status: 'hard_bounce', smtp_code: 550, reason: data.subresult || data.reason || 'Mailbox does not exist (API)' };
  if (result === 'catch_all' || result === 'unknown' || result === 'soft_bounce' || result === 'risky')
    return { status: 'soft_bounce', smtp_code: 450, reason: data.subresult || data.reason || 'Deferred / unverified (API)' };
  return { status: 'unknown', smtp_code: 0, reason: data.subresult || data.reason || result || 'Unknown (API)' };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const now = Math.floor(Date.now() / 1000);
    const ttl = parseInt(env.CACHE_TTL_SEC || '1209600', 10) || 1209600;

    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    if (url.pathname === '/api/health') return json({ ok: true, app: 'sharmota' });

    // ── 1. POST /api/verify — React uploads emails ──────────────────
    if (request.method === 'POST' && url.pathname === '/api/verify') {
      const { emails } = await request.json().catch(() => ({}));
      if (!Array.isArray(emails) || emails.length === 0) return json({ error: 'No emails provided' }, 400);

      const unique = Array.from(new Set(emails.map((e) => String(e).trim().toLowerCase()).filter(Boolean)));
      const jobId = crypto.randomUUID();

      await env.DB.prepare('INSERT INTO verification_jobs (id, total_count, created_at) VALUES (?, ?, ?)')
        .bind(jobId, unique.length, now).run();

      // Cache lookup (chunked for D1 parameter limits)
      const cacheMap = new Map();
      const cutoff = now - ttl;
      for (let i = 0; i < unique.length; i += 80) {
        const chunk = unique.slice(i, i + 80);
        const ph = chunk.map(() => '?').join(',');
        const { results } = await env.DB.prepare(
          `SELECT email, status, smtp_code, reason FROM email_cache WHERE checked_at >= ? AND email IN (${ph})`
        ).bind(cutoff, ...chunk).all();
        for (const row of results || []) cacheMap.set(row.email, row);
      }

      // MX per unique domain (AOL/Gmail lists = 1–2 lookups)
      const domains = Array.from(new Set(unique.map((e) => e.split('@')[1]).filter(Boolean)));
      const mxMap = new Map();
      await Promise.all(domains.map(async (d) => mxMap.set(d, await hasMxRecord(d))));

      const stmts = unique.map((email) => {
        const domain = email.split('@')[1] || '';
        let status = 'pending';
        let smtp_code = null;
        let reason = 'Queued for verification';
        let source = 'queue';

        if (!EMAIL_RE.test(email)) {
          status = 'hard_bounce'; smtp_code = 0; reason = 'Invalid email syntax'; source = 'syntax';
        } else if (!mxMap.get(domain)) {
          status = 'hard_bounce'; smtp_code = 0; reason = 'No valid MX records'; source = 'mx';
        } else if (cacheMap.has(email)) {
          const c = cacheMap.get(email);
          status = c.status; smtp_code = c.smtp_code;
          reason = `${c.reason || ''} (cached)`.trim(); source = 'cache';
        }

        return env.DB.prepare(
          `INSERT OR IGNORE INTO verification_items (job_id, email, domain, status, smtp_code, reason, source, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(jobId, email, domain, status, smtp_code, reason, source, now);
      });

      for (let i = 0; i < stmts.length; i += 100) {
        await env.DB.batch(stmts.slice(i, i + 100));
      }
      return json({ jobId, total: unique.length });
    }

    // ── 2. GET /api/verify/:jobId — React polls counts & rows ───────
    const jobMatch = url.pathname.match(/^\/api\/verify\/([^/]+)$/);
    if (request.method === 'GET' && jobMatch) {
      const { results } = await env.DB.prepare(
        'SELECT email, domain, status, smtp_code, reason, source FROM verification_items WHERE job_id = ? ORDER BY id ASC'
      ).bind(jobMatch[1]).all();

      const counts = { valid: 0, soft_bounce: 0, hard_bounce: 0, unknown: 0, pending: 0 };
      for (const row of results || []) if (counts[row.status] !== undefined) counts[row.status]++;
      return json({ counts, items: results || [] });
    }

    // ── 3. POST /api/verify/run — optional Stage-2b via verifier API ─
    if (request.method === 'POST' && url.pathname === '/api/verify/run') {
      if (!authorized(request, env)) return json({ error: 'Unauthorized' }, 401);
      if (!env.VERIFIER_API_URL || !env.VERIFIER_API_KEY) {
        return json({ error: 'No verifier API configured. Set VERIFIER_API_URL (var) + VERIFIER_API_KEY (secret), or run the Python SMTP worker.' }, 400);
      }
      const { results: pending } = await env.DB.prepare(
        "SELECT id, email, domain FROM verification_items WHERE status = 'pending' ORDER BY id ASC LIMIT 100"
      ).all();
      let done = 0;
      for (const row of pending || []) {
        const r = await checkViaApi(row.email, env);
        if (!r) continue;
        await env.DB.batch([
          env.DB.prepare("UPDATE verification_items SET status = ?, smtp_code = ?, reason = ?, source = 'api', updated_at = ? WHERE id = ?")
            .bind(r.status, r.smtp_code, r.reason, now, row.id),
          env.DB.prepare(
            `INSERT INTO email_cache (email, domain, status, smtp_code, reason, checked_at) VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(email) DO UPDATE SET status = excluded.status, smtp_code = excluded.smtp_code,
               reason = excluded.reason, checked_at = excluded.checked_at`
          ).bind(row.email, row.domain, r.status, r.smtp_code, r.reason, now),
        ]);
        done++;
      }
      return json({ ok: true, processed: done });
    }

    // ── 4. GET /api/worker/pending — VPS Python worker pulls queue ──
    if (request.method === 'GET' && url.pathname === '/api/worker/pending') {
      if (!authorized(request, env)) return new Response('Unauthorized', { status: 401, headers: CORS });
      const limit = Math.min(parseInt(url.searchParams.get('limit') || '10', 10) || 10, 100);
      const { results } = await env.DB.prepare(
        "SELECT id, email, domain FROM verification_items WHERE status = 'pending' ORDER BY id ASC LIMIT ?"
      ).bind(limit).all();
      return json({ items: results || [] });
    }

    // ── 5. POST /api/worker/result — VPS Python worker writes back ──
    if (request.method === 'POST' && url.pathname === '/api/worker/result') {
      if (!authorized(request, env)) return new Response('Unauthorized', { status: 401, headers: CORS });
      const { id, email, domain, status, smtp_code, reason } = await request.json().catch(() => ({}));
      const allowed = ['valid', 'soft_bounce', 'hard_bounce', 'unknown'];
      if (!allowed.includes(status)) return json({ error: 'Bad status' }, 400);

      await env.DB.batch([
        env.DB.prepare("UPDATE verification_items SET status = ?, smtp_code = ?, reason = ?, source = 'smtp', updated_at = ? WHERE id = ?")
          .bind(status, smtp_code ?? null, reason || '', now, id),
        env.DB.prepare(
          `INSERT INTO email_cache (email, domain, status, smtp_code, reason, checked_at) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(email) DO UPDATE SET status = excluded.status, smtp_code = excluded.smtp_code,
             reason = excluded.reason, checked_at = excluded.checked_at`
        ).bind(email, domain, status, smtp_code ?? null, reason || '', now),
      ]);
      return json({ ok: true });
    }

    return json({ error: 'Not found' }, 404);
  },
};
