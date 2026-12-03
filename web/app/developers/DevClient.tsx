"use client";
import { useEffect, useState } from "react";

export const DEV_SECTIONS = [
  { id: "sdk", label: "SDK" },
  { id: "mcp", label: "MCP server" },
  { id: "agents", label: "AI agents" },
  { id: "privy", label: "Privy agents" },
  { id: "payee", label: "Verified payee" },
  { id: "mppx", label: "MPP identity" },
  { id: "resolve", label: "Resolving" },
  { id: "contracts", label: "Contracts" },
];

/** Sticky node rail: the section in view gets the orange node. */
export function NodeRail() {
  const [active, setActive] = useState(DEV_SECTIONS[0]!.id);
  useEffect(() => {
    const els = DEV_SECTIONS.map((s) => document.getElementById(s.id)).filter(Boolean) as HTMLElement[];
    const io = new IntersectionObserver(
      (entries) => {
        const vis = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (vis[0]) setActive(vis[0].target.id);
      },
      { rootMargin: "-20% 0px -60% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return (
    <nav aria-label="On this page" className="sticky top-8 hidden flex-col gap-[30px] pt-[6px] min-[1100px]:flex">
      <span aria-hidden className="absolute bottom-[26px] left-5 top-[26px] w-[1.5px] shadow-[0_0_8px_rgba(255,106,61,.6)]" style={{ background: "linear-gradient(180deg,#ff6a3d,#3c8cff)" }} />
      {DEV_SECTIONS.map((s) => {
        const on = active === s.id;
        return (
          <a key={s.id} href={`#${s.id}`} aria-current={on ? "true" : undefined} className="relative flex items-center gap-[14px]">
            <span className={`flex h-[42px] w-[42px] items-center justify-center rounded-full border-[1.5px] ${on ? "border-accent shadow-[0_0_16px_rgba(255,106,61,.5)]" : "border-white/60"}`} style={{ background: "#0c1596" }}>
              <span className={`rounded-full ${on ? "h-2 w-2 bg-accent" : "h-[6px] w-[6px] bg-white"}`} />
            </span>
            <span className={`text-[18px] ${on ? "text-white" : "text-muted hover:text-white"}`}>{s.label}</span>
          </a>
        );
      })}
    </nav>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1600); } catch {} }}
      className="rounded-[4px] bg-white px-[10px] py-[6px] tracking-normal text-[#070b55]">
      {done ? "Copied" : "Copy"}
    </button>
  );
}
