import { useMemo, useRef, useState } from 'react';
import {
  checkEmailFull, checkEmailSync, classifyBounce, lookupMX, SAMPLE_BOUNCES, KNOWN_MX,
} from './lib/checker.js';
import { parseCsv, toCsv, downloadText } from './lib/csv.js';

const verdictEmoji = {
  deliverable: '✅', risky: '⚠️', hard: '⛔', invalid: '⛔',
  soft: '🔁', blocked: '🛡️', unknown: '❓',
};

function providerGroup(p) {
  if (!p) return 'Custom';
  if (p.includes('Gmail')) return 'Gmail';
  if (p.includes('AOL') || p.includes('Yahoo')) return 'AOL/Yahoo';
  if (p.includes('Outlook') || p.includes('Microsoft')) return 'Outlook';
  return 'Custom';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DEMO_CSV = `name,email,country,source
John Miller,john.miller@gmail.com,US,Existing customer
Sarah Johnson,sarah.johnson@aol.com,US,July list
Mike Davis,mike.davis@yahoo.com,US,July list
Anna Smith,anna.smith@outlook.com,US,Trade show
Bad Typo,user@gmial.com,US,July list
Old AOL Address,oldname@aool.com,US,July list
Disposable Test,test@mailinator.com,US,Suspect
Info Box,info@aol.com,US,Scraped?
no-at-sign-example,not-an-email,US,Broken row
Dead Domain,bob@this-domain-does-not-exist-xyz.com,US,July list
John Miller Again,john.miller@gmail.com,US,Duplicate row
Gmail Two,jane.doe+promo@gmail.com,US,Existing customer
AOL Member,robert72@aol.com,US,July list
Hotmail User,kevin.b@hotmail.com,US,Old list`;

export default function App() {
  const [tab, setTab] = useState('csv');

  // ── CSV manager ──
  const [csv, setCsv] = useState(null); // {headers, rows, emailIdx, fileName}
  const [results, setResults] = useState([]);
  const [checking, setChecking] = useState(false);
  const [progress, setProgress] = useState('');
  const [drag, setDrag] = useState(false);
  const [statusOn, setStatusOn] = useState({ deliverable: true, risky: true, hard: true, invalid: true, unchecked: true });
  const [providerF, setProviderF] = useState('all');
  const [domainF, setDomainF] = useState('');
  const [minScore, setMinScore] = useState(0);
  const [searchF, setSearchF] = useState('');
  const [onlyDup, setOnlyDup] = useState(false);
  const [exportFormat, setExportFormat] = useState('withResults');
  const [apiBase, setApiBase] = useState(() => {
    try { return localStorage.getItem('sharmota_api_base') || import.meta.env.VITE_API_BASE || ''; }
    catch { return import.meta.env.VITE_API_BASE || ''; }
  });
  const [apiMsg, setApiMsg] = useState('');
  const [apiBusy, setApiBusy] = useState(false);
  const fileRef = useRef(null);

  // ── Single ──
  const [singleInput, setSingleInput] = useState('');
  const [singleResult, setSingleResult] = useState(null);
  const [checkingSingle, setCheckingSingle] = useState(false);
  const mxCache = useRef(new Map());

  // ── Decoder ──
  const [decoderText, setDecoderText] = useState('');
  const [decoderResult, setDecoderResult] = useState(null);

  function loadCsvText(text, fileName) {
    const parsed = parseCsv(text);
    setCsv({ ...parsed, fileName: fileName || 'pasted / demo file' });
    setResults([]);
    setProgress('');
    setApiMsg('');
    setStatusOn({ deliverable: true, risky: true, hard: true, invalid: true, unchecked: true });
    setProviderF('all'); setDomainF(''); setMinScore(0); setSearchF(''); setOnlyDup(false);
  }

  async function onFile(file) {
    if (!file) return;
    const text = await file.text();
    loadCsvText(text, file.name);
  }

  // duplicates
  const { dupEmails, dupRowCount } = useMemo(() => {
    const counts = new Map();
    if (csv) {
      for (const r of csv.rows) {
        const e = String(r[csv.emailIdx] || '').trim().toLowerCase();
        if (e) counts.set(e, (counts.get(e) || 0) + 1);
      }
    }
    const set = new Set([...counts.entries()].filter(([, n]) => n > 1).map(([e]) => e));
    let n = 0;
    if (csv) for (const r of csv.rows) if (set.has(String(r[csv.emailIdx] || '').trim().toLowerCase())) n++;
    return { dupEmails: set, dupRowCount: n };
  }, [csv]);

  async function checkAll() {
    if (!csv || checking) return;
    setChecking(true);
    const n = csv.rows.length;
    const emails = csv.rows.map((r) => String(r[csv.emailIdx] || '').trim().toLowerCase());

    // 1) Pre-fetch MX once per unique domain (an AOL list = ~1 domain → instant)
    const domains = [...new Set(emails.map((e) => (e.split('@')[1] || '').trim()).filter(Boolean))];
    setProgress(`Looking up MX records for ${domains.length} domain(s)…`);
    const mxMap = new Map();
    for (let i = 0; i < domains.length; i += 20) {
      const slice = domains.slice(i, i + 20);
      const locked = await Promise.all(slice.map(async (d) => {
        let mx;
        if (d === 'aol.com' || d.endsWith('.aol.com')) mx = { records: [{ priority: 10, exchange: KNOWN_MX.aol }], error: null };
        else if (d === 'gmail.com' || d === 'googlemail.com') mx = { records: [{ priority: 5, exchange: KNOWN_MX.gmail }], error: null };
        else mx = await lookupMX(d);
        mxMap.set(d, mx);
      }));
      void locked;
    }

    // 2) Score every row locally, in chunks so the UI stays alive (138k rows OK)
    const out = new Array(n);
    for (let i = 0; i < n; i += 5000) {
      const end = Math.min(n, i + 5000);
      for (let j = i; j < end; j++) {
        const domain = (emails[j].split('@')[1] || '').trim();
        out[j] = checkEmailSync(emails[j], mxMap.get(domain) || { records: [], error: null });
      }
      setResults(out.slice());
      setProgress(`Checking… ${end.toLocaleString()} / ${n.toLocaleString()} rows`);
      await sleep(0);
    }
    setProgress(`Done — ${n.toLocaleString()} row(s) checked. Now filter & export 👇`);
    setChecking(false);
  }

  // counts
  const counts = useMemo(() => {
    const s = { total: csv ? csv.rows.length : 0, checked: 0, deliverable: 0, risky: 0, hard: 0, invalid: 0, unchecked: 0 };
    const prov = {};
    const doms = {};
    if (!csv) return { ...s, prov, doms, topDomains: [] };
    csv.rows.forEach((r, i) => {
      const res = results[i];
      const key = res ? res.verdict : 'unchecked';
      s[key === 'unchecked' ? 'unchecked' : key] = (s[key === 'unchecked' ? 'unchecked' : key] || 0) + 1;
      if (res) s.checked++;
      const g = res ? providerGroup(res.provider) : 'Custom';
      prov[g] = (prov[g] || 0) + 1;
      const d = (String(r[csv.emailIdx] || '').toLowerCase().split('@')[1] || '').trim();
      if (d) doms[d] = (doms[d] || 0) + 1;
    });
    const topDomains = Object.entries(doms).sort((a, b) => b[1] - a[1]).slice(0, 8);
    return { ...s, prov, doms, topDomains };
  }, [csv, results]);

  // filtered row indices (the export criteria)
  const filteredIdx = useMemo(() => {
    if (!csv) return [];
    const out = [];
    const q = searchF.trim().toLowerCase();
    const domQ = domainF.trim().toLowerCase();
    for (let i = 0; i < csv.rows.length; i++) {
      const row = csv.rows[i];
      const email = String(row[csv.emailIdx] || '').trim().toLowerCase();
      const res = results[i];
      const key = res ? res.verdict : 'unchecked';
      if (!statusOn[key]) continue;
      if (providerF !== 'all') {
        if (!res || providerGroup(res.provider) !== providerF) continue;
      }
      if (domQ && !(email.split('@')[1] || '').includes(domQ)) continue;
      if (minScore > 0 && (!res || res.score < minScore)) continue;
      if (onlyDup && !dupEmails.has(email)) continue;
      if (q && !row.some((c) => String(c).toLowerCase().includes(q))) continue;
      out.push(i);
    }
    return out;
  }, [csv, results, statusOn, providerF, domainF, minScore, searchF, onlyDup, dupEmails]);

  function exportRows(indices, label) {
    if (!csv || !indices.length) return;
    let headers;
    let rows;
    if (exportFormat === 'emailsOnly') {
      headers = ['email'];
      rows = indices.map((i) => [String(csv.rows[i][csv.emailIdx] || '')]);
    } else if (exportFormat === 'original') {
      headers = csv.headers;
      rows = indices.map((i) => csv.rows[i]);
    } else {
      headers = [...csv.headers, 'sharmota_status', 'sharmota_provider', 'sharmota_score', 'sharmota_reason', 'sharmota_suggestion'];
      rows = indices.map((i) => {
        const r = results[i];
        return [...csv.rows[i],
          r ? r.verdict : 'unchecked',
          r ? r.provider : '',
          r ? r.score : '',
          r ? (r.reason || '') : 'Not checked',
          r && r.suggestion ? r.suggestion : ''];
      });
    }
    downloadText(`sharmota-${label}-${indices.length}-rows.csv`, toCsv(headers, rows));
  }

  function presetIndices(kind) {
    if (!csv) return [];
    if (kind === 'valid') return results.map((r, i) => (r && r.verdict === 'deliverable' ? i : -1)).filter((i) => i >= 0);
    if (kind === 'hard') return results.map((r, i) => (r && (r.verdict === 'hard' || r.verdict === 'invalid') ? i : -1)).filter((i) => i >= 0);
    if (kind === 'risky') return results.map((r, i) => (r && r.verdict === 'risky' ? i : -1)).filter((i) => i >= 0);
    return filteredIdx;
  }

  // ── Optional: send unchecked to Sharmota Cloudflare API (D1 + SMTP worker) ──
  async function sendToApi() {
    if (!csv) return;
    const base = apiBase.trim().replace(/\/$/, '');
    if (!base) { setApiMsg('Enter your Worker API URL first (e.g. https://sharmota-api.you.workers.dev) — see CF_PARAMS.md, or just use the instant client-side check above.'); return; }
    const uniq = [...new Set(csv.rows.map((r) => String(r[csv.emailIdx] || '').trim().toLowerCase()).filter((e) => e.includes('@')))];
    setApiBusy(true);
    try {
      const jobIds = [];
      for (let i = 0; i < uniq.length; i += 2000) {
        setApiMsg(`Uploading ${Math.min(i + 2000, uniq.length)} / ${uniq.length} to API…`);
        const res = await fetch(`${base}/api/verify`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ emails: uniq.slice(i, i + 2000) }),
        });
        if (!res.ok) throw new Error(`API returned HTTP ${res.status} on upload`);
        const data = await res.json();
        if (data.jobId) jobIds.push(data.jobId);
      }
      setApiMsg('Sent. Waiting for the SMTP worker (VPS) to probe Gmail/AOL… polling every 3s.');
      for (let attempt = 0; attempt < 80; attempt++) {
        let pending = 0;
        for (const id of jobIds) {
          const res = await fetch(`${base}/api/verify/${id}`);
          if (!res.ok) continue;
          const data = await res.json();
          pending += data.counts?.pending || 0;
        }
        setApiMsg(`SMTP worker checking… ${pending} still pending`);
        if (pending === 0) break;
        await sleep(3000);
      }
      // Merge results back by email
      const byEmail = new Map();
      for (const id of jobIds) {
        const res = await fetch(`${base}/api/verify/${id}`);
        if (!res.ok) continue;
        const data = await res.json();
        for (const it of data.items || []) byEmail.set(it.email, it);
      }
      const verdictMap = { valid: 'deliverable', soft_bounce: 'risky', hard_bounce: 'hard', unknown: 'risky', pending: 'risky' };
      const labelMap = { valid: 'Deliverable — SMTP accepted', soft_bounce: 'Soft bounce — SMTP deferred', hard_bounce: 'Hard bounce — SMTP rejected', unknown: 'Unknown — verify manually', pending: 'Pending' };
      const out = csv.rows.map((r, i) => {
        const email = String(r[csv.emailIdx] || '').trim().toLowerCase();
        const it = byEmail.get(email);
        if (!it) return results[i];
        const v = verdictMap[it.status] || 'risky';
        return {
          email, domain: it.domain, provider: providerGroup(it.domain?.includes('aol') ? 'AOL' : it.domain?.includes('gmail') ? 'Gmail' : 'Custom') === 'Custom' ? 'Custom domain' : it.domain?.includes('aol') ? 'AOL' : 'Gmail',
          mxRecords: [], checks: [], score: it.status === 'valid' ? 95 : it.status === 'hard_bounce' ? 5 : 50,
          verdict: v === 'deliverable' ? 'deliverable' : v, verdictLabel: labelMap[it.status] || it.status,
          suggestion: null, isDisposable: false, isRoleBased: false,
          reason: `${it.smtp_code || ''} ${it.reason || ''}`.trim(),
        };
      });
      setResults(out);
      setApiMsg('✅ API results merged into the table — now filter & export below.');
    } catch (e) {
      setApiMsg(`API error: ${e.message}. Check the Worker URL and that it is deployed (see CF_PARAMS.md). Client-side check still works without it.`);
    }
    setApiBusy(false);
  }

  async function runSingle(emailOverride) {
    const value = (emailOverride ?? singleInput).trim();
    if (!value) return;
    setSingleInput(value);
    setCheckingSingle(true);
    setSingleResult(null);
    try { setSingleResult(await checkEmailFull(value, mxCache.current)); }
    finally { setCheckingSingle(false); }
  }

  const otherCols = csv ? csv.headers.map((h, i) => i).filter((i) => i !== csv.emailIdx).slice(0, 3) : [];

  return (
    <div className="wrap">
      <header className="hero">
        <h1>🛡️ Sharmota — Email Bounce Checker</h1>
        <p>
          Upload your list (Gmail, AOL…), check hard / soft bounces, filter by your criteria,
          and export a clean list. Works 100% in the browser — and connects to a Cloudflare
          Worker + D1 + SMTP worker when you deploy the backend.
        </p>
        <div className="badges">
          <span className="badge">📁 CSV upload (138k rows OK)</span>
          <span className="badge">🔍 Filter by criteria</span>
          <span className="badge">⬇ Export CSV</span>
          <span className="badge">☁️ Cloudflare-ready</span>
        </div>
      </header>

      <nav className="tabs">
        <button className={`tab ${tab === 'csv' ? 'active' : ''}`} onClick={() => setTab('csv')}>📁 CSV list — upload • filter • export</button>
        <button className={`tab ${tab === 'single' ? 'active' : ''}`} onClick={() => setTab('single')}>Single email</button>
        <button className={`tab ${tab === 'decoder' ? 'active' : ''}`} onClick={() => setTab('decoder')}>Bounce code decoder</button>
      </nav>

      {tab === 'csv' && (
        <section className="card">
          <h2>1 · Upload your file</h2>
          <p className="sub">
            Drop a <code>.csv</code> or <code>.txt</code> file (e.g. your US AOL list). We auto-detect
            the email column and keep <strong>all your original columns</strong> for export.
            Nothing leaves your browser unless you send it to your own API below.
          </p>

          <div
            className={`dropzone ${drag ? 'drag' : ''}`}
            onClick={() => fileRef.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => { e.preventDefault(); setDrag(false); onFile(e.dataTransfer.files?.[0]); }}
          >
            <div className="dz-title">📁 Drop your CSV here, or click to choose</div>
            <div className="dz-sub">.csv / .txt — large lists OK (tested design for 100k+ rows, MX cached per domain)</div>
            <input ref={fileRef} type="file" accept=".csv,.txt,.eml" hidden onChange={(e) => onFile(e.target.files?.[0])} />
          </div>

          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn secondary small" onClick={() => loadCsvText(DEMO_CSV, 'demo-aol-list.csv')}>
              ▶ Load demo list (14 rows) to try instantly
            </button>
          </div>

          {csv && (
            <>
              <div className="fileinfo">
                <span>📄 <code>{csv.fileName}</code></span>
                <span><strong>{csv.rows.length.toLocaleString()}</strong> rows</span>
                <span><strong>{csv.headers.length}</strong> columns: {csv.headers.join(', ')}</span>
                <span>✉️ Email column: <code>{csv.headers[csv.emailIdx]}</code></span>
                {dupRowCount > 0 && <span>⚠️ <strong>{dupRowCount}</strong> duplicate rows ({dupEmails.size} emails repeated)</span>}
              </div>

              <h2 style={{ marginTop: 22 }}>2 · Check</h2>
              <p className="sub">
                Instant client-side check: syntax + live MX (once per domain) + typo / disposable /
                role flags + Gmail/AOL provider. For true SMTP <code>RCPT TO</code> probing, deploy the
                Cloudflare backend and use the API button (SMTP runs on your own VPS — see <code>CF_PARAMS.md</code>).
              </p>
              <div className="row" style={{ alignItems: 'center' }}>
                <button className="btn" onClick={checkAll} disabled={checking || !csv.rows.length}>
                  {checking ? 'Checking…' : `✅ Check all ${csv.rows.length.toLocaleString()} rows`}
                </button>
                {counts.checked > 0 && (
                  <button className="btn dark" onClick={checkAll} disabled={checking}>↻ Re-check</button>
                )}
              </div>
              {progress && <div className="progress">{progress}</div>}

              <div className="stats">
                <div className="stat" title="Click to filter preview"><div className="n">{counts.total.toLocaleString()}</div><div className="l">Total rows</div></div>
                <div className="stat" style={{ cursor: 'pointer' }} onClick={() => setStatusOn({ deliverable: true, risky: false, hard: false, invalid: false, unchecked: false })}><div className="n" style={{ color: 'var(--green)' }}>{counts.deliverable.toLocaleString()}</div><div className="l">✅ Deliverable</div></div>
                <div className="stat" style={{ cursor: 'pointer' }} onClick={() => setStatusOn({ deliverable: false, risky: true, hard: false, invalid: false, unchecked: false })}><div className="n" style={{ color: 'var(--amber)' }}>{counts.risky.toLocaleString()}</div><div className="l">⚠️ Risky / soft</div></div>
                <div className="stat" style={{ cursor: 'pointer' }} onClick={() => setStatusOn({ deliverable: false, risky: false, hard: true, invalid: false, unchecked: false })}><div className="n" style={{ color: 'var(--red)' }}>{counts.hard.toLocaleString()}</div><div className="l">⛔ Hard bounce</div></div>
                <div className="stat" style={{ cursor: 'pointer' }} onClick={() => setStatusOn({ deliverable: false, risky: false, hard: false, invalid: true, unchecked: false })}><div className="n" style={{ color: 'var(--red)' }}>{counts.invalid.toLocaleString()}</div><div className="l">Invalid</div></div>
                <div className="stat"><div className="n" style={{ color: 'var(--muted)' }}>{counts.unchecked.toLocaleString()}</div><div className="l">Unchecked</div></div>
              </div>

              {counts.topDomains.length > 0 && (
                <>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Top domains (click to filter):</div>
                  <div className="top-domains">
                    {counts.topDomains.map(([d, n]) => (
                      <button key={d} className="chip" onClick={() => setDomainF(d)}>{d} · {n.toLocaleString()}</button>
                    ))}
                  </div>
                </>
              )}

              <details style={{ marginTop: 16 }}>
                <summary style={{ cursor: 'pointer', fontWeight: 700 }}>☁️ Optional: send to Sharmota API (Cloudflare Worker + D1 + your SMTP VPS)</summary>
                <p className="small-note">
                  Deploy <code>cloudflare/</code> (see <code>CF_PARAMS.md</code>), then paste your Worker URL here.
                  The Python worker on a VPS with port 25 open does the real SMTP probe
                  (AOL MX <code>{KNOWN_MX.aol}</code>, Gmail <code>{KNOWN_MX.gmail}</code>) and writes results back to D1.
                </p>
                <div className="row" style={{ marginTop: 8 }}>
                  <input
                    type="text"
                    placeholder="https://sharmota-api.YOURACCOUNT.workers.dev"
                    value={apiBase}
                    onChange={(e) => { setApiBase(e.target.value); try { localStorage.setItem('sharmota_api_base', e.target.value); } catch {} }}
                  />
                  <button className="btn secondary" onClick={sendToApi} disabled={apiBusy || !csv.rows.length}>
                    {apiBusy ? 'Working…' : 'Send unchecked emails to API'}
                  </button>
                </div>
                {apiMsg && <div className="progress">{apiMsg}</div>}
              </details>

              <h2 style={{ marginTop: 24 }}>3 · Filter by criteria</h2>
              <div className="filters">
                <div>
                  <span className="f-label">Status</span>
                  {[
                    ['deliverable', '✅ Deliverable'],
                    ['risky', '⚠️ Risky / soft'],
                    ['hard', '⛔ Hard bounce'],
                    ['invalid', 'Invalid syntax'],
                    ['unchecked', 'Unchecked'],
                  ].map(([k, label]) => (
                    <label key={k} className="checkline">
                      <input type="checkbox" checked={!!statusOn[k]} onChange={(e) => setStatusOn({ ...statusOn, [k]: e.target.checked })} />
                      {label} ({(counts[k] || 0).toLocaleString()})
                    </label>
                  ))}
                  <label className="checkline">
                    <input type="checkbox" checked={onlyDup} onChange={(e) => setOnlyDup(e.target.checked)} />
                    Only duplicates ({dupRowCount.toLocaleString()} rows)
                  </label>
                </div>
                <div>
                  <label className="f-label" htmlFor="provF">Provider</label>
                  <select id="provF" value={providerF} onChange={(e) => setProviderF(e.target.value)}>
                    <option value="all">All providers</option>
                    <option value="Gmail">Gmail</option>
                    <option value="AOL/Yahoo">AOL / Yahoo</option>
                    <option value="Outlook">Outlook / Microsoft</option>
                    <option value="Custom">Custom domain</option>
                  </select>
                  <label className="f-label" htmlFor="domF" style={{ marginTop: 14 }}>Domain contains</label>
                  <input id="domF" type="text" placeholder="aol.com" value={domainF} onChange={(e) => setDomainF(e.target.value)} />
                </div>
                <div>
                  <label className="f-label" htmlFor="scoreF">Min score: {minScore}</label>
                  <input id="scoreF" type="range" min="0" max="100" step="5" value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} />
                  <div className="small-note" style={{ marginTop: 4 }}>0 = any score · 80+ ≈ deliverable only</div>
                  <label className="f-label" htmlFor="searchF" style={{ marginTop: 12 }}>Search any column</label>
                  <input id="searchF" type="text" placeholder="name, city, keyword…" value={searchF} onChange={(e) => setSearchF(e.target.value)} />
                </div>
              </div>

              <div className="progress" style={{ marginTop: 12 }}>
                {filteredIdx.length.toLocaleString()} of {csv.rows.length.toLocaleString()} rows match your criteria
              </div>

              <h2 style={{ marginTop: 18 }}>4 · Export</h2>
              <div className="exportbar">
                <select value={exportFormat} onChange={(e) => setExportFormat(e.target.value)} aria-label="Export format">
                  <option value="withResults">Original columns + Sharmota result columns</option>
                  <option value="original">Original columns only</option>
                  <option value="emailsOnly">Emails only (one column)</option>
                </select>
                <button className="btn green" disabled={!filteredIdx.length} onClick={() => exportRows(filteredIdx, 'filtered')}>⬇ Export filtered ({filteredIdx.length.toLocaleString()})</button>
                <button className="btn secondary" disabled={!counts.deliverable} onClick={() => exportRows(presetIndices('valid'), 'valid-only')}>⬇ Valid only ({counts.deliverable.toLocaleString()})</button>
                <button className="btn secondary" disabled={!counts.risky} onClick={() => exportRows(presetIndices('risky'), 'risky-only')}>⬇ Risky / soft only ({counts.risky.toLocaleString()})</button>
                <button className="btn secondary" disabled={!(counts.hard + counts.invalid)} onClick={() => exportRows(presetIndices('hard'), 'hard-bounces')}>⬇ Hard bounces only ({(counts.hard + counts.invalid).toLocaleString()})</button>
                <button
                  className="btn secondary small"
                  onClick={() => { setStatusOn({ deliverable: true, risky: true, hard: true, invalid: true, unchecked: true }); setProviderF('all'); setDomainF(''); setMinScore(0); setSearchF(''); setOnlyDup(false); }}
                >
                  Reset criteria
                </button>
              </div>
              <p className="small-note">
                Typical clean-up flow: <strong>Check all → Export “Valid only”</strong> for your send list,
                and <strong>“Hard bounces only”</strong> as your removal/suppression list.
              </p>

              <h2 style={{ marginTop: 20 }}>Preview (first 100 matching rows)</h2>
              <div className="scroll">
                <table className="preview-table">
                  <thead>
                    <tr>
                      <th>#</th><th>Email</th><th>Status</th><th>Provider</th><th>Score</th>
                      {otherCols.map((i) => <th key={i}>{csv.headers[i]}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIdx.slice(0, 100).map((i) => {
                      const r = results[i];
                      const email = String(csv.rows[i][csv.emailIdx] || '');
                      return (
                        <tr key={i}>
                          <td>{i + 1}</td>
                          <td>{email}</td>
                          <td>{r ? <span className={`pill ${r.verdict}`}>{r.verdictLabel}</span> : <span className="pill risky">Unchecked</span>}</td>
                          <td>{r ? r.provider : '—'}</td>
                          <td>{r ? r.score : '—'}</td>
                          {otherCols.map((ci) => <td key={ci}>{csv.rows[i][ci]}</td>)}
                        </tr>
                      );
                    })}
                    {filteredIdx.length === 0 && (
                      <tr><td colSpan={5 + otherCols.length} style={{ color: 'var(--muted)' }}>No rows match — loosen the criteria or run “Check all” first.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'single' && (
        <section className="card">
          <h2>Check one address</h2>
          <p className="sub">Syntax + live MX + provider + typo/disposable/role flags, with the exact MX host Gmail/AOL actually use.</p>
          <div className="row">
            <input
              type="email" placeholder="e.g. john.doe@gmail.com or sarah@aol.com"
              value={singleInput} onChange={(e) => setSingleInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') runSingle(); }}
            />
            <button className="btn" onClick={() => runSingle()} disabled={checkingSingle || !singleInput.trim()}>
              {checkingSingle ? 'Checking…' : 'Check email'}
            </button>
          </div>
          <div className="chips">
            {['john@gmail.com', 'sarah@aol.com', 'user@gmial.com', 'test@mailinator.com', 'bad@this-domain-does-not-exist-xyz.com'].map((s) => (
              <button key={s} className="chip" onClick={() => runSingle(s)}>{s}</button>
            ))}
          </div>
          {singleResult && (
            <>
              <div className={`verdict ${singleResult.verdict}`}>
                <div>
                  <div className="vlabel">{verdictEmoji[singleResult.verdict]} {singleResult.verdictLabel}</div>
                  <div className="vsub">
                    {singleResult.email} · Provider: <strong>{singleResult.provider}</strong>
                    {singleResult.mxRecords.length > 0 && <> · Top MX: {singleResult.mxRecords[0].exchange} (priority {singleResult.mxRecords[0].priority})</>}
                  </div>
                </div>
                <div className="score-ring"><div className="score-num">{singleResult.score}</div><div className="score-lbl">/ 100 score</div></div>
              </div>
              {singleResult.suggestion && (
                <div className="suggest">💡 Possible typo — did you mean <button onClick={() => runSingle(singleResult.suggestion)}>{singleResult.suggestion}</button>?</div>
              )}
              <div className="checks">
                {singleResult.checks.map((c, i) => (
                  <div key={i} className={`check ${c.status}`}>
                    <span className="icon">{c.status === 'pass' ? '✓' : c.status === 'fail' ? '✕' : '!'}</span>
                    <span><span className="clabel">{c.label}: </span><span className="cdetail">{c.detail}</span></span>
                  </div>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {tab === 'decoder' && (
        <section className="card">
          <h2>Bounce code decoder — Gmail &amp; AOL</h2>
          <p className="sub">
            Paste the bounce text or code (<code>550-5.1.1</code>, <code>421-4.7.0</code>…) to classify hard vs soft vs blocked.
            SMTP probe hosts: Gmail <code>{KNOWN_MX.gmail}</code> · AOL <code>{KNOWN_MX.aol}</code> (also <code>aim.com</code>, <code>verizon.net</code>, <code>netscape.net</code>).
          </p>
          <textarea rows={5} placeholder="Paste bounce text here…" value={decoderText} onChange={(e) => setDecoderText(e.target.value)} />
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => setDecoderResult(classifyBounce(decoderText))} disabled={!decoderText.trim()}>Decode bounce</button>
          </div>
          <div className="chips">
            {SAMPLE_BOUNCES.map((s) => (
              <button key={s.label} className="chip" onClick={() => { setDecoderText(s.text); setDecoderResult(classifyBounce(s.text)); }}>{s.label}</button>
            ))}
          </div>
          {decoderResult && (
            <div className={`verdict ${decoderResult.type}`}>
              <div>
                <div className="vlabel">{verdictEmoji[decoderResult.type]} {decoderResult.label}</div>
                <div className="vsub">
                  {decoderResult.smtpCode && <>SMTP <code>{decoderResult.smtpCode}</code> </>}
                  {decoderResult.enhanced && <>Enhanced <code>{decoderResult.enhanced}</code> </>}
                  {decoderResult.provider && <>· Source: <strong>{decoderResult.provider}</strong></>}
                </div>
                <p style={{ margin: '10px 0 6px', fontSize: 14.5, lineHeight: 1.55 }}>{decoderResult.explanation}</p>
                <p style={{ margin: 0, fontSize: 14.5, lineHeight: 1.55 }}><strong>👉 What to do:</strong> {decoderResult.action}</p>
              </div>
            </div>
          )}
        </section>
      )}

      <section className="card">
        <h2>☁️ Cloudflare parameters (summary — full guide in <code>CF_PARAMS.md</code>)</h2>
        <div className="scroll">
          <table className="cf-params">
            <thead><tr><th>Piece</th><th>Parameter</th><th>Value</th></tr></thead>
            <tbody>
              <tr><td>Pages (this app)</td><td>Build command / output</td><td><code>npm run build</code> → <code>dist</code></td></tr>
              <tr><td>Pages</td><td>Node version</td><td><code>20</code> (see <code>.nvmrc</code>)</td></tr>
              <tr><td>Pages (optional env)</td><td><code>VITE_API_BASE</code></td><td>Your Worker URL — only for SMTP mode</td></tr>
              <tr><td>Worker API</td><td>Deploy</td><td><code>cd cloudflare &amp;&amp; npx wrangler deploy</code></td></tr>
              <tr><td>D1 database</td><td>Create / schema</td><td><code>npx wrangler d1 create sharmota-db</code> → paste <code>database_id</code> in <code>wrangler.toml</code></td></tr>
              <tr><td>Worker secret</td><td><code>WORKER_SECRET</code></td><td><code>npx wrangler secret put WORKER_SECRET</code></td></tr>
              <tr><td>SMTP worker (your VPS)</td><td>Env vars</td><td><code>CF_WORKER_URL</code>, <code>WORKER_SECRET</code>, <code>FROM_ADDR</code> — needs outbound port 25</td></tr>
            </tbody>
          </table>
        </div>
        <p className="small-note">
          Mode A (default): static app only — works instantly, no parameters needed.
          Mode B: + Worker/D1/VPS for true Gmail/AOL SMTP probing with per-domain throttling and 14-day caching.
        </p>
      </section>

      <section className="card">
        <h2>Hard vs soft — quick guide</h2>
        <div className="info-grid">
          <div className="info-box">
            <h3>⛔ Hard = permanent</h3>
            <ul>
              <li><code>550-5.1.1</code> Gmail user unknown</li>
              <li>No MX / dead domain, AOL <code>554</code> DNS errors</li>
              <li><strong>Delete it, never retry</strong></li>
            </ul>
          </div>
          <div className="info-box">
            <h3>🔁 Soft = temporary</h3>
            <ul>
              <li><code>421-4.7.0</code> rate limit, <code>452-4.2.2</code> mailbox full</li>
              <li>AOL <code>421</code> temporarily deferred</li>
              <li><strong>Retry later; delete after 3–5 failures</strong></li>
            </ul>
          </div>
          <div className="info-box">
            <h3>🛡️ Blocked = reputation</h3>
            <ul>
              <li><code>550-5.7.1</code> spam/policy (fix SPF/DKIM/DMARC)</li>
              <li>Rule: <code>4.x.x</code> soft · <code>5.x.x</code> hard</li>
            </ul>
          </div>
        </div>
      </section>

      <footer>
        Sharmota — React + Vite · free on Cloudflare Pages via GitHub · optional D1 Worker + SMTP worker in <code>cloudflare/</code><br />
        Only check addresses you have a legitimate reason to email.
      </footer>
    </div>
  );
}
