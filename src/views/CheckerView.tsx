import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  cachedMx,
  cacheSize,
  checkSyntax,
  classify,
  clearMxCache,
  FREE_PROVIDERS,
  lookupMx,
} from "../lib/checker";
import { STATUS_META, STATUS_ORDER, type Row, type Status } from "../lib/types";
import { download, parseCsv, toCsv } from "../lib/csv";
import { sampleCsv } from "../lib/sample";
import { publishHealth } from "../lib/store";
import { apiScore, getHealth, getJob, mapApiStatus, startJob, validApiBase } from "../lib/api";
import { Btn, Chip, Field, Kicker, Panel, PanelHead, StatusPill, inputCls } from "../components/ui";
import { Bar } from "../components/charts";
import { cn } from "../utils/cn";

/* ---------------- concurrency helper ---------------- */
async function pool<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<void> {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx]);
    }
  });
  await Promise.all(workers);
}

const RESULT_COLS = [
  "sharmota_status",
  "sharmota_score",
  "sharmota_provider",
  "sharmota_mx",
  "sharmota_reason",
  "sharmota_flags",
  "sharmota_duplicate",
];

const PAGE = 25;
const ENV_API_BASE = String(import.meta.env.VITE_API_BASE || "").trim();

function storedApiBase() {
  try {
    return localStorage.getItem("sharmota.api.base") || ENV_API_BASE;
  } catch {
    return ENV_API_BASE;
  }
}

export default function CheckerView() {
  const [headers, setHeaders] = useState<string[]>(["email"]);
  const [emailCol, setEmailCol] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [table, setTable] = useState<string[][]>([]);
  const [fileName, setFileName] = useState("");
  const [drag, setDrag] = useState(false);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [total, setTotal] = useState(0);
  const [phase, setPhase] = useState("");
  const [log, setLog] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState<"score" | "email" | "status">("score");
  const [sortDir, setSortDir] = useState<1 | -1>(1);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteText, setPasteText] = useState("");
  const [apiMode, setApiMode] = useState(() => Boolean(storedApiBase()));
  const [apiBase, setApiBase] = useState(storedApiBase);
  const [apiStatus, setApiStatus] = useState("");

  // filters
  const [statuses, setStatuses] = useState<Set<Status>>(new Set());
  const [provider, setProvider] = useState("");
  const [domainHas, setDomainHas] = useState("");
  const [minScore, setMinScore] = useState(0);
  const [query, setQuery] = useState("");
  const [dupOnly, setDupOnly] = useState(false);

  const stopRef = useRef(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const latestRef = useRef<Row[]>([]);

  const pushLog = (s: string) =>
    setLog((l) => [`${new Date().toLocaleTimeString([], { hour12: false })}  ${s}`, ...l].slice(0, 60));

  /* ---------------- ingest ---------------- */

  const ingest = useCallback((text: string, name: string, forceCol?: number) => {
    const table = parseCsv(text);
    if (!table.length) return;
    stopRef.current = true; // abort any in-flight run when a new list arrives
    const width = Math.max(...table.map((r) => r.length));
    // which column looks most like emails?
    const atCounts = Array.from({ length: width }, (_, i) =>
      table.reduce((a, r) => a + (/@/.test(r[i] || "") ? 1 : 0), 0),
    );
    const guess = atCounts.indexOf(Math.max(...atCounts));
    const named = table[0].findIndex((h) => /e-?mail|address|addr/i.test(h || ""));
    const col =
      forceCol !== undefined ? forceCol : named >= 0 && atCounts[named] >= atCounts[guess] * 0.5 ? named : guess;
    // header only if the email column of row 0 is not itself an address
    const hasHeader = !/@/.test(table[0][col] ?? "");
    const head = hasHeader
      ? table[0]
      : Array.from({ length: width }, (_, i) => (i === col ? "email" : `col_${i + 1}`));
    const body = hasHeader ? table.slice(1) : table;
    setHeaders(head.map((h, i) => h || `col_${i + 1}`));
    setTable(body);
    setEmailCol(col);
    setFileName(name);
    pushLog(`Loaded ${body.length.toLocaleString()} rows · ${name} · email column “${head[col] || "email"}”`);
  }, []);

  const onFiles = useCallback(
    (files: FileList | null) => {
      const f = files?.[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => ingest(String(reader.result || ""), f.name);
      reader.readAsText(f);
    },
    [ingest],
  );

  /* ---------------- (re)build rows when the email column changes ---------------- */
  useEffect(() => {
    if (!table.length) return;
    const seen = new Map<string, number>();
    const next: Row[] = table.map((r, i) => {
      const email = (r[emailCol] ?? "").trim();
      const extra: Record<string, string> = {};
      headers.forEach((h, hi) => {
        if (hi !== emailCol) extra[h] = (r[hi] ?? "").trim();
      });
      return {
        id: i,
        email,
        extra,
        status: "unchecked",
        score: 0,
        provider: "",
        domain: "",
        local: "",
        reason: "Not checked yet",
        mx: null,
        disposable: false,
        role: false,
        typo: null,
        freeProvider: false,
        dup: false,
        cached: false,
        probed: false,
      };
    });
    table.forEach((r, i) => {
      const key = (r[emailCol] ?? "").trim().toLowerCase();
      const n = (seen.get(key) || 0) + 1;
      seen.set(key, n);
      if (n > 1) next[i].dup = true;
    });
    setRows(next);
    setStatuses(new Set());
    setPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, emailCol]);

  /* ---------------- run the check ---------------- */

  const run = useCallback(async () => {
    if (!rows.length || running) return;
    stopRef.current = false;
    setRunning(true);
    setDone(0);
    latestRef.current = rows;

    /* ---------------- optional Mode B: Worker + D1 API ---------------- */
    if (apiMode) {
      if (!validApiBase(apiBase)) {
        pushLog("API mode needs a valid http(s) Worker URL");
        setPhase("API URL invalid");
        setRunning(false);
        return;
      }
      try {
        setTotal(rows.length);
        setPhase("Submitting list to Sharmota API");
        pushLog(`Mode B — POST ${apiBase.replace(/\/+$/, "")}/api/verify`);
        const job = await startJob(apiBase, rows.map((r) => r.email).filter(Boolean));
        pushLog(`Job ${job.jobId} created · ${job.total.toLocaleString()} unique addresses`);

        let latest: Awaited<ReturnType<typeof getJob>> | null = null;
        while (!stopRef.current) {
          latest = await getJob(apiBase, job.jobId);
          const byEmail = new Map(latest.items.map((item) => [item.email.toLowerCase(), item]));
          const next = rows.map((row) => {
            const item = byEmail.get(row.email.toLowerCase());
            if (!item) return row;
            const syn = checkSyntax(row.email);
            const status = !syn.ok ? "invalid" : mapApiStatus(item.status);
            return {
              ...row,
              status,
              score: !syn.ok ? 0 : apiScore(item.status, item.smtp_code),
              provider: row.provider || FREE_PROVIDERS[item.domain] || item.domain,
              domain: item.domain,
              local: syn.local || "",
              reason: !syn.ok ? `Invalid syntax — ${item.reason}` : item.reason,
              probed: syn.ok && item.status !== "pending" && item.status !== "unknown",
              cached: item.source === "cache",
            };
          });
          setRows(next);
          latestRef.current = next;
          const pending = latest.counts.pending;
          setDone(Math.max(0, rows.length - pending));
          setPhase(
            pending
              ? `API queue · ${pending.toLocaleString()} pending`
              : "API queue complete",
          );
          if (!pending) break;
          await new Promise((res) => setTimeout(res, 2500));
        }

        const counts: Record<Status, number> = {
          deliverable: 0,
          risky_soft: 0,
          hard_bounce: 0,
          invalid: 0,
          unchecked: 0,
        };
        let sum = 0;
        latestRef.current.forEach((r) => {
          counts[r.status]++;
          sum += r.score;
        });
        publishHealth({
          file: fileName,
          total: rows.length,
          counts,
          dups: rows.filter((r) => r.dup).length,
          avgScore: rows.length ? Math.round(sum / rows.length) : 0,
        });
        setPhase(stopRef.current ? "Stopped" : "Complete");
        pushLog(
          stopRef.current
            ? "API polling stopped by user"
            : `API check complete · ${latest?.counts.valid || 0} valid · ${latest?.counts.soft_bounce || 0} soft · ${latest?.counts.hard_bounce || 0} hard`,
        );
      } catch (err) {
        setPhase("API error");
        pushLog(`API error — ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setRunning(false);
      }
      return;
    }

    const domains = [...new Set(rows.map((r) => r.email.split("@")[1] || "").filter(Boolean))];
    pushLog(`Stage 1 — resolving MX for ${domains.length} unique domain(s) (14-day cache)`);
    setTotal(domains.length);

    const cacheMap = new Map<string, { mx: string | null; note: string; state: string; cached: boolean }>();
    let resolved = 0;
    await pool(domains, 6, async (dom) => {
      const v = await lookupMx(dom);
      cacheMap.set(dom, v);
      resolved++;
      setPhase(`MX ${dom} → ${v.state}${v.cached ? " (cached)" : ""}`);
      setDone(resolved);
    });

    pushLog(`Stage 2 — syntax + provider + scoring on ${rows.length.toLocaleString()} rows`);
    setTotal(rows.length);
    setDone(0);
    // adaptive chunking: ~100 UI updates regardless of list size
    const chunk = Math.max(40, Math.ceil(rows.length / 100));
    for (let i = 0; i < rows.length; i += chunk) {
      if (stopRef.current) break;
      const slice = rows.slice(i, i + chunk);
      const next = [...rows];
      for (const row of slice) {
        const syn = checkSyntax(row.email);
        const dom = syn.domain || row.email.split("@")[1] || "";
        const mx: { mx: string | null; note: string; state: string; cached: boolean } =
          cacheMap.get(dom) ||
          (() => {
            const c = cachedMx(dom);
            return c ? { ...c, cached: true } : { mx: null, note: "Not probed", state: "fail", cached: false };
          })();
        const v = classify(syn, mx);
        next[row.id] = {
          ...row,
          status: v.status,
          score: v.score,
          provider: v.provider,
          domain: dom,
          local: syn.local || "",
          reason: v.reason,
          mx: mx.mx,
          disposable: v.disposable,
          role: v.role,
          typo: v.typo,
          freeProvider: v.freeProvider,
          probed: mx.state !== "fail" && syn.ok,
          cached: !!mx.cached,
        };
      }
      setRows(next);
      latestRef.current = next;
      setDone(Math.min(i + chunk, rows.length));
      await new Promise((res) => setTimeout(res, 0));
    }
    const counts: Record<Status, number> = {
      deliverable: 0,
      risky_soft: 0,
      hard_bounce: 0,
      invalid: 0,
      unchecked: 0,
    };
    let sum = 0;
    latestRef.current.forEach((r) => {
      counts[r.status]++;
      sum += r.score;
    });
    publishHealth({
      file: fileName,
      total: rows.length,
      counts,
      dups: rows.filter((r) => r.dup).length,
      avgScore: rows.length ? Math.round(sum / rows.length) : 0,
    });
    setPhase(stopRef.current ? "Stopped" : "Complete");
    pushLog(stopRef.current ? "Check aborted by user" : `Check complete · ${cacheSize()} domains cached for 14 days`);
    setRunning(false);
  }, [rows, running, apiMode, apiBase, fileName]);

  /* ---------------- stats + filtering ---------------- */

  const stats = useMemo(() => {
    const m: Record<Status, number> = {
      deliverable: 0,
      risky_soft: 0,
      hard_bounce: 0,
      invalid: 0,
      unchecked: 0,
    };
    for (const r of rows) m[r.status]++;
    return m;
  }, [rows]);

  const dups = useMemo(() => rows.filter((r) => r.dup).length, [rows]);

  const topDomains = useMemo(() => {
    const m = new Map<string, { n: number; bad: number }>();
    for (const r of rows) {
      if (!r.domain) continue;
      const e = m.get(r.domain) || { n: 0, bad: 0 };
      e.n++;
      if (r.status === "hard_bounce" || r.status === "invalid") e.bad++;
      m.set(r.domain, e);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 8);
  }, [rows]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let out = rows.filter((r) => {
      if (statuses.size && !statuses.has(r.status)) return false;
      if (provider === "__free" && !r.freeProvider) return false;
      if (provider === "__corporate" && r.freeProvider) return false;
      if (provider && r.provider !== provider) return false;
      if (domainHas && !r.domain.includes(domainHas.toLowerCase().trim())) return false;
      if (r.score < minScore) return false;
      if (dupOnly && !r.dup) return false;
      if (q) {
        const hay = [r.email, r.reason, r.provider, r.mx || "", ...Object.values(r.extra)]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    out = out.sort((a, b) => {
      const v =
        sortKey === "score"
          ? a.score - b.score
          : sortKey === "email"
            ? a.email.localeCompare(b.email)
            : STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status);
      return v * sortDir;
    });
    return out;
  }, [rows, statuses, provider, domainHas, minScore, query, dupOnly, sortKey, sortDir]);

  const providerOptions = useMemo(() => {
    const s = new Set<string>();
    rows.forEach((r) => r.provider && s.add(r.provider));
    return [...s].sort();
  }, [rows]);

  const toggleStatus = (s: Status) => {
    setStatuses((prev) => {
      const n = new Set(prev);
      if (n.has(s)) n.delete(s);
      else n.add(s);
      return n;
    });
    setPage(0);
  };

  /* ---------------- exports ---------------- */

  const exportRows = (list: Row[], withResults: boolean, emailsOnly: boolean, name: string) => {
    if (!list.length) return;
    if (emailsOnly) {
      download(name, toCsv([["email"], ...list.map((r) => [r.email])]));
      return;
    }
    const head = withResults ? [...headers, ...RESULT_COLS] : headers;
    const body = list.map((r) => {
      const base = headers.map((h) => (h === headers[emailCol] ? r.email : (r.extra[h] ?? "")));
      if (!withResults) return base;
      const flags = [
        r.disposable ? "disposable" : "",
        r.role ? "role" : "",
        r.freeProvider ? "free" : "",
        r.typo ? `typo→${r.typo}` : "",
        r.dup ? "duplicate" : "",
      ]
        .filter(Boolean)
        .join("|");
      return [
        ...base,
        STATUS_META[r.status].label,
        r.score,
        r.provider,
        r.mx || "",
        r.reason,
        flags,
        r.dup ? "yes" : "no",
      ];
    });
    download(name, toCsv([head, ...body]));
  };

  const preset = (kind: "valid" | "risky" | "hard") => {
    const list =
      kind === "valid"
        ? rows.filter((r) => r.status === "deliverable")
        : kind === "risky"
          ? rows.filter((r) => r.status === "risky_soft")
          : rows.filter((r) => r.status === "hard_bounce" || r.status === "invalid");
    exportRows(list, true, false, `sharmota_${kind}_${Date.now()}.csv`);
    pushLog(`Exported ${list.length} rows → ${kind} preset`);
  };

  const checkedCount = rows.filter((r) => r.probed).length;
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const view = filtered.slice(page * PAGE, page * PAGE + PAGE);

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pb-16 pt-5 sm:px-6">
      {/* ---------- ingest ---------- */}
      <Panel className="mb-4">
        <PanelHead left="CSV Manager" right={rows.length ? `${rows.length.toLocaleString()} rows loaded` : "Drop any .csv / .txt — works with 100k+ row lists"} tone="lagoon" />
        <div className="grid gap-3 p-3 lg:grid-cols-[1.1fr_1fr]">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDrag(true);
            }}
            onDragLeave={() => setDrag(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDrag(false);
              onFiles(e.dataTransfer.files);
            }}
            className={cn(
              "relative flex min-h-[132px] flex-col items-center justify-center gap-2 border border-dashed px-4 py-4 text-center transition-colors",
              drag ? "border-lagoon bg-lagoon/12" : "border-hair bg-inset-2 hover:border-lagoon/60",
            )}
          >
            <div className="flex items-center gap-2">
              <Kicker tone="flame" />
              <span className="font-display text-[15px] font-medium text-white">Drag &amp; drop your list</span>
              <Kicker tone="lagoon" />
            </div>
            <p className="max-w-[420px] text-[11px] leading-relaxed text-mist">
              Auto-detects the email column, keeps all your original columns, caches MX per domain and flags duplicate
              rows.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <Btn tone="lagoon" onClick={() => fileRef.current?.click()}>
                Choose file
              </Btn>
              <Btn onClick={() => setPasteOpen((v) => !v)}>Paste list</Btn>
              <Btn tone="flame" onClick={() => ingest(sampleCsv(), "sample_us_aol_dump_640.csv")}>
                Load sample list
              </Btn>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.txt,.tsv"
              className="hidden"
              onChange={(e) => onFiles(e.target.files)}
            />
            {rows.length > 0 && (
              <div className="mt-1 flex flex-wrap items-center justify-center gap-2 text-[10.5px] text-mist">
                <span className="text-lagoon">●</span>
                <span>{fileName}</span>
                <span className="text-mist/60">·</span>
                <span>email column</span>
                <select
                  value={emailCol}
                  onChange={(e) => setEmailCol(+e.target.value)}
                  className="border border-hair bg-inset px-1.5 py-0.5 text-[10.5px] text-chalk outline-none"
                  title="Remap which column is treated as the email address"
                >
                  {headers.map((h, i) => (
                    <option key={h + i} value={i}>
                      {h}
                    </option>
                  ))}
                </select>
                <span className="text-mist/60">· original columns kept</span>
              </div>
            )}
          </div>

          {pasteOpen && (
            <div className="flex flex-col gap-2">
              <Field label="Paste emails (one per line or comma separated)">
                <textarea
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                  rows={4}
                  placeholder="a@gmail.com, b@aol.com, c@northwind-logistics.com"
                  className={cn(inputCls, "font-mono text-[11px]")}
                />
              </Field>
              <Btn
                tone="flame"
                onClick={() => {
                  ingest(pasteText, "pasted.txt");
                  setPasteText("");
                  setPasteOpen(false);
                }}
              >
                Ingest pasted rows
              </Btn>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <div className="border border-hair bg-inset-2 px-2.5 py-2">
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-chalk">
                <input
                  type="checkbox"
                  checked={apiMode}
                  onChange={(e) => {
                    setApiMode(e.target.checked);
                    try {
                      if (e.target.checked) localStorage.setItem("sharmota.api.base", apiBase);
                      else localStorage.removeItem("sharmota.api.base");
                    } catch {
                      /* storage optional */
                    }
                  }}
                  className="accent-[#35b8c4]"
                />
                <span className="font-semibold">Mode B — use Cloudflare Worker + D1 API</span>
              </label>
              {apiMode && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input
                    value={apiBase}
                    onChange={(e) => {
                      setApiBase(e.target.value);
                      try {
                        localStorage.setItem("sharmota.api.base", e.target.value);
                      } catch {
                        /* storage optional */
                      }
                    }}
                    placeholder="https://sharmota-api.YOURACCOUNT.workers.dev"
                    className={cn(inputCls, "min-w-[220px] flex-1 font-mono text-[10.5px]")}
                  />
                  <Btn
                    tone="lagoon"
                    onClick={async () => {
                      if (!validApiBase(apiBase)) {
                        setApiStatus("invalid URL");
                        return;
                      }
                      setApiStatus("testing…");
                      try {
                        const h = await getHealth(apiBase);
                        setApiStatus(h.ok ? "connected" : "unexpected response");
                      } catch (err) {
                        setApiStatus(err instanceof Error ? err.message : "offline");
                      }
                    }}
                  >
                    Test API
                  </Btn>
                </div>
              )}
              <div className="mt-1 text-[9.5px] text-mist">
                {apiMode
                  ? `Server queue mode · ${apiStatus || "set VITE_API_BASE or paste a Worker URL"}`
                  : "Browser mode · no list data leaves this device"}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Btn tone="flame" onClick={run} disabled={!rows.length || running}>
                {running ? "Checking…" : "▶ Run check"}
              </Btn>
              <Btn tone="danger" onClick={() => (stopRef.current = true)} disabled={!running}>
                ■ Stop
              </Btn>
              <Btn
                onClick={() => {
                  clearMxCache();
                  pushLog("MX cache cleared");
                }}
                title="Clear the 14-day local DNS cache"
              >
                Clear cache ({cacheSize()})
              </Btn>
            </div>
            <div className="border border-hair bg-inset-2 px-3 py-2">
              <div className="mb-1 flex items-center justify-between text-[10.5px] text-mist">
                <span className="uppercase tracking-[0.14em]">{phase || "idle"}</span>
                <span className="tabnum">
                  {total
                    ? `${Math.round((done / Math.max(1, total)) * 100)}% · ${done.toLocaleString()}/${total.toLocaleString()}`
                    : "—"}
                </span>
              </div>
              <Bar pct={total ? (done / Math.max(1, total)) * 100 : 0} color="#35b8c4" />
              <div className="mt-1 text-[10px] text-mist">
                {apiMode
                  ? `${checkedCount.toLocaleString()} addresses returned by the server queue`
                  : `${checkedCount.toLocaleString()} addresses probed · ${cacheSize()} domains in 14-day cache`}
              </div>
            </div>
            <div className="max-h-[92px] overflow-y-auto border border-hair bg-black/25 px-2 py-1.5 font-mono text-[10px] leading-relaxed text-mist">
              {log.length === 0 && <div className="text-mist/60">waiting for a list…</div>}
              {log.map((l, i) => (
                <div key={i} className={i === 0 ? "text-chalk" : undefined}>
                  {l}
                </div>
              ))}
            </div>
          </div>
        </div>
      </Panel>

      {/* ---------- stat cards (clickable filters) ---------- */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        {STATUS_ORDER.map((s) => {
          const m = STATUS_META[s];
          const active = statuses.has(s);
          const pct = rows.length ? (stats[s] / rows.length) * 100 : 0;
          return (
            <button
              key={s}
              onClick={() => toggleStatus(s)}
              title={m.desc}
              className={cn(
                "border p-3 text-left transition-all",
                active ? "bg-white/8" : "bg-panel/70 hover:bg-panel",
              )}
              style={{ borderColor: active ? m.color : "rgba(214,233,238,0.28)" }}
            >
              <div className="flex items-center gap-2">
                <span className="h-3 w-3" style={{ background: m.color }} />
                <span className="flex-1 truncate text-[10px] font-semibold uppercase tracking-[0.12em] text-mist">
                  {m.label}
                </span>
              </div>
              <div className="mt-1.5 font-display text-[24px] leading-none font-semibold tabnum" style={{ color: m.color }}>
                {stats[s].toLocaleString()}
              </div>
              <div className="mt-2">
                <Bar pct={pct} color={m.color} h={4} />
              </div>
              <div className="mt-1 text-[9.5px] text-mist">{pct.toFixed(1)}% of list</div>
            </button>
          );
        })}
      </div>

      {/* ---------- filter rail ---------- */}
      <Panel className="mb-4">
        <PanelHead left="Filter by criteria" right={`${filtered.length.toLocaleString()} of ${rows.length.toLocaleString()} rows match`} tone="flame" />
        <div className="grid gap-3 p-3 md:grid-cols-2 xl:grid-cols-4">
          <Field label="Search any column">
            <input value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} placeholder="name, company, reason…" className={inputCls} />
          </Field>
          <Field label="Provider">
            <select value={provider} onChange={(e) => { setProvider(e.target.value); setPage(0); }} className={inputCls}>
              <option value="">All providers</option>
              <option value="__free">Free mailboxes only</option>
              <option value="__corporate">Corporate domains only</option>
              {providerOptions.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </Field>
          <Field label="Domain contains">
            <input value={domainHas} onChange={(e) => { setDomainHas(e.target.value); setPage(0); }} placeholder="aol.com" className={inputCls} />
          </Field>
          <Field label={`Minimum score — ${minScore}`}>
            <input
              type="range"
              min={0}
              max={100}
              value={minScore}
              onChange={(e) => { setMinScore(+e.target.value); setPage(0); }}
              className="mt-2 w-full accent-[#35b8c4]"
            />
          </Field>
          <div className="flex flex-wrap items-end gap-2 md:col-span-2 xl:col-span-4">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-mist">Quick</span>
            <Chip active={statuses.size === 1 && statuses.has("deliverable")} onClick={() => setStatuses(new Set(["deliverable"]))} color="#4fd693">
              Valid only
            </Chip>
            <Chip active={statuses.size === 1 && statuses.has("risky_soft")} onClick={() => setStatuses(new Set(["risky_soft"]))} color="#f0b429">
              Risky only
            </Chip>
            <Chip active={statuses.size === 2 && statuses.has("hard_bounce")} onClick={() => setStatuses(new Set(["hard_bounce", "invalid"]))} color="#e8552d">
              Hard bounces only
            </Chip>
            <Chip active={dupOnly} onClick={() => { setDupOnly(!dupOnly); setPage(0); }}>
              Duplicates only ({dups})
            </Chip>
            <Chip active={statuses.size === 0} onClick={() => { setStatuses(new Set()); setMinScore(0); setProvider(""); setDomainHas(""); setQuery(""); setDupOnly(false); }}>
              Reset filters
            </Chip>
          </div>
        </div>
      </Panel>

      {/* ---------- table ---------- */}
      <Panel className="mb-4">
        <PanelHead left="Results" right={topDomains.length ? `Top domain: ${topDomains[0][0]} (${topDomains[0][1].n})` : "no data"} tone="lagoon" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-[11.5px]">
            <thead>
              <tr className="bg-inset text-[10px] uppercase tracking-[0.1em] text-mist">
                <th
                  className="cursor-pointer border-b border-r border-hair px-3 py-2 text-left hover:text-chalk"
                  onClick={() => { setSortKey("email"); setSortDir(sortKey === "email" ? (-sortDir as 1 | -1) : 1); }}
                >
                  Email {sortKey === "email" ? (sortDir > 0 ? "▲" : "▼") : ""}
                </th>
                {headers
                  .filter((h) => h !== headers[emailCol])
                  .slice(0, 3)
                  .map((h) => (
                    <th key={h} className="border-b border-r border-hair px-3 py-2 text-left font-medium">{h}</th>
                  ))}
                <th className="border-b border-r border-hair px-3 py-2 text-left">Status</th>
                <th
                  className="cursor-pointer border-b border-r border-hair px-3 py-2 text-right hover:text-chalk"
                  onClick={() => { setSortKey("score"); setSortDir(sortKey === "score" ? (-sortDir as 1 | -1) : 1); }}
                >
                  Score {sortKey === "score" ? (sortDir > 0 ? "▲" : "▼") : ""}
                </th>
                <th className="border-b border-r border-hair px-3 py-2 text-left">Provider / MX</th>
                <th className="border-b border-hair px-3 py-2 text-left">Reason</th>
              </tr>
            </thead>
            <tbody>
              {view.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-mist">
                    {rows.length ? "No rows match these filters." : "Load a list, then hit ▶ Run check."}
                  </td>
                </tr>
              )}
              {view.map((r) => (
                <tr key={r.id} className="border-b border-hair/60 transition-colors hover:bg-lagoon/8">
                  <td className="border-r border-hair/60 px-3 py-1.5">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-chalk">{r.email || <span className="text-flame">(empty)</span>}</span>
                      {r.dup && (
                        <span className="border border-amberish/50 bg-amberish/15 px-1 text-[8.5px] font-semibold uppercase text-amberish">
                          dup
                        </span>
                      )}
                    </div>
                  </td>
                  {headers
                    .filter((h) => h !== headers[emailCol])
                    .slice(0, 3)
                    .map((h) => (
                      <td key={h} className="max-w-[130px] truncate border-r border-hair/60 px-3 py-1.5 text-mist">
                        {r.extra[h]}
                      </td>
                    ))}
                  <td className="border-r border-hair/60 px-3 py-1.5">
                    <StatusPill status={r.status} small />
                  </td>
                  <td className="border-r border-hair/60 px-3 py-1.5 text-right">
                    <span
                      className="font-display font-semibold tabnum"
                      style={{
                        color: r.score >= 90 ? "#4fd693" : r.score >= 60 ? "#f0b429" : "#e8552d",
                      }}
                    >
                      {r.probed ? r.score : "—"}
                    </span>
                  </td>
                  <td className="border-r border-hair/60 px-3 py-1.5">
                    <div className="text-chalk">{r.provider || "—"}</div>
                    <div className="truncate font-mono text-[9.5px] text-mist" title={r.mx || ""}>
                      {r.mx ? r.mx : r.cached ? "cached" : "no mx"}
                      {r.cached ? " ·14d cache" : ""}
                    </div>
                  </td>
                  <td className="px-3 py-1.5 text-mist">
                    <div className="max-w-[300px] truncate" title={r.reason}>{r.reason}</div>
                    <div className="flex gap-1 pt-0.5 text-[8.5px] font-semibold uppercase">
                      {r.disposable && <span className="text-flame">disposable</span>}
                      {r.role && <span className="text-amberish">role</span>}
                      {r.typo && <span className="text-lagoon">typo→{r.typo}</span>}
                      {r.freeProvider && !r.disposable && !r.role && <span className="text-mint">free</span>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* pager + export */}
        <div className="flex flex-wrap items-center gap-2 border-t border-hair bg-inset-2 px-3 py-2">
          <div className="flex items-center gap-1">
            <Btn onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0}>‹</Btn>
            <span className="px-2 text-[11px] tabnum text-mist">
              page {page + 1}/{pages}
            </span>
            <Btn onClick={() => setPage(Math.min(pages - 1, page + 1))} disabled={page >= pages - 1}>›</Btn>
          </div>
          <div className="mx-2 h-4 w-px bg-hair" />
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-mist">Export</span>
          <Btn tone="flame" onClick={() => exportRows(filtered, true, false, `sharmota_filtered_${Date.now()}.csv`)} disabled={!filtered.length}>
            Filtered + results
          </Btn>
          <Btn onClick={() => exportRows(filtered, false, false, `sharmota_original_cols_${Date.now()}.csv`)} disabled={!filtered.length}>
            Original columns
          </Btn>
          <Btn tone="lagoon" onClick={() => exportRows(filtered, false, true, `sharmota_emails_only_${Date.now()}.txt`)} disabled={!filtered.length}>
            Emails only
          </Btn>
          <Btn onClick={() => preset("valid")} disabled={!stats.deliverable}>Valid only</Btn>
          <Btn onClick={() => preset("risky")} disabled={!stats.risky_soft}>Risky only</Btn>
          <Btn onClick={() => preset("hard")} disabled={!(stats.hard_bounce + stats.invalid)}>Hard bounces</Btn>
          <Btn
            onClick={() => {
              navigator.clipboard
                ?.writeText(filtered.map((r) => r.email).join("\n"))
                .then(() => pushLog(`Copied ${filtered.length.toLocaleString()} emails to clipboard`))
                .catch(() => pushLog("Clipboard blocked by the browser"));
            }}
            disabled={!filtered.length}
          >
            Copy emails
          </Btn>
          <span className="ml-auto text-[10px] text-mist">
            {checkedCount.toLocaleString()} probed · {filtered.length.toLocaleString()} selected
          </span>
        </div>
      </Panel>

      {/* ---------- top domains ---------- */}
      <Panel>
        <PanelHead left="Top domains" right="click a domain to filter" tone="flame" />
        <div className="grid gap-px bg-hair sm:grid-cols-2 xl:grid-cols-4">
          {topDomains.length === 0 && <div className="bg-inset-2 px-3 py-6 text-center text-[11px] text-mist">no data yet</div>}
          {topDomains.map(([dom, s]) => {
            const known = !!FREE_PROVIDERS[dom];
            const badPct = (s.bad / s.n) * 100;
            return (
              <button
                key={dom}
                onClick={() => { setDomainHas(dom); setPage(0); }}
                className="bg-inset-2 px-3 py-2.5 text-left transition-colors hover:bg-lagoon/12"
              >
                <div className="flex items-center justify-between">
                  <span className="truncate text-[12px] text-chalk">{dom}</span>
                  <span className={cn("text-[9px] font-semibold uppercase", known ? "text-lagoon" : "text-mist")}>
                    {known ? "free" : "corporate"}
                  </span>
                </div>
                <div className="mt-1 flex items-baseline gap-2 text-[10px] text-mist">
                  <span className="tabnum text-chalk">{s.n.toLocaleString()}</span> rows
                  <span className="tabnum" style={{ color: badPct > 5 ? "#e8552d" : "#4fd693" }}>
                    {badPct.toFixed(1)}% dead
                  </span>
                </div>
                <div className="mt-1.5">
                  <Bar pct={100 - badPct} color={badPct > 5 ? "#e8552d" : "#4fd693"} h={3} />
                </div>
              </button>
            );
          })}
        </div>
      </Panel>
    </div>
  );
}
