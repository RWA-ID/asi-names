"use client";
import { useState, type ReactNode } from "react";
import { Chevron } from "./Polish";

export function CopyField({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ }
  };
  return (
    <div className="field flex items-center gap-2 py-[6px] pl-4 pr-[6px]">
      <div className="mono min-w-0 flex-1 truncate text-[14px] text-white min-[720px]:text-[16px]">{value}</div>
      <button type="button" onClick={copy} className="btn-white px-[18px] py-[12px] text-[16px]">{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}

/** A multi-line prompt with a copy button (06 Websites: "send your agent"). */
export function CopyPrompt({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); setCopied(true); setTimeout(() => setCopied(false), 1600); } catch { /* clipboard blocked */ }
  };
  return (
    <div className="field flex flex-col gap-4 p-4 min-[720px]:p-5">
      <p className="mono m-0 text-[14px] leading-[1.65] text-white min-[720px]:text-[15px]">{value}</p>
      <button type="button" onClick={copy} className="btn-white self-start px-[18px] py-[12px] text-[16px]">{copied ? "Copied" : "Copy for your agent"}</button>
    </div>
  );
}

/** Single-open accordion (08 FAQ). */
export function Faq({ items, initial = 0 }: { items: { q: string; a: ReactNode }[]; initial?: number }) {
  const [open, setOpen] = useState(initial);
  return (
    <div className="flex flex-col gap-2">
      {items.map((f, i) => {
        const on = open === i;
        return (
          <div key={f.q} className="overflow-hidden rounded-[6px]" style={{ background: "rgba(40,50,140,.32)" }}>
            <button
              type="button"
              aria-expanded={on}
              onClick={() => setOpen(on ? -1 : i)}
              className="flex w-full items-center justify-between gap-6 px-[22px] py-5 text-left text-[18px] leading-[1.25] min-[720px]:text-[21px]"
            >
              {f.q}
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[4px] ${on ? "bg-accent" : "bg-white/8"}`}>
                <Chevron up={on} color={on ? "#04062e" : "#fff"} />
              </span>
            </button>
            {on && <div className="px-[22px] pb-6 text-[17px] leading-[1.6] text-muted min-[720px]:pr-[86px]">{f.a}</div>}
          </div>
        );
      })}
    </div>
  );
}
