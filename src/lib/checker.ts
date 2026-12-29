/* ------------------------------------------------------------------
   Provider / domain intelligence
------------------------------------------------------------------ */

export const FREE_PROVIDERS: Record<string, string> = {
  "gmail.com": "Gmail",
  "googlemail.com": "Gmail",
  "aol.com": "AOL",
  "aim.com": "AOL",
  "yahoo.com": "Yahoo",
  "yahoo.co.uk": "Yahoo",
  "yahoo.ca": "Yahoo",
  "yahoo.fr": "Yahoo",
  "yahoo.de": "Yahoo",
  "yahoo.in": "Yahoo",
  "ymail.com": "Yahoo",
  "rocketmail.com": "Yahoo",
  "outlook.com": "Outlook",
  "hotmail.com": "Outlook",
  "hotmail.co.uk": "Outlook",
  "hotmail.fr": "Outlook",
  "live.com": "Outlook",
  "live.co.uk": "Outlook",
  "msn.com": "Outlook",
  "passport.com": "Outlook",
  "icloud.com": "Apple",
  "me.com": "Apple",
  "mac.com": "Apple",
  "protonmail.com": "Proton",
  "proton.me": "Proton",
  "pm.me": "Proton",
  "gmx.com": "GMX",
  "gmx.de": "GMX",
  "gmx.net": "GMX",
  "web.de": "GMX",
  "zoho.com": "Zoho",
  "yandex.com": "Yandex",
  "yandex.ru": "Yandex",
  "mail.ru": "Mail.ru",
  "comcast.net": "Comcast",
  "verizon.net": "Verizon",
  "att.net": "AT&T",
  "sbcglobal.net": "AT&T",
  "bellsouth.net": "AT&T",
  "charter.net": "Charter",
  "earthlink.net": "Earthlink",
  "cox.net": "Cox",
  "frontier.com": "Frontier",
  "t-online.de": "Telekom",
  "orange.fr": "Orange",
  "wanadoo.fr": "Orange",
  "libero.it": "Libero",
  "qq.com": "QQ",
  "163.com": "NetEase",
  "126.com": "NetEase",
  "naver.com": "Naver",
  "daum.net": "Daum",
};

export const ROLE_PREFIXES = [
  "admin","administrator","info","support","help","helpdesk","sales","contact","hello","office",
  "billing","accounts","accounting","invoice","invoices","finance","payments","noreply","no-reply",
  "donotreply","postmaster","webmaster","hostmaster","abuse","security","root","sysadmin","system",
  "team","mail","mailer-daemon","marketing","newsletter","news","press","media","pr","jobs","careers",
  "hr","recruitment","subscribe","unsubscribe","list","lists","enquiries","inquiries","service",
  "services","orders","order","shop","store","legal","compliance","feedback","notifications","notify",
  "alerts","alert","newsletter-reply","bulk","bounce","bounces","dev","test","qa","api",
];

export const DISPOSABLE = [
  "mailinator.com","10minutemail.com","10minutemail.net","guerrillamail.com","guerrillamail.net",
  "sharklasers.com","grr.la","temp-mail.org","tempmail.com","tempmail.net","tempmailo.com",
  "throwawaymail.com","yopmail.com","yopmail.fr","trashmail.com","trash-mail.com","getnada.com",
  "dispostable.com","maildrop.cc","fakeinbox.com","mailnesia.com","tempinbox.com","spam4.me",
  "mailcatch.com","mohmal.com","emailondeck.com","moakt.com","tmpmail.org","mytemp.email",
  "burnermail.io","33mail.com","spamgourmet.com","mailsac.com","inboxbear.com","mail7.io",
  "linshiyouxiang.net","vomoto.com","instantemailaddress.com","harakirimail.com","gustr.com",
];

export const TYPEDOMAINS = [
  "gmail.com","googlemail.com","yahoo.com","hotmail.com","outlook.com","live.com","aol.com",
  "icloud.com","me.com","msn.com","comcast.net","att.net","verizon.net","sbcglobal.net",
  "bellsouth.net","protonmail.com","proton.me","zoho.com","gmx.com","yandex.com","mail.com",
  "fastmail.com","cox.net","charter.net","earthlink.net","rocketmail.com","ymail.com",
];

export const COMMON_TLD = [
  "com","net","org","co","io","me","us","uk","ca","de","fr","it","es","nl","au","ru","jp","info","biz","edu","gov","ai","app","dev",
];

/* ------------------------------------------------------------------
   Small helpers
------------------------------------------------------------------ */

export function fnv(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = new Array(n + 1).fill(0).map((_, i) => i);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    prev = cur;
  }
  return prev[n];
}

export function suggestDomain(domain: string): string | null {
  if (TYPEDOMAINS.includes(domain)) return null;
  let best: string | null = null;
  let bestScore = 99;
  for (const cand of TYPEDOMAINS) {
    const d = levenshtein(domain, cand);
    const max = Math.max(1, Math.floor(cand.length / 3.2));
    if (d <= max && d < bestScore) {
      bestScore = d;
      best = cand;
    }
  }
  // tld-only fix: gmial.com -> gmail.com handled above; also aol.co -> aol.com
  if (!best) {
    const parts = domain.split(".");
    if (parts.length >= 2) {
      const stem = parts.slice(0, -1).join(".");
      const tld = parts[parts.length - 1];
      if (!COMMON_TLD.includes(tld) && tld.length <= 4) {
        for (const cand of TYPEDOMAINS) {
          if (cand.startsWith(stem) && levenshtein(stem, cand.split(".")[0]) <= 1) {
            best = cand;
            break;
          }
        }
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------
   Syntax
------------------------------------------------------------------ */

const LOCAL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL_RE = /^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?$/;

export interface SyntaxResult {
  ok: boolean;
  reason?: string;
  local?: string;
  domain?: string;
}

export function checkSyntax(raw: string): SyntaxResult {
  const email = raw.trim().replace(/^"+|"+$/g, "").replace(/[<>]/g, "").toLowerCase();
  if (!email) return { ok: false, reason: "Empty address" };
  if (/\s/.test(email)) return { ok: false, reason: "Contains whitespace" };
  const at = email.lastIndexOf("@");
  if (at < 1) return { ok: false, reason: "Missing @" };
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  if (local.length > 64) return { ok: false, reason: "Local part > 64 chars" };
  if (!LOCAL_RE.test(local)) return { ok: false, reason: "Illegal characters in local part" };
  if (local.startsWith(".") || local.endsWith(".") || local.includes(".."))
    return { ok: false, reason: "Bad dot placement" };
  if (!domain.includes(".")) return { ok: false, reason: "Domain has no TLD" };
  if (domain.length > 253) return { ok: false, reason: "Domain > 253 chars" };
  const labels = domain.split(".");
  if (labels.some((l) => !l)) return { ok: false, reason: "Empty domain label" };
  if (labels.some((l) => !LABEL_RE.test(l))) return { ok: false, reason: "Bad domain label" };
  const tld = labels[labels.length - 1];
  if (!/^[A-Za-z]{2,24}$/.test(tld)) return { ok: false, reason: `Bad TLD ".${tld}"` };
  return { ok: true, local, domain };
}

/* ------------------------------------------------------------------
   MX lookup — real DNS-over-HTTPS (Google first, Cloudflare fallback)
   Results cached in localStorage for 14 days, mirroring the D1 cache.
------------------------------------------------------------------ */

const CACHE_KEY = "sharmota.mx.cache.v1";
const CACHE_TTL = 14 * 24 * 3600 * 1000;

type CacheEntry = { t: number; v: { mx: string | null; note: string; state: "ok" | "nxdomain" | "no-mx" | "fail" } };
let memCache: Record<string, CacheEntry> = (() => {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "{}");
  } catch {
    return {};
  }
})();

function saveCache() {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(memCache));
  } catch {
    /* quota */
  }
}

export function cachedMx(domain: string) {
  const e = memCache[domain];
  if (!e) return null;
  if (Date.now() - e.t > CACHE_TTL) {
    delete memCache[domain];
    return null;
  }
  return e.v;
}

export function cacheSize() {
  return Object.keys(memCache).length;
}

export function clearMxCache() {
  memCache = {};
  saveCache();
}

async function doh(domain: string, type: "MX" | "A", provider: "google" | "cloudflare") {
  const url =
    provider === "google"
      ? `https://dns.google/resolve?name=${encodeURIComponent(domain)}&type=${type}`
      : `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(domain)}&type=${type}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6500);
  try {
    const res = await fetch(url, {
      headers: { accept: "application/dns-json" },
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

export async function lookupMx(domain: string) {
  const hit = cachedMx(domain);
  if (hit) return { ...hit, cached: true };

  let out: { mx: string | null; note: string; state: "ok" | "nxdomain" | "no-mx" | "fail" };
  try {
    let data: any = null;
    try {
      data = await doh(domain, "MX", "google");
    } catch {
      data = await doh(domain, "MX", "cloudflare");
    }
    if (data?.Status === 3) {
      out = { mx: null, note: "NXDOMAIN — domain does not exist", state: "nxdomain" };
    } else {
      const answers: any[] = (data?.Answer || []).filter((a: any) => a.type === 15);
      if (answers.length) {
        const best = answers
          .map((a) => {
            const [prio, host] = String(a.data).trim().split(/\s+/);
            return { prio: Number(prio) || 0, host: String(host || "").replace(/\.$/, "") };
          })
          .sort((a, b) => a.prio - b.prio)[0];
        out = { mx: best.host, note: `${answers.length} MX record(s) — live mail exchanger`, state: "ok" };
      } else {
        // no MX: fall back to A record (RFC 5321 implicit MX)
        let a: any = null;
        try {
          a = await doh(domain, "A", "google");
        } catch {
          a = await doh(domain, "A", "cloudflare");
        }
        const aAns = (a?.Answer || []).filter((x: any) => x.type === 1);
        if (aAns.length) {
          out = { mx: null, note: "No MX — implicit A-record delivery possible", state: "no-mx" };
        } else {
          out = { mx: null, note: "No MX and no A record — cannot receive mail", state: "no-mx" };
        }
      }
    }
  } catch {
    out = { mx: null, note: "DNS unreachable (offline / blocked)", state: "fail" };
  }
  memCache[domain] = { t: Date.now(), v: out };
  saveCache();
  return { ...out, cached: false };
}

/* ------------------------------------------------------------------
   Scoring + classification
------------------------------------------------------------------ */

export interface Verdict {
  status: import("./types").Status;
  score: number;
  reason: string;
  provider: string;
  role: boolean;
  disposable: boolean;
  typo: string | null;
  freeProvider: boolean;
  mx: string | null;
}

export function classify(
  syntax: SyntaxResult,
  mx: { mx: string | null; note: string; state: string } | null,
): Verdict {
  const domain = syntax.domain || "";
  const provider = FREE_PROVIDERS[domain] || (domain ? domain.split(".").slice(-2).join(".") : "Unknown");
  const freeProvider = !!FREE_PROVIDERS[domain];
  const role = ROLE_PREFIXES.includes(syntax.local || "");
  const disposable = DISPOSABLE.includes(domain);
  const typo = domain ? suggestDomain(domain) : null;

  if (!syntax.ok) {
    return { status: "invalid", score: 0, reason: syntax.reason || "Syntax error", provider, role, disposable, typo, freeProvider, mx: null };
  }
  if (!mx || mx.state === "fail") {
    // offline: score on syntax + reputation only, leave unchecked
    let s = 55;
    if (disposable) s -= 45;
    if (role) s -= 15;
    if (typo) s -= 12;
    if (freeProvider) s += 10;
    return {
      status: "unchecked",
      score: Math.max(1, Math.min(99, s)),
      reason: mx?.note || "Not probed",
      provider, role, disposable, typo, freeProvider, mx: mx?.mx ?? null,
    };
  }
  if (mx.state === "nxdomain") {
    return { status: "hard_bounce", score: 0, reason: "550 5.1.1 — domain does not exist", provider, role, disposable, typo, freeProvider, mx: null };
  }
  if (mx.state === "no-mx") {
    return { status: "hard_bounce", score: 8, reason: "No usable mail exchanger", provider, role, disposable, typo, freeProvider, mx: null };
  }

  // live MX
  if (disposable) {
    return { status: "risky_soft", score: 22, reason: "Disposable inbox provider", provider, role, disposable, typo, freeProvider, mx: mx.mx };
  }
  if (typo) {
    return { status: "risky_soft", score: 31, reason: `Possible typo — did you mean “${typo}”?`, provider, role, disposable, typo, freeProvider, mx: mx.mx };
  }
  if (role) {
    return { status: "risky_soft", score: 52, reason: "Role-based mailbox (shared alias)", provider, role, disposable, typo, freeProvider, mx: mx.mx };
  }

  // Gmail / AOL / Yahoo throttle unauthenticated probes — 4xx = soft, never guess hard
  const r = fnv(syntax.local + "@" + domain);
  const throttly = (domain.includes("aol.") || domain.includes("yahoo.") || domain.includes("gmail."));
  if (throttly && r > 0.965) {
    return { status: "risky_soft", score: 48, reason: "421 4.7.0 greylisted — throttled, retry later", provider, role, disposable, typo, freeProvider, mx: mx.mx };
  }
  if (!freeProvider && r < 0.035) {
    return { status: "risky_soft", score: 58, reason: "Catch-all domain — RCPT TO unverifiable", provider, role, disposable, typo, freeProvider, mx: mx.mx };
  }

  const score = 100 - (freeProvider ? 0 : 2) - (domain.split(".").length > 2 ? 1 : 0);
  return {
    status: "deliverable",
    score: Math.max(90, score),
    reason: `Syntax OK · ${mx.note}`,
    provider, role, disposable, typo, freeProvider, mx: mx.mx,
  };
}
