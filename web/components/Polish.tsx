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

export function CodePanel({ file, context, children }: { file: string; context: string; children: ReactNode }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-[6px] border border-white/10" style={{ background: "rgba(4,6,46,.72)" }}>
      <div className="mono flex justify-between gap-4 border-b border-white/8 px-5 py-[14px] text-[12px] tracking-[.06em] text-faint">
        <span>{file}</span><span className="text-right">{context}</span>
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
