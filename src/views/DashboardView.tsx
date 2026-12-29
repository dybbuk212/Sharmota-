import { useEffect, useMemo, useState } from "react";
import { buildDashboard } from "../lib/dashboard";
import { LineChart, Bar } from "../components/charts";
import { Btn, Delta, Kicker, Panel, PanelHead } from "../components/ui";
import { useHealth } from "../lib/store";
import { STATUS_META, STATUS_ORDER } from "../lib/types";
import { cn } from "../utils/cn";

const RANGES = [15, 21, 30] as const;

export default function DashboardView({ onJump }: { onJump: (tab: string) => void }) {
  const [range, setRange] = useState<(typeof RANGES)[number]>(15);
  const d = useMemo(() => buildDashboard(range), [range]);
  const [live, setLive] = useState(true);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setTick((t) => t + 1), 2200);
    return () => clearInterval(id);
  }, [live]);


  const data = useMemo(() => {
    if (!live) return d;
    const j = (v: number, amp: number) => v + Math.sin(tick + v) * amp;
    return {
      ...d,
      subs: d.subs.map((p, i) => ({ ...p, value: Math.round(j(p.value, i === d.subs.length - 1 ? 6 : 3)) })),
      cards: d.cards.map((c) => ({
        ...c,
        seriesA: c.seriesA.map((v, i) => (i === c.seriesA.length - 1 ? +(v + Math.sin(tick / 2) * v * 0.04).toFixed(2) : v)),
        seriesB: c.seriesB.map((v, i) => (i === c.seriesB.length - 1 ? +(v + Math.cos(tick / 3) * v * 0.05).toFixed(2) : v)),
      })),
    };
  }, [d, live, tick]);

  const sentTotal = d.campaigns.reduce((a, c) => a + c.sent, 0);
  const bounceTotal = d.campaigns.reduce((a, c) => a + c.bounces, 0);
  const hardPct = (bounceTotal / sentTotal) * 100;

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-16 pt-5 sm:px-6">
      {/* ---------- slide title block ---------- */}
      <div className="mb-4 flex items-start gap-2">
        <div className="mt-1 flex flex-col gap-[3px]">
          <span className="h-2 w-2 bg-lagoon" />
          <span className="h-2 w-2 bg-flame" />
          <span className="h-2 w-2 bg-lagoon/70" />
        </div>
        <div className="flex-1">
          <h1 className="font-display text-[26px] leading-tight font-medium text-white sm:text-[34px]">
            Email Marketing Dashboard Illustrating Campaign Performance Results
          </h1>
          <p className="mt-1.5 max-w-[980px] text-[11.5px] leading-relaxed text-mist">
            Mentioned slide displays email campaign performance dashboard which can be used by marketers to track
            performance of their marketing campaigns. Marketers can track metrics such as total subscribers growth,
            overall bounce rate, unsubscribe rate, open rate, click rate etc. — fed live by the Sharmota hard / soft
            bounce checker.
          </p>
        </div>
      </div>

      {/* ---------- toolbar ---------- */}
      <div className="mb-3 flex flex-wrap items-center gap-2 border border-hair bg-panel/60 px-3 py-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-mist">Range</span>
        {RANGES.map((r) => (
          <button
            key={r}
            onClick={() => setRange(r)}
            className={cn(
              "border px-2.5 py-1 text-[11px] font-semibold transition-colors",
              range === r
                ? "border-lagoon bg-lagoon text-[#06222a]"
                : "border-hair text-mist hover:text-chalk",
            )}
          >
            {r} days
          </button>
        ))}
        <div className="mx-2 h-4 w-px bg-hair" />
        <Btn tone={live ? "lagoon" : "ghost"} onClick={() => setLive((v) => !v)}>
          <span className={cn("h-1.5 w-1.5 rounded-full", live ? "bg-mint pulseline" : "bg-mist")} />
          {live ? "LIVE FEED" : "PAUSED"}
        </Btn>
        <Btn tone="ghost" onClick={() => setTick((t) => t + 1)}>
          ⟳ Refresh
        </Btn>
        <div className="ml-auto flex items-center gap-2">
          <Btn tone="flame" onClick={() => onJump("checker")}>
            Run bounce check →
          </Btn>
        </div>
      </div>

      {/* ---------- top row: subscribers + recently sent ---------- */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <Panel>
          <PanelHead left="Email Marketing" right="List Health" tone="flame" />
          <div className="p-3">
            <div className="border border-hair bg-inset px-3 py-2.5">
              <div className="flex items-center gap-3">
                <Kicker tone="flame" />
                <span className="flex-1 text-center text-[12px] tracking-wide text-mist">Subscribers</span>
                <Kicker tone="flame" className="opacity-0" />
              </div>
              <div className="mt-2 flex flex-wrap items-baseline justify-center gap-x-3 gap-y-1">
                <span className="font-display text-[26px] leading-none font-semibold text-white tabnum">
                  {data.total.toLocaleString()}
                </span>
                <span className="text-[11px] text-mist">
                  Day: <Delta v={data.dayDelta} suffix="" /> · Week: <Delta v={data.weekDelta} suffix="" />
                </span>
              </div>
            </div>

            <div className="mt-3">
              <LineChart
                labels={data.subs.map((s) => s.label)}
                series={[{ color: "#e8f2f5", data: data.subs.map((s) => s.value), area: true }]}
                height={235}
                yLabel="Total Subscribers"
                xLabel="Month"
                yTicks={4}
                dotSize={3}
                lineWidth={1.8}
                fmt={(v) => v.toLocaleString()}
              />
            </div>
          </div>
        </Panel>

        <Panel>
          <PanelHead left="Email Marketing" right="Recently Sent Emails" tone="lagoon" />
          <div className="overflow-hidden">
            <table className="w-full border-collapse text-[11.5px]">
              <thead>
                <tr className="bg-inset text-mist">
                  <th className="w-[26%] border-b border-r border-hair px-3 py-2 text-left font-medium">Campaign</th>
                  {["Sent", "Opens", "Clicks", "Bounces", "Unsubs"].map((h, i) => (
                    <th
                      key={h}
                      className={cn(
                        "border-b border-hair px-2 py-2 text-center font-medium",
                        i < 4 && "border-r",
                      )}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.campaigns.map((c, i) => {
                  const pct = (v: number) => `${((v / c.sent) * 100).toFixed(1)}%`;
                  const hard = i === 3;
                  return (
                    <tr
                      key={i}
                      className={cn(
                        "transition-colors hover:bg-lagoon/10",
                        hard && "bg-flame/8",
                      )}
                    >
                      <td className="border-b border-r border-hair px-3 py-1.5 text-chalk">{c.name}</td>
                      <Cell v={c.sent.toLocaleString()} />
                      <Cell v={c.opens.toLocaleString()} sub={pct(c.opens)} tone="#4fd693" />
                      <Cell v={c.clicks.toLocaleString()} sub={pct(c.clicks)} tone="#35b8c4" />
                      <Cell v={c.bounces.toLocaleString()} sub={pct(c.bounces)} tone="#e8552d" />
                      <Cell v={c.unsubs.toLocaleString()} sub={pct(c.unsubs)} tone="#f0b429" />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-2 gap-px bg-hair sm:grid-cols-4">
            <MiniStat label="Campaigns" value={String(d.campaigns.length)} tone="#35b8c4" />
            <MiniStat label="Volume" value={sentTotal.toLocaleString()} tone="#e8552d" />
            <MiniStat label="Bounce" value={`${hardPct.toFixed(2)}%`} tone="#e8552d" />
            <MiniStat
              label="Clean rate"
              value={`${(100 - hardPct).toFixed(1)}%`}
              tone="#4fd693"
            />
          </div>
        </Panel>
      </div>

      {/* ---------- live list health from the checker run ---------- */}
      <HealthPanel onJump={onJump} />

      {/* ---------- rate cards ---------- */}
      <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {data.cards.map((c) => (
          <Panel key={c.id}>
            <div className="flex items-center gap-2 border-b border-hair bg-inset px-3 py-2">
              <Kicker tone={c.tone} />
              <span className="flex-1 text-center text-[11.5px] tracking-wide text-mist">{c.label}</span>
              <Kicker tone={c.tone} className="opacity-0" />
            </div>
            <div className="px-3 pt-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                <span className="font-display text-[22px] leading-none font-semibold text-white tabnum">
                  {c.value}
                  {c.unit}
                </span>
                <span className="text-[10.5px] text-mist">
                  Day <Delta v={c.day} /> · Week <Delta v={c.week} />
                </span>
              </div>
            </div>
            <div className="px-1 pb-1">
              <LineChart
                labels={c.labels}
                series={[
                  { color: "#e8552d", data: c.seriesA, name: "current" },
                  { color: "#35b8c4", data: c.seriesB, name: "baseline" },
                ]}
                height={150}
                yLabel="Percentage"
                xLabel="Month"
                yTicks={3}
                fmt={(v) => `${v}%`}
                dotSize={3}
              />
            </div>
          </Panel>
        ))}
      </div>
    </div>
  );
}

function Cell({ v, sub, tone }: { v: string; sub?: string; tone?: string }) {
  return (
    <td className="border-b border-hair px-2 py-1.5 text-center align-middle">
      <div className="text-chalk tabnum">{v}</div>
      {sub && (
        <div className="text-[9.5px] tabnum" style={{ color: tone }}>
          {sub}
        </div>
      )}
    </td>
  );
}

function HealthPanel({ onJump }: { onJump: (tab: string) => void }) {
  const h = useHealth();
  const ran = h.total > 0;
  const clean = ran ? (h.counts.deliverable / h.total) * 100 : 0;
  const dead = ran ? ((h.counts.hard_bounce + h.counts.invalid) / h.total) * 100 : 0;

  return (
    <Panel className="mt-4">
      <PanelHead
        left="List Health"
        right={ran ? `${h.file} · ${h.total.toLocaleString()} rows · avg score ${h.avgScore}` : "no CSV run yet — the checker feeds this panel"}
        tone="lagoon"
      />
      {!ran ? (
        <div className="flex flex-col items-center gap-2 px-4 py-7 text-center">
          <div className="flex items-center gap-2">
            <Kicker tone="flame" />
            <span className="font-display text-[15px] text-white">Upload a list to measure your true deliverable rate</span>
            <Kicker tone="lagoon" />
          </div>
          <p className="max-w-[620px] text-[11px] leading-relaxed text-mist">
            Sharmota pre-filters syntax, provider, typos, disposable and role mailboxes in the browser, resolves live MX
            over DNS-over-HTTPS and records every 4xx as a soft bounce — then feeds the results straight into this
            dashboard.
          </p>
          <Btn tone="flame" className="mt-1" onClick={() => onJump("checker")}>
            Open the bounce checker →
          </Btn>
        </div>
      ) : (
        <div className="grid gap-px bg-hair md:grid-cols-[1.25fr_1fr]">
          <div className="grid gap-px bg-hair sm:grid-cols-2">
            <Big label="Deliverable" value={h.counts.deliverable.toLocaleString()} tone="#4fd693" />
            <Big label="Risky / soft" value={h.counts.risky_soft.toLocaleString()} tone="#f0b429" />
            <Big label="Hard bounces" value={h.counts.hard_bounce.toLocaleString()} tone="#e8552d" />
            <Big label="Invalid syntax" value={h.counts.invalid.toLocaleString()} tone="#ff8a66" />
          </div>
          <div className="bg-inset-2 px-3.5 py-3">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-mist">Status split</div>
            <div className="mt-2 space-y-2">
              {STATUS_ORDER.map((s) => {
                const m = STATUS_META[s];
                const pct = h.total ? (h.counts[s] / h.total) * 100 : 0;
                return (
                  <div key={s}>
                    <div className="flex items-baseline justify-between text-[10.5px]">
                      <span className="text-chalk">{m.label}</span>
                      <span className="tabnum text-mist">
                        {h.counts[s].toLocaleString()} · {pct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="mt-1">
                      <Bar pct={pct} color={m.color} h={5} />
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3 border-t border-hair pt-2.5">
              <div>
                <div className="text-[9.5px] uppercase tracking-[0.14em] text-mist">Clean rate after check</div>
                <div className="font-display text-[20px] font-semibold text-mint tabnum">{clean.toFixed(1)}%</div>
              </div>
              <div>
                <div className="text-[9.5px] uppercase tracking-[0.14em] text-mist">Dead / invalid</div>
                <div className="font-display text-[20px] font-semibold text-flame tabnum">{dead.toFixed(1)}%</div>
              </div>
            </div>
            <div className="mt-2 text-[10px] text-mist">
              {h.dups > 0 && (
                <>
                  <span className="text-amberish">{h.dups.toLocaleString()} duplicate rows</span> flagged ·{" "}
                </>
              )}
              run again any time — cached domains cost 0 probes.
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}

function Big({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="bg-inset-2 px-3 py-2.5">
      <div className="text-[9.5px] uppercase tracking-[0.14em] text-mist">{label}</div>
      <div className="font-display text-[24px] leading-tight font-semibold tabnum" style={{ color: tone }}>
        {value}
      </div>
    </div>
  );
}

function MiniStat({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="bg-inset-2 px-3 py-2">
      <div className="text-[9.5px] uppercase tracking-[0.14em] text-mist">{label}</div>
      <div className="font-display text-[16px] font-semibold tabnum" style={{ color: tone }}>
        {value}
      </div>
    </div>
  );
}
