import type { ReactNode } from "react";

/** Shared pieces of the 1b "Neon" polish pass (handoff: design_handoff_asi_site_polish). */

export function CalloutNode({ active = false, className = "" }: { active?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={`flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full border-[1.5px] ${active ? "border-accent shadow-[0_0_18px_rgba(255,106,61,.5)]" : "border-white/70"} ${className}`}
    >
      <span className={`rounded-full ${active ? "h-[8px] w-[8px] bg-accent" : "h-[6px] w-[6px] bg-white"}`} />
    </span>
  );
}

export function Kicker({ children, right = false, active = false }: { children: ReactNode; right?: boolean; active?: boolean }) {
  const label = <span className="mono text-[13px] tracking-[.08em] text-faint">{children}</span>;
  return (
    <div className={`flex items-center gap-[14px] ${right ? "justify-end" : ""}`}>
      {right ? <>{label}<CalloutNode active={active} /></> : <><CalloutNode active={active} />{label}</>}
    </div>
  );
}

export const TITLE = "m-0 font-normal leading-[0.94] tracking-[-0.05em] text-[clamp(48px,8.3vw,120px)]";

/** A homepage section: 180px rhythm, 28px gutters. */
export function Sec({ id, children, className = "" }: { id?: string; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`relative z-10 scroll-mt-24 px-4 pt-[clamp(96px,12.5vw,180px)] min-[720px]:px-7 ${className}`}>
      {children}
    </section>
  );
}

export function Arrow({ color = "#fff" }: { color?: string }) {
  return <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M1 9L9 1M3 1h6v6" stroke={color} strokeWidth="1.5" fill="none" /></svg>;
}
export function Chevron({ color = "#fff", up = false }: { color?: string; up?: boolean }) {
  return <svg width="12" height="8" viewBox="0 0 12 8" aria-hidden><path d={up ? "M1 7l5-5 5 5" : "M1 1l5 5 5-5"} stroke={color} strokeWidth="1.6" fill="none" /></svg>;
}

export function ChevronSquare({ onOrange = false, chevron = false, className = "" }: { onOrange?: boolean; chevron?: boolean; className?: string }) {
  const c = onOrange ? "#04062e" : "#fff";
  return (
    <span aria-hidden className={`flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-[4px] ${onOrange ? "bg-[rgba(4,6,46,.14)]" : "bg-white/8"} ${className}`}>
      {chevron ? <Chevron color={c} /> : <Arrow color={c} />}
    </span>
  );
}

export function CodePanel({ file, context, children }: { file: string; context: ReactNode; children: ReactNode }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-[6px] border border-white/10" style={{ background: "rgba(4,6,46,.72)" }}>
      <div className="mono flex items-center justify-between gap-4 border-b border-white/8 px-5 py-[14px] text-[12px] tracking-[.06em] text-faint">
        <span>{file}</span><span className="min-w-0 truncate text-right">{context}</span>
      </div>
      <pre className="code mono overflow-x-auto px-5 py-[22px] text-[13px] leading-[1.75] text-muted min-[720px]:text-[14px]">{children}</pre>
    </div>
  );
}

type Stroke = { d: string; color: string; width: number; glow: number; opacity?: number };
export const TRAIL = { orange: "#ff6a3d", blue: "#3c8cff", cyan: "#78e6ff", amber: "#ffb347" };

/** Decorative neon paths. Set NEON_TRAILS to false to remove every trail on the site. */
export const NEON_TRAILS = true;
export function NeonTrails({ viewBox, paths, className = "", style }: { viewBox: string; paths: Stroke[]; className?: string; style?: React.CSSProperties }) {
  if (!NEON_TRAILS) return null;
  return (
    <svg aria-hidden viewBox={viewBox} preserveAspectRatio="none" className={`pointer-events-none absolute hidden overflow-visible min-[720px]:block ${className}`} style={style}>
      {paths.map((p) => (
        <path key={p.d} d={p.d} fill="none" stroke={p.color} strokeWidth={p.width} opacity={p.opacity} vectorEffect="non-scaling-stroke" style={{ filter: `drop-shadow(0 0 ${p.glow}px ${p.color})` }} />
      ))}
    </svg>
  );
}

/** Orange CTA: label top-left, icon bottom-right (300x72 or 300x60). */
export function CtaButton({ children, href, onClick, disabled, tall = false, icon = "arrow", className = "", note }: {
  children: ReactNode; href?: string; onClick?: () => void; disabled?: boolean; tall?: boolean; icon?: "arrow" | "none"; className?: string; note?: ReactNode;
}) {
  const cls = `flex w-full shrink-0 justify-between gap-3 rounded-[6px] px-[14px] py-3 text-left font-medium min-[720px]:w-[300px] ${tall ? "h-[72px] text-[17px]" : "h-[60px] text-[16px]"} ${disabled ? "cursor-not-allowed bg-accent/25 text-white/70" : "btn-accent"} ${className}`;
  const inner = <><span>{children}</span><span className="mono self-end text-[13px] font-normal">{note ?? (icon === "arrow" && <Arrow color={disabled ? "rgba(255,255,255,.7)" : "#04062e"} />)}</span></>;
  if (href) return <a href={href} className={cls}>{inner}</a>;
  return <button type="button" onClick={onClick} disabled={disabled} className={cls}>{inner}</button>;
}

export type Tone = "idle" | "ok" | "warn" | "bad";
export const TONE_COLOR: Record<Tone, string> = { idle: "#aab3ff", ok: "#9dffc8", warn: "#ffd27a", bad: "#ff9a8a" };
export function StatusDot({ tone }: { tone: Tone }) {
  return <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE_COLOR[tone] }} />;
}

export function Chip({ children, variant = "muted" }: { children: ReactNode; variant?: "muted" | "primary" | "ok" | "warn" }) {
  const v = {
    muted: "border border-white/22 text-muted",
    primary: "bg-accent text-navy-900",
    ok: "border border-[rgba(157,255,200,.4)] text-[#9dffc8]",
    warn: "border border-[rgba(255,210,122,.4)] text-[#ffd27a]",
  }[variant];
  return <span className={`mono inline-flex items-center rounded-[4px] px-[10px] py-[7px] text-[12px] tracking-[.06em] ${v}`}>{children}</span>;
}

/** Segmented option button (years / pay with). */
export function Seg({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick}
      className={`rounded-[6px] border py-[11px] text-center text-[16px] transition-colors min-[720px]:py-[14px] min-[720px]:text-[17px] ${active ? "border-accent bg-accent/16 text-white" : "border-white/20 text-muted hover:border-white/50"}`}>
      {children}
    </button>
  );
}

export const fmtLong = (unix: number) => new Date(unix * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).toUpperCase();
