import type { CSSProperties } from "react";

/** Fixed spark directions (degrees, distance in px, colour), so the server and browser render the same thing. */
const COLORS = ["#ff6a3d", "#9dffc8", "#fff", "#78e6ff"];
const SPARKS = Array.from({ length: 22 }, (_, i) => {
  const a = (i / 22) * Math.PI * 2, r = 78 + ((i * 37) % 60);
  return { "--x": `${Math.round(Math.cos(a) * r)}px`, "--y": `${Math.round(Math.sin(a) * r)}px`, "--d": `${(i * 53) % 160}ms`, background: COLORS[i % 4] } as CSSProperties;
});

/** One-shot animation over an auction card (which must be position: relative). Decoration only: the words are in the card. */
export function Celebration({ kind }: { kind: "bid" | "collect" }) {
  return (
    <div aria-hidden="true" data-celebration={kind} className={`celebrate celebrate-${kind}`}>
      {kind === "collect" && <><span className="celebrate-shine" /><span className="celebrate-burst">{SPARKS.map((s, i) => <i key={i} style={s} />)}</span></>}
    </div>
  );
}

/** A tick that draws itself once. */
export function Tick() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="tick h-7 w-7 shrink-0" fill="none" stroke="#9dffc8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" pathLength={1} />
      <path d="M7.5 12.5l3 3 6-6.5" pathLength={1} />
    </svg>
  );
}
