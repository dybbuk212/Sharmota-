import { useEffect, useRef, useState } from "react";

export interface Series {
  color: string;
  data: number[];
  name?: string;
  area?: boolean;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T | null>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver((entries) => {
      const cw = entries[0].contentRect.width;
      if (cw > 0) setW(cw);
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceTicks(min: number, max: number, count: number) {
  if (min === max) {
    const pad = Math.max(1, Math.abs(min) * 0.1);
    min -= pad;
    max += pad;
  }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const norm = step0 / mag;
  const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step * 0.001; v += step) ticks.push(+v.toFixed(6));
  return { ticks, lo, hi };
}

export function LineChart({
  series,
  labels,
  height = 170,
  yLabel,
  xLabel,
  fmt = (v: number) => String(v),
  dots = true,
  dotSize = 3.4,
  yTicks = 4,
  area,
  lineWidth = 1.6,
}: {
  series: Series[];
  labels: string[];
  height?: number;
  yLabel?: string;
  xLabel?: string;
  fmt?: (v: number) => string;
  dots?: boolean;
  dotSize?: number;
  yTicks?: number;
  area?: boolean;
  lineWidth?: number;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const padL = yLabel ? 54 : 34;
  const padR = 14;
  const padT = 12;
  const padB = xLabel ? 34 : 22;

  const all = series.flatMap((s) => s.data).filter((v) => Number.isFinite(v));
  if (!all.length) {
    return (
      <div ref={ref} className="flex w-full items-center justify-center text-[11px] text-mist" style={{ height }}>
        no series data
      </div>
    );
  }
  const { ticks, lo, hi } = niceTicks(Math.min(...all), Math.max(...all), yTicks);
  const n = Math.max(1, series[0]?.data.length ?? 0);
  const innerW = Math.max(10, w - padL - padR);
  const innerH = Math.max(10, height - padT - padB);
  const step = n > 1 ? innerW / (n - 1) : 0;
  const x = (i: number) => padL + i * step;
  const y = (v: number) => padT + innerH - ((v - lo) / (hi - lo || 1)) * innerH;

  const onMove = (e: React.MouseEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const px = e.clientX - rect.left;
    const i = Math.round((px - padL) / (step || 1));
    setHover(i >= 0 && i < n ? i : null);
  };

  const hoverX = hover !== null ? x(hover) : 0;

  return (
    <div ref={ref} className="relative w-full select-none" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg width={w} height={height} className="overflow-visible">
        {/* grid */}
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={padL}
              x2={w - padR}
              y1={y(t)}
              y2={y(t)}
              stroke="rgba(214,233,238,0.14)"
              strokeWidth={1}
            />
            <text
              x={padL - 7}
              y={y(t) + 3.5}
              textAnchor="end"
              className="tabnum"
              fontSize={9.5}
              fill="#8ba7b0"
            >
              {fmt(t)}
            </text>
          </g>
        ))}

        {/* x labels */}
        {labels.map((l, i) => {
          const show = n <= 8 || i === 0 || i === n - 1 || i === Math.floor((n - 1) / 2);
          if (!show) return null;
          return (
            <text
              key={l + i}
              x={x(i)}
              y={height - padB + 15}
              textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"}
              fontSize={10}
              fill="#8ba7b0"
            >
              {l}
            </text>
          );
        })}

        {/* axis titles */}
        {yLabel && (
          <text
            transform={`translate(14,${padT + innerH / 2}) rotate(-90)`}
            textAnchor="middle"
            fontSize={10.5}
            fill="#cfe0e5"
          >
            {yLabel}
          </text>
        )}
        {xLabel && (
          <text x={padL + innerW / 2} y={height - 3} textAnchor="middle" fontSize={10.5} fill="#cfe0e5">
            {xLabel}
          </text>
        )}

        {/* hover guide */}
        {hover !== null && (
          <line x1={hoverX} x2={hoverX} y1={padT} y2={padT + innerH} stroke="rgba(53,184,196,0.45)" />
        )}

        {/* series */}
        {series.map((s, si) => {
          const pts = s.data.map((v, i) => [x(i), y(v)] as const);
          const d = pts.map(([px, py], i) => `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
          const areaD =
            pts.length > 1
              ? `${d} L${pts[pts.length - 1][0].toFixed(1)},${(padT + innerH).toFixed(1)} L${pts[0][0].toFixed(1)},${(padT + innerH).toFixed(1)} Z`
              : "";
          return (
            <g key={si}>
              {(area || s.area) && (
                <path d={areaD} fill={s.color} opacity={0.1} />
              )}
              <path d={d} fill="none" stroke={s.color} strokeWidth={lineWidth} strokeLinejoin="round" />
              {dots &&
                pts.map(([px, py], i) => (
                  <circle
                    key={i}
                    cx={px}
                    cy={py}
                    r={hover === i ? dotSize + 1.6 : dotSize}
                    fill={s.color}
                    stroke={hover === i ? "#fff" : "rgba(10,26,32,0.85)"}
                    strokeWidth={hover === i ? 1.4 : 1}
                  />
                ))}
            </g>
          );
        })}
      </svg>

      {hover !== null && (
        <div
          className="pointer-events-none absolute z-20 border border-hair bg-abyss/95 px-2 py-1 text-[10px] shadow-lg"
          style={{
            left: Math.min(Math.max(hoverX - 40, 0), Math.max(0, w - 96)),
            top: 4,
          }}
        >
          <div className="mb-0.5 font-semibold text-chalk">{labels[hover]}</div>
          {series.map((s) => (
            <div key={s.color} className="flex items-center gap-1.5 text-mist">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: s.color }} />
              <span className="tabnum" style={{ color: s.color }}>
                {fmt(s.data[hover])}
              </span>
              {s.name && <span>{s.name}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Bar({ pct, color = "#35b8c4", h = 6 }: { pct: number; color?: string; h?: number }) {
  return (
    <div className="w-full bg-black/40" style={{ height: h }}>
      <div
        className="h-full transition-[width] duration-500"
        style={{ width: `${Math.max(0, Math.min(100, pct))}%`, background: color }}
      />
    </div>
  );
}
