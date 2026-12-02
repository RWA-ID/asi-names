"use client";
import { useEffect } from "react";
import { RegisterCore } from "@/app/register/RegisterFlow";

/**
 * Mobile pop-up for the whole registration: commit, ~60s timer, register.
 * The AppKit wallet modal (z-index 999) opens above it.
 */
export function RegisterSheet({ label, onClose }: { label: string; onClose: () => void }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { document.body.style.overflow = prev; document.removeEventListener("keydown", key); };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end" role="dialog" aria-modal="true" aria-label="Register a .asi name">
      <button aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#02031a]/70 backdrop-blur-[3px]" />
      <div
        className="relative max-h-[92svh] w-full overflow-y-auto overscroll-contain rounded-t-[14px] border-t border-white/12 px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-3 shadow-[0_-30px_80px_rgba(0,0,0,.6)]"
        style={{ background: "linear-gradient(180deg,#0c1596 0%,#070b55 55%,#04062e 100%)" }}
      >
        <div className="sticky top-0 z-10 -mx-4 mb-4 flex items-center justify-between px-4 pb-2 pt-1" style={{ background: "#0c1596" }}>
          <span aria-hidden className="absolute left-1/2 top-0 h-1 w-10 -translate-x-1/2 rounded-full bg-white/30" />
          <span className="mono pt-3 text-[12px] tracking-[.08em] text-faint">REGISTER · COMMIT → WAIT ~60S → REGISTER</span>
          <button onClick={onClose} aria-label="Close" className="mt-2 flex h-10 w-10 items-center justify-center rounded-[6px] bg-white/10 text-[22px] leading-none">×</button>
        </div>
        <RegisterCore initialName={label} sheet />
      </div>
    </div>
  );
}
