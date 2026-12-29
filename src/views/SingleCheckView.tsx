import { useState } from "react";
import { cachedMx, checkSyntax, classify, lookupMx } from "../lib/checker";
import { decode } from "../lib/decoder";
import { STATUS_META } from "../lib/types";
import { Btn, Field, Kicker, Panel, PanelHead, StatusPill, inputCls } from "../components/ui";
import { cn } from "../utils/cn";

const PRESETS = [
  "550 5.1.1 The email account that you tried to reach does not exist",
  "421 4.7.0 Try again later, try again later [gauss23.mx.aol.com]",
  "552 5.2.2 The email account that you tried to reach is over quota",
  "554 5.2.1 [RL01] Delivery not authorized, message refused",
  "421 4.7.1 [DL300] Too many connections from this IP",
  "550 5.7.1 Message rejected due to DMARC policy",
];

export default function SingleCheckView() {
  const [email, setEmail] = useState("sharmuta@aol.com");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<null | Awaited<ReturnType<typeof checkOne>>>(null);
  const [history, setHistory] = useState<{ email: string; status: string; score: number }[]>([]);

  const [code, setCode] = useState("550-5.1.1");
  const decoded = decode(code);

  const go = async () => {
    if (!email.trim()) return;
    setBusy(true);
    const out = await checkOne(email);
    setRes(out);
    setHistory((h) => [{ email: email.trim().toLowerCase(), status: out.v.status, score: out.v.score }, ...h].slice(0, 8));
    setBusy(false);
  };

  const m = res ? STATUS_META[res.v.status] : null;

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pb-16 pt-5 sm:px-6">
      <div className="mb-4 flex items-start gap-2">
        <div className="mt-1 flex flex-col gap-[3px]">
          <span className="h-2 w-2 bg-lagoon" />
          <span className="h-2 w-2 bg-flame" />
          <span className="h-2 w-2 bg-lagoon/70" />
        </div>
        <div>
          <h1 className="font-display text-[26px] leading-tight font-medium text-white sm:text-[30px]">
            Single Check &amp; Bounce-Code Decoder
          </h1>
          <p className="mt-1 max-w-[900px] text-[11.5px] leading-relaxed text-mist">
            One address, full breakdown: syntax, live MX over DNS-over-HTTPS, provider fingerprint, disposable &amp;
            role flags, typo repair and a 0–100 score. Gmail/AOL 4xx replies are always recorded as{" "}
            <span className="text-amberish">soft bounce</span> — never guessed as hard.
          </p>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        {/* -------- single check -------- */}
        <Panel>
          <PanelHead left="Single check" right="syntax · MX · provider · score" tone="lagoon" />
          <div className="p-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[240px] flex-1">
                <Field label="Email address">
                  <input
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && go()}
                    className={cn(inputCls, "font-mono")}
                    placeholder="name@domain.com"
                  />
                </Field>
              </div>
              <Btn tone="flame" onClick={go} disabled={busy}>
                {busy ? "Probing…" : "Check address"}
              </Btn>
            </div>

            {!res && (
              <div className="mt-3 border border-hair bg-inset-2 px-3 py-6 text-center text-[11px] text-mist">
                Enter an address and press <span className="text-chalk">Check address</span> — the MX lookup hits real
                DNS (Google / Cloudflare DoH) and the result is cached locally for 14 days.
              </div>
            )}

            {res && m && (
              <div className="mt-3 space-y-3">
                <div className="flex flex-wrap items-center gap-3 border border-hair bg-inset px-3 py-2.5">
                  <Kicker tone={res.v.status === "deliverable" ? "mint" : "flame"} />
                  <span className="font-mono text-[13px] text-chalk">{res.email}</span>
                  <StatusPill status={res.v.status} />
                  <span className="ml-auto font-display text-[22px] font-semibold tabnum" style={{ color: m.color }}>
                    {res.v.score}
                    <span className="text-[11px] text-mist">/100</span>
                  </span>
                </div>

                <div className="grid gap-px bg-hair sm:grid-cols-2">
                  <Fact k="Syntax" v={res.syn.ok ? "valid" : `invalid — ${res.syn.reason}`} good={res.syn.ok} />
                  <Fact k="Local part" v={res.syn.local || "—"} good={!!res.syn.local} />
                  <Fact k="Domain" v={res.syn.domain || "—"} good={!!res.syn.domain} />
                  <Fact k="Provider" v={res.v.provider} good={res.v.freeProvider} />
                  <Fact
                    k="MX record"
                    v={res.mx.mx || (res.mx.state === "nxdomain" ? "none (NXDOMAIN)" : "none")}
                    good={!!res.mx.mx}
                    mono
                  />
                  <Fact k="DNS state" v={res.mx.note} good={res.mx.state === "ok"} />
                  <Fact k="Disposable" v={res.v.disposable ? "yes" : "no"} good={!res.v.disposable} />
                  <Fact k="Role-based" v={res.v.role ? "yes" : "no"} good={!res.v.role} />
                  <Fact
                    k="Typo"
                    v={res.v.typo ? `did you mean ${res.v.typo}?` : "none detected"}
                    good={!res.v.typo}
                  />
                  <Fact k="Cached" v={res.mx.cached ? "14-day local cache" : "fresh lookup"} good={res.mx.cached} />
                </div>

                <div className="border border-hair bg-inset-2 px-3 py-2 text-[11px]">
                  <span className="text-mist">Verdict: </span>
                  <span style={{ color: m.color }}>{m.label}</span>
                  <span className="text-mist"> — {res.v.reason}</span>
                </div>
              </div>
            )}

            {history.length > 0 && (
              <div className="mt-3">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-mist">History</div>
                <div className="flex flex-wrap gap-1.5">
                  {history.map((h, i) => (
                    <button
                      key={i}
                      onClick={() => setEmail(h.email)}
                      className="border border-hair bg-inset px-2 py-1 font-mono text-[10px] text-mist hover:text-chalk"
                    >
                      {h.email} <span className="tabnum">·{h.score}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Panel>

        {/* -------- decoder -------- */}
        <Panel>
          <PanelHead left="Bounce code decoder" right="Gmail · AOL · Yahoo · generic SMTP" tone="flame" />
          <div className="p-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="min-w-[200px] flex-1">
                <Field label="SMTP response">
                  <input
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    className={cn(inputCls, "font-mono")}
                    placeholder="550-5.1.1 …"
                  />
                </Field>
              </div>
              <Btn tone="lagoon" onClick={() => setCode("")}>Clear</Btn>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {PRESETS.map((p) => (
                <button
                  key={p}
                  onClick={() => setCode(p)}
                  title={p}
                  className="border border-hair bg-inset px-2 py-1 font-mono text-[9.5px] text-mist hover:text-chalk"
                >
                  {p.slice(0, 22)}…
                </button>
              ))}
            </div>

            <div className="mt-3 space-y-2">
              {decoded.map((d, i) => (
                <div key={i} className="border border-hair bg-inset-2 p-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="px-1.5 py-[2px] font-mono text-[10px] font-semibold"
                      style={{
                        background:
                          d.class === "hard"
                            ? "#e8552d22"
                            : d.class === "soft"
                              ? "#f0b42922"
                              : d.class === "block"
                                ? "#e8552d33"
                                : "#8ba7b022",
                        color:
                          d.class === "hard"
                            ? "#e8552d"
                            : d.class === "soft"
                              ? "#f0b429"
                              : d.class === "block"
                                ? "#ff8a66"
                                : "#8ba7b0",
                        border: "1px solid rgba(214,233,238,0.25)",
                      }}
                    >
                      {d.code}
                    </span>
                    <span className="text-[11.5px] font-semibold text-chalk">{d.title}</span>
                    <span className="ml-auto text-[9.5px] uppercase tracking-[0.14em] text-mist">{d.class}</span>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-mist">{d.detail}</p>
                  <p className="mt-1.5 text-[11px] leading-relaxed">
                    <span className="text-lagoon">▶ </span>
                    <span className="text-chalk">{d.advice}</span>
                  </p>
                  <div className="mt-1.5 text-[9.5px] uppercase tracking-[0.14em] text-mist">source: {d.source}</div>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

async function checkOne(raw: string) {
  const syn = checkSyntax(raw);
  const domain = syn.domain || raw.split("@")[1] || "";
  let mx = cachedMx(domain);
  const cached = !!mx;
  if (!mx) {
    const v = await lookupMx(domain);
    mx = { mx: v.mx, note: v.note, state: v.state };
  }
  const v = classify(syn, mx);
  return {
    email: raw.trim().toLowerCase(),
    syn,
    mx: { mx: mx.mx, note: mx.note, state: mx.state, cached },
    v,
  };
}

function Fact({ k, v, good, mono }: { k: string; v: string; good?: boolean; mono?: boolean }) {
  return (
    <div className="bg-inset-2 px-3 py-2">
      <div className="text-[9.5px] uppercase tracking-[0.14em] text-mist">{k}</div>
      <div className={cn("mt-0.5 break-words text-[11.5px]", mono && "font-mono")} style={{ color: good ? "#e8f2f5" : "#f0b429" }}>
        {v}
      </div>
    </div>
  );
}
