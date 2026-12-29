// ─────────────────────────────────────────────────────────────
// BounceCheck core logic
// Checks an address WITHOUT a backend:
//   1. Syntax validation
//   2. Real MX record lookup (DNS-over-HTTPS – works from the browser)
//   3. Provider detection (Gmail / AOL-Yahoo / Microsoft / custom)
//   4. Risk flags: disposable, role-based, typo'd domains
//   5. Hard / soft verdict + score
// NOTE: A true SMTP "RCPT TO" probe cannot run in a browser or on
// Cloudflare Pages/Workers – Gmail & AOL also block/greylist port 25.
// See server/check-smtp.mjs for the optional self-hosted probe.
// ─────────────────────────────────────────────────────────────

const COMMON_DOMAINS = [
  'gmail.com', 'aol.com', 'yahoo.com', 'outlook.com', 'hotmail.com',
  'icloud.com', 'proton.me', 'live.com', 'msn.com', 'googlemail.com',
];

export const DISPOSABLE = new Set([
  'mailinator.com', 'guerrillamail.com', '10minutemail.com', '10minutemail.net',
  'tempmail.com', 'temp-mail.org', 'yopmail.com', 'throwaway.email',
  'maildrop.cc', 'getnada.com', 'sharklasers.com', 'spam4.me', 'trashmail.com',
  'mintemail.com', 'emailondeck.com', 'discard.email', 'fakeinbox.com',
  'tempinbox.com', 'inboxalias.com', 'mohmal.com', 'emailtmp.com',
]);

const ROLE_PREFIXES = new Set([
  'admin', 'administrator', 'info', 'information', 'support', 'help', 'sales',
  'contact', 'hello', 'team', 'office', 'webmaster', 'postmaster', 'noreply',
  'no-reply', 'donotreply', 'mailer-daemon', 'abuse', 'security', 'billing',
  'accounts', 'service', 'services', 'enquiries', 'inquiries', 'marketing',
  'newsletter', 'orders', 'careers', 'hr', 'jobs', 'press', 'media',
]);

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  const dp = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[m][n];
}

export function suggestTypo(domain) {
  const d = domain.toLowerCase();
  if (COMMON_DOMAINS.includes(d)) return null;
  let best = null;
  for (const c of COMMON_DOMAINS) {
    const dist = levenshtein(d, c);
    const threshold = c.replace('.com', '').length <= 4 ? 1 : 2;
    if (dist <= threshold && dist > 0 && (!best || dist < best.dist)) {
      best = { domain: c, dist };
    }
  }
  return best ? best.domain : null;
}

export function basicSyntax(email) {
  const e = (email || '').trim().toLowerCase();
  if (!e) return { valid: false, reason: 'Empty address' };
  if (e.length > 254) return { valid: false, reason: 'Address longer than 254 characters (RFC limit)' };
  const parts = e.split('@');
  if (parts.length !== 2) return { valid: false, reason: 'Missing or multiple "@" symbols' };
  const [local, domain] = parts;
  if (!local || !domain) return { valid: false, reason: 'Empty local part or domain' };
  if (local.length > 64) return { valid: false, reason: 'Local part longer than 64 characters' };
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) {
    return { valid: false, reason: 'Local part has leading, trailing or consecutive dots' };
  }
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) {
    return { valid: false, reason: 'Invalid characters in local part' };
  }
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) {
    return { valid: false, reason: 'Domain has no valid TLD (e.g. .com)' };
  }
  if (domain.startsWith('-') || domain.includes('..') || domain.includes('-.')) {
    return { valid: false, reason: 'Malformed domain' };
  }
  return { valid: true, reason: 'Syntax OK' };
}

function providerFromHost(host) {
  const h = host.toLowerCase();
  if (h.includes('google') || h.includes('gmail') || h.includes('googlemail')) return 'Gmail / Google Workspace';
  if (h.includes('aol') || h.includes('yahoo')) return 'AOL / Yahoo';
  if (h.includes('outlook') || h.includes('protection.outlook') || h.includes('hotmail')) return 'Microsoft Outlook';
  if (h.includes('zoho')) return 'Zoho';
  if (h.includes('proton')) return 'Proton';
  return null;
}

export function detectProvider(domain, mxHosts = []) {
  const d = domain.toLowerCase();
  if (d === 'gmail.com' || d === 'googlemail.com') return 'Gmail';
  if (d.startsWith('aol.') || d === 'aol.com') return 'AOL';
  if (d === 'yahoo.com' || d.startsWith('yahoo.')) return 'Yahoo (AOL group)';
  if (['outlook.com', 'hotmail.com', 'live.com', 'msn.com'].includes(d)) return 'Microsoft Outlook';
  if (d === 'icloud.com' || d === 'me.com' || d === 'mac.com') return 'Apple iCloud';
  for (const host of mxHosts) {
    const p = providerFromHost(host);
    if (p) return p;
  }
  return 'Custom domain';
}

// DNS-over-HTTPS MX lookup. Tries Cloudflare DoH, falls back to Google DoH.
export async function lookupMX(domain) {
  const attempts = [
    () => fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=MX`, { headers: { Accept: 'application/dns-json' } }),
    () => fetch(`https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=MX`),
  ];
  let lastError = null;
  for (const attempt of attempts) {
    try {
      const res = await attempt();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const answers = json.Answer || [];
      const records = answers
        .filter((a) => a.type === 15)
        .map((a) => {
          const m = String(a.data).trim().split(/\s+/);
          return { priority: Number(m[0]) || 0, exchange: (m[1] || '').replace(/\.$/, '') };
        })
        .sort((x, y) => x.priority - y.priority);
      return { records, error: null };
    } catch (err) {
      lastError = err;
    }
  }
  return { records: [], error: lastError ? String(lastError.message || lastError) : 'Network error' };
}

export async function checkEmailFull(rawEmail, mxCache = new Map()) {
  const email = (rawEmail || '').trim().toLowerCase();
  const syntax = basicSyntax(email);
  const at = email.indexOf('@');
  const local = at > -1 ? email.slice(0, at) : '';
  const domain = at > -1 ? email.slice(at + 1) : '';

  const base = {
    email,
    validSyntax: syntax.valid,
    syntaxReason: syntax.reason,
    local,
    domain,
    provider: domain ? detectProvider(domain) : 'Unknown',
    mxRecords: [],
    checks: [],
    score: 0,
    verdict: 'invalid',
    verdictLabel: 'Invalid address',
    suggestion: null,
    isDisposable: DISPOSABLE.has(domain),
    isRoleBased: ROLE_PREFIXES.has(local),
  };

  if (!syntax.valid) {
    base.checks.push({ label: 'Syntax', status: 'fail', detail: syntax.reason });
    base.verdictLabel = 'Invalid — will hard bounce';
    return base;
  }

  base.checks.push({ label: 'Syntax', status: 'pass', detail: 'Address format is valid' });

  // MX lookup (cached per domain for bulk runs)
  let mx;
  if (mxCache.has(domain)) {
    mx = mxCache.get(domain);
  } else {
    mx = await lookupMX(domain);
    mxCache.set(domain, mx);
  }
  base.mxRecords = mx.records;
  base.provider = detectProvider(domain, mx.records.map((r) => r.exchange));

  if (mx.error) {
    base.checks.push({ label: 'MX records', status: 'warn', detail: `Could not verify (network/DNS lookup failed: ${mx.error}). Check connection and retry.` });
  } else if (mx.records.length === 0) {
    base.checks.push({ label: 'MX records', status: 'fail', detail: 'No MX records — this domain cannot receive mail. Guaranteed hard bounce.' });
  } else {
    const hosts = mx.records.slice(0, 3).map((r) => r.exchange).join(', ');
    base.checks.push({ label: 'MX records', status: 'pass', detail: `${mx.records.length} MX record(s): ${hosts}` });
  }

  // Disposable
  if (base.isDisposable) {
    base.checks.push({ label: 'Disposable address', status: 'fail', detail: 'Known temporary/disposable mailbox — remove it, it will bounce or expire.' });
  } else {
    base.checks.push({ label: 'Disposable address', status: 'pass', detail: 'Not a known disposable domain' });
  }

  // Typo suggestion
  const typo = suggestTypo(domain);
  if (typo) {
    base.suggestion = `${local}@${typo}`;
    base.checks.push({ label: 'Possible typo', status: 'warn', detail: `Did you mean ${typo}? "${domain}" looks like a typo of a well-known provider.` });
  } else {
    base.checks.push({ label: 'Domain spelling', status: 'pass', detail: 'Domain is not a near-miss of a major provider' });
  }

  // Role-based
  if (base.isRoleBased) {
    base.checks.push({ label: 'Role-based mailbox', status: 'warn', detail: `"${local}@" addresses are shared mailboxes — often monitored, rarely read, and more likely to soft-bounce or be auto-filtered.` });
  } else {
    base.checks.push({ label: 'Role-based mailbox', status: 'pass', detail: 'Looks like a personal mailbox' });
  }

  // Gmail-specific note
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    base.checks.push({ label: 'Gmail rules', status: 'pass', detail: 'Gmail ignores dots in the local part and "+tags" (john.doe = johndoe). Deduplicate before sending.' });
  }

  // ── Scoring ──
  let score = 100;
  if (mx.error) score -= 10;
  else if (mx.records.length === 0) score -= 95;
  if (base.isDisposable) score -= 95;
  if (typo) score -= 30;
  if (base.isRoleBased) score -= 15;
  score = Math.max(0, Math.min(100, score));
  base.score = score;

  const hasFail = base.checks.some((c) => c.status === 'fail');
  if (hasFail) {
    base.verdict = 'hard';
    base.verdictLabel = base.isDisposable ? 'Disposable — remove it' : 'Hard bounce risk';
  } else if (score >= 80) {
    base.verdict = 'deliverable';
    base.verdictLabel = 'Deliverable — likely valid';
  } else {
    base.verdict = 'risky';
    base.verdictLabel = 'Risky — may soft bounce';
  }
  return base;
}

export function parseList(text) {
  const found = (text || '').match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
  const seen = new Set();
  const out = [];
  for (const raw of found) {
    const e = raw.toLowerCase();
    if (!seen.has(e)) { seen.add(e); out.push(e); }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────
// Bounce message / SMTP code decoder (Gmail + AOL/Yahoo + generic)
// ─────────────────────────────────────────────────────────────
export function classifyBounce(input) {
  const text = (input || '').trim();
  const lower = text.toLowerCase();

  const smtpMatch = text.match(/\b([245]\d\d)\b/);
  const enhancedMatch = text.match(/\b([245])\.(\d+)\.(\d+)\b/);
  const smtpCode = smtpMatch ? smtpMatch[1] : null;
  const enhanced = enhancedMatch ? enhancedMatch[0] : null;

  const provider = /gmail|google\.com|googlemail/.test(lower)
    ? 'Gmail'
    : /aol|yahoo/.test(lower)
      ? 'AOL / Yahoo'
      : null;

  const result = (type, label, explanation, action) => ({
    type, label, explanation, action, smtpCode, enhanced, provider, raw: text,
  });

  if (!text) {
    return result('unknown', 'Paste a bounce message first', 'Enter the SMTP code or full bounce text (e.g. "550-5.1.1 User unknown") and we will classify it.', '—');
  }

  // Blocked / policy — not a bad address, a reputation/content problem
  if (/5\.7\.1|5\.7\.26|policy|spam|blacklist|blocklist|unauthenticated|phishing|bulk mail/.test(lower)
      && !/user unknown|no such user/.test(lower)) {
    return result('blocked', 'Blocked — not an address problem',
      `${provider || 'The receiving server'} rejected the message for policy/reputation reasons (spam filters, authentication SPF/DKIM/DMARC, or blocklist). The address itself may be fine.`,
      'Do NOT just retry. Fix authentication (SPF + DKIM + DMARC), warm the domain/IP, clean the content, and check blocklists first.');
  }

  // HARD keywords
  if (/user unknown|no such user|recipient (address )?unknown|does not exist|doesn\'t exist|invalid recipient|mailbox unavailable|bad destination domain|domain does not exist|no such domain|5\.1\.1|5\.1\.2|550.*user|unknown user|address rejected/.test(lower)) {
    return result('hard', 'Hard bounce — permanent failure',
      `${provider || 'The server'} says this mailbox/address does not exist. Enhanced code ${enhanced || smtpCode || '5.x.x'} means permanent (5.x.x) failure — retrying will never work.`,
      'Remove this address from your list immediately. Sending again hurts your sender reputation with Gmail/AOL.');
  }

  // AOL/Yahoo 554 DNS-style errors
  if (provider === 'AOL / Yahoo' && /554/.test(text) && /dns|domain|host/.test(lower)) {
    return result('hard', 'Hard bounce — bad domain (AOL 554)',
      'AOL returned 554 with a DNS/domain error: the domain in the address does not resolve or has no mail servers.',
      'Remove this address. Double-check the domain spelling for typos.');
  }

  // SOFT keywords
  if (/mailbox full|over quota|exceeded.*quota|temporar|try again later|deferred|deferral|4\.7\.0|421|452|rate limit|too many|greylist|resource unavailable|4\.2\.2|4\.5\.0|try again in/.test(lower)) {
    return result('soft', 'Soft bounce — temporary failure',
      `${provider || 'The server'} could not deliver right now but the address may be valid (mailbox full, rate limiting, greylisting, or Gmail/AOL throttling — common codes 421-4.7.0 and 452-4.2.2).`,
      'Retry after a few hours / next day. Remove only after 3–5 failed retries over 1–2 weeks, and slow down sending volume to this provider.');
  }

  // Generic enhanced-status fallback: 5.x.x = permanent, 4.x.x = transient
  if (enhancedMatch) {
    if (enhancedMatch[1] === '5') {
      return result('hard', 'Hard bounce — permanent failure (generic)',
        `Enhanced status code ${enhanced} starts with 5 = permanent failure. The receiving server will not accept this delivery on retry.`,
        'Remove the address, or verify it manually if you are sure it is correct.');
    }
    if (enhancedMatch[1] === '4') {
      return result('soft', 'Soft bounce — temporary failure (generic)',
        `Enhanced status code ${enhanced} starts with 4 = temporary/transient failure. Delivery may succeed on a later retry.`,
        'Schedule a retry in a few hours. Suppress after several consecutive soft bounces.');
    }
  }

  if (smtpCode) {
    const first = smtpCode[0];
    if (first === '5') {
      return result('hard', 'Hard bounce — permanent failure (generic)',
        `SMTP code ${smtpCode} is a 5xx permanent error. Treat the address as undeliverable.`,
        'Remove the address from your list.');
    }
    if (first === '4') {
      return result('soft', 'Soft bounce — temporary failure (generic)',
        `SMTP code ${smtpCode} is a 4xx transient error. The server asks you to try again later.`,
        'Retry later; suppress after repeated failures.');
    }
    if (first === '2') {
      return result('deliverable', 'Accepted — 2xx success',
        `SMTP code ${smtpCode} means the server accepted the message.`,
        'No action needed.');
    }
  }

  return result('unknown', 'Could not classify',
    'No recognisable SMTP code or keyword found. General rule: enhanced codes starting 4.x.x = soft (temporary), 5.x.x = hard (permanent).',
    'Copy the full bounce reply from your mail server / ESP and try again.');
}

export const SAMPLE_BOUNCES = [
  {
    label: 'Gmail · 550-5.1.1 User unknown',
    text: '550-5.1.1 The email account that you tried to reach does not exist. Please try double-checking the recipient\'s email address for typos or unnecessary spaces. Learn more at https://support.google.com/mail/?p=NoSuchUser 421 12sm... - gsmtp',
  },
  {
    label: 'Gmail · 421-4.7.0 Try again later',
    text: '421-4.7.0 Gmail: Temporary error. Please try again later. 452-4.2.2 The email account that you tried to reach is over quota. Please try again later.',
  },
  {
    label: 'Gmail · 552-5.2.2 Mailbox full',
    text: '552-5.2.2 The mail server is full. Please try again later. - gsmtp',
  },
  {
    label: 'AOL · 421 Deferred',
    text: '421 4.7.1 [TSS04] Messages temporarily deferred due to user complaints or unexpected volumes. Please try again later.',
  },
  {
    label: 'AOL · 554 Delivery error',
    text: '554 delivery error: dd This user doesn\'t have a yahoo.com account (bes@example.com) [0] - mta155.mail.aol.com',
  },
  {
    label: '550-5.7.1 Blocked',
    text: '550-5.7.1 [162.85.231.200] Our system has detected that this message is likely unsolicited mail. To reduce the amount of spam sent to Gmail users, we temporarily block this connection.',
  },
];

// ── Synchronous checker for bulk CSV runs ────────────────────
// MX records are pre-fetched once per unique domain (cache), then
// every row is scored locally — fast enough for 100k+ row lists.
export const KNOWN_MX = {
  gmail: 'gmail-smtp-in.l.google.com',
  aol: 'mx-aol.mail.gm0.yahoodns.net',
};

export function checkEmailSync(rawEmail, mx = { records: [], error: null }) {
  const email = (rawEmail || '').trim().toLowerCase();
  const syntax = basicSyntax(email);
  const at = email.indexOf('@');
  const local = at > -1 ? email.slice(0, at) : '';
  const domain = at > -1 ? email.slice(at + 1) : '';
  const mxRecords = mx.records || [];

  const out = {
    email, domain, provider: detectProvider(domain, mxRecords.map((r) => r.exchange)),
    mxRecords, checks: [], score: 0, verdict: 'invalid',
    verdictLabel: 'Invalid address', suggestion: null,
    isDisposable: DISPOSABLE.has(domain), isRoleBased: ROLE_PREFIXES.has(local),
    reason: syntax.valid ? '' : syntax.reason,
  };
  if (!syntax.valid) {
    out.checks.push({ label: 'Syntax', status: 'fail', detail: syntax.reason });
    out.verdictLabel = 'Invalid — will hard bounce';
    return out;
  }
  out.checks.push({ label: 'Syntax', status: 'pass', detail: 'Address format is valid' });

  if (mx.error) {
    out.checks.push({ label: 'MX records', status: 'warn', detail: 'MX lookup failed (network)' });
  } else if (mxRecords.length === 0) {
    out.checks.push({ label: 'MX records', status: 'fail', detail: 'No MX records — domain cannot receive mail' });
  } else {
    out.checks.push({ label: 'MX records', status: 'pass', detail: `${mxRecords.length} MX record(s)` });
  }

  if (out.isDisposable) {
    out.checks.push({ label: 'Disposable address', status: 'fail', detail: 'Known disposable domain' });
  }
  const typo = suggestTypo(domain);
  if (typo) {
    out.suggestion = `${local}@${typo}`;
    out.checks.push({ label: 'Possible typo', status: 'warn', detail: `Did you mean ${typo}?` });
  }
  if (out.isRoleBased) {
    out.checks.push({ label: 'Role-based mailbox', status: 'warn', detail: 'Shared/role mailbox (info@, support@…)' });
  }

  let score = 100;
  if (mx.error) score -= 10;
  else if (mxRecords.length === 0) score -= 95;
  if (out.isDisposable) score -= 95;
  if (typo) score -= 30;
  if (out.isRoleBased) score -= 15;
  out.score = Math.max(0, Math.min(100, score));

  const hasFail = out.checks.some((c) => c.status === 'fail');
  if (hasFail) {
    out.verdict = 'hard';
    out.verdictLabel = out.isDisposable ? 'Disposable — remove it' : 'Hard bounce risk';
  } else if (out.score >= 80) {
    out.verdict = 'deliverable';
    out.verdictLabel = 'Deliverable — likely valid';
  } else {
    out.verdict = 'risky';
    out.verdictLabel = 'Risky — may soft bounce';
  }
  out.reason = out.checks.find((c) => c.status !== 'pass')?.detail || 'OK — syntax + MX valid';
  return out;
}

export function lookupMXCached(domain, cache) {
  if (!cache.has(domain)) {
    const p = lookupMX(domain).then((mx) => { cache.set(domain, mx); return mx; });
    cache.set(domain, p);
    return p;
  }
  const v = cache.get(domain);
  return Promise.resolve(v && typeof v.then === 'function' ? v : v);
}
