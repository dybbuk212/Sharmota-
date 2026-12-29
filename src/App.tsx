import { useEffect, useState } from "react";
import DashboardView from "./views/DashboardView";
import CheckerView from "./views/CheckerView";
import SingleCheckView from "./views/SingleCheckView";
import { cn } from "./utils/cn";
import { cacheSize } from "./lib/checker";

const TABS = [
  { id: "dashboard", label: "Dashboard", tone: "flame" },
  { id: "checker", label: "Bounce Checker", tone: "lagoon" },
  { id: "single", label: "Single Check / Decoder", tone: "flame" },
] as const;

export default function App() {
  const [tab, setTab] = useState<string>("dashboard");
  const [cache, setCache] = useState(0);
  const [top, setTop] = useState(false);

  useEffect(() => {
    const id = setInterval(() => setCache(cacheSize()), 1200);
    const onScroll = () => setTop(window.scrollY > 300);
    window.addEventListener("scroll", onScroll);
    return () => {
      clearInterval(id);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <div className="min-h-screen">
      {/* ---------------- brand / nav strip ---------------- */}
      <header className="sticky top-0 z-40 border-b border-hair bg-abyss/92 backdrop-blur">
        <div className="mx-auto flex w-full max-w-[1240px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex flex-col gap-[3px]">
              <span className="h-2.5 w-2.5 bg-lagoon" />
              <span className="h-2.5 w-2.5 bg-flame" />
              <span className="h-2.5 w-2.5 bg-lagoon/60" />
            </div>
            <div className="leading-none">
              <div className="font-display text-[19px] font-semibold tracking-[0.02em] text-white">SHARMOTA</div>
              <div className="mt-1 text-[9.5px] uppercase tracking-[0.18em] text-mist">
                Gmail &amp; AOL hard / soft bounce checker
              </div>
            </div>
          </div>

          <nav className="ml-auto flex flex-wrap items-center gap-1.5">
            {TABS.map((t) => {
              const active = tab === t.id;
              const bg = t.tone === "flame" ? "bg-flame" : "bg-lagoon";
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "border px-3 py-1.5 text-[11.5px] font-semibold tracking-wide transition-all",
                    active
                      ? `${bg} border-transparent text-white`
                      : "border-hair bg-white/4 text-mist hover:text-chalk",
                  )}
                >
                  {t.label}
                </button>
              );
            })}
          </nav>

          <div className="hidden items-center gap-2 border-l border-hair pl-4 xl:flex">
            <span className="h-1.5 w-1.5 rounded-full bg-mint pulseline" />
            <span className="text-[10px] uppercase tracking-[0.14em] text-mist">
              dns-over-https · {cache} domains cached (14d)
            </span>
          </div>
        </div>
      </header>

      {/* ---------------- views (kept mounted to preserve state) ---------------- */}
      <div className={tab === "dashboard" ? "block" : "hidden"}>
        <DashboardView onJump={setTab} />
      </div>
      <div className={tab === "checker" ? "block" : "hidden"}>
        <CheckerView />
      </div>
      <div className={tab === "single" ? "block" : "hidden"}>
        <SingleCheckView />
      </div>

      {/* ---------------- reality check strip ---------------- */}
      <footer className="mx-auto w-full max-w-[1240px] px-4 pb-24 sm:px-6">
        <div className="grid gap-px border border-hair bg-hair md:grid-cols-3">
          <Note
            tone="flame"
            title="Reality check"
            body="Gmail, AOL and Yahoo greylist and throttle unauthenticated probes — a 421/450 is soft, never a guess of hard. Many providers also accept-then-bounce later."
          />
          <Note
            tone="lagoon"
            title="How Sharmota behaves"
            body="Stage 1 pre-filters instantly in the browser (syntax, provider, typo, disposable, role). Stage 2 resolves live MX and caches every domain for 14 days, so repeat checks cost 0 probes."
          />
          <Note
            tone="mint"
            title="Pacing is the feature"
            body="There is no setting that bypasses Gmail/AOL rate limits. MX resolution is pooled at 6 concurrent lookups per run — use it, don't fight it."
          />
        </div>
        <div className="mt-3 text-center text-[10px] tracking-wide text-mist">
          Only check addresses you have a legitimate reason to email · Sharmota runs entirely in your browser, no list
          is uploaded anywhere.
        </div>
      </footer>

      {/* ---------------- floating control (as in the slide) ---------------- */}
      <button
        onClick={() => (top ? window.scrollTo({ top: 0, behavior: "smooth" }) : window.scrollTo({ top: 1e6, behavior: "smooth" }))}
        className="floaty fixed bottom-5 right-5 z-40 flex h-11 w-11 items-center justify-center rounded-full bg-lagoon text-[#06222a] shadow-[0_10px_30px_rgba(53,184,196,0.35)] transition-transform hover:scale-105"
        title={top ? "Back to top" : "Jump to results"}
      >
        <span className="font-display text-[13px] font-bold">{top ? "↑" : "↓"}</span>
      </button>
    </div>
  );
}

function Note({ tone, title, body }: { tone: "flame" | "lagoon" | "mint"; title: string; body: string }) {
  const color = tone === "flame" ? "#e8552d" : tone === "lagoon" ? "#35b8c4" : "#4fd693";
  return (
    <div className="bg-inset-2 px-3.5 py-3">
      <div className="flex items-center gap-2">
        <span className="h-3 w-3" style={{ background: color }} />
        <span className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color }}>
          {title}
        </span>
      </div>
      <p className="mt-1.5 text-[11px] leading-relaxed text-mist">{body}</p>
    </div>
  );
}
