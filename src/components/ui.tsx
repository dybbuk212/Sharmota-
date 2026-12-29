import type { ReactNode } from "react";
import { cn } from "../utils/cn";
import { STATUS_META, type Status } from "../lib/types";

/* ---------------- segmented panel header (orange / teal bar) ---------------- */

export function PanelHead({
  left,
  right,
  tone = "flame",
  leftW = "w-[38%]",
}: {
  left: string;
  right?: string;
  tone?: "flame" | "lagoon";
  leftW?: string;
}) {
  const bg = tone === "flame" ? "bg-flame" : "bg-lagoon";
  return (
    <div className={cn("flex items-stretch text-[13px] font-semibold tracking-wide text-white", bg)}>
      <div className={cn("px-4 py-[9px]", leftW)}>{left}</div>
      <div className="w-px bg-white/50" />
      {right && <div className="flex-1 px-4 py-[9px] text-center">{right}</div>}
    </div>
  );
}

/* ---------------- panel frame ---------------- */

export function Panel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("relative border border-hair bg-panel/85 backdrop-blur-sm", className)}>
      {children}
    </div>
  );
}

/* ---------------- small accent square used on every card ---------------- */

export function Kicker({ tone = "flame", className }: { tone?: "flame" | "lagoon" | "mint"; className?: string }) {
  const bg = tone === "flame" ? "bg-flame" : tone === "lagoon" ? "bg-lagoon" : "bg-mint";
  return <span className={cn("inline-block h-3.5 w-3.5 shrink-0", bg, className)} />;
}

/* ---------------- status pill ---------------- */

export function StatusPill({ status, small }: { status: Status; small?: boolean }) {
  const m = STATUS_META[status];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm font-semibold uppercase tracking-wide",
        small ? "px-1.5 py-[1px] text-[9px]" : "px-2 py-[3px] text-[10px]",
      )}
      style={{ background: `${m.color}22`, color: m.color, border: `1px solid ${m.color}55` }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: m.color }} />
      {m.short === "—" ? "—" : m.label}
    </span>
  );
}

/* ---------------- buttons ---------------- */

export function Btn({
  children,
  onClick,
  tone = "ghost",
  className,
  disabled,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  tone?: "flame" | "lagoon" | "ghost" | "danger";
  className?: string;
  disabled?: boolean;
  title?: string;
}) {
  const tones: Record<string, string> = {
    flame: "bg-flame text-white hover:bg-flame-dark border-flame",
    lagoon: "bg-lagoon text-[#06222a] hover:bg-lagoon-dark border-lagoon",
    ghost:
      "bg-white/5 text-chalk hover:bg-white/12 border-hair",
    danger: "bg-transparent text-flame hover:bg-flame/15 border-flame/60",
  };
  return (
    <button
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-2 border px-3 py-1.5 text-[12px] font-semibold tracking-wide transition-colors disabled:cursor-not-allowed disabled:opacity-40",
        tones[tone],
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Chip({
  active,
  children,
  onClick,
  color = "#e8f2f5",
}: {
  active?: boolean;
  children: ReactNode;
  onClick?: () => void;
  color?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "border px-2 py-1 text-[11px] font-medium transition-all",
        active ? "text-[#06222a]" : "text-mist hover:text-chalk",
      )}
      style={{
        background: active ? color : "rgba(255,255,255,0.04)",
        borderColor: active ? color : "rgba(214,233,238,0.28)",
      }}
    >
      {children}
    </button>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-mist">{label}</span>
      {children}
    </label>
  );
}

export const inputCls =
  "w-full border border-hair bg-inset-2 px-2.5 py-1.5 text-[12px] text-chalk outline-none placeholder:text-mist/60 focus:border-lagoon";

export function Delta({ v, suffix = "%" }: { v: number; suffix?: string }) {
  const pos = v >= 0;
  return (
    <span className={pos ? "text-mint" : "text-flame"}>
      {pos ? "+" : "−"}
      {Math.abs(v)}
      {suffix}
    </span>
  );
}
