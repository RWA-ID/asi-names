import type { ReactNode } from "react";

export function Section({ id, kicker, title, children, className = "" }: { id?: string; kicker?: string; title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section id={id} className={`relative z-10 mx-auto max-w-[1380px] scroll-mt-24 px-4 pt-24 md:px-7 ${className}`}>
      {kicker && <div className="mono mb-4 text-[13px] tracking-[.08em] text-faint">{kicker}</div>}
      <h2 className="max-w-[900px] text-[clamp(36px,5vw,64px)] font-normal leading-[1] tracking-[-0.04em]">{title}</h2>
      <div className="mt-10">{children}</div>
    </section>
  );
}

export function Code({ children }: { children: string }) {
  return <pre className="mono overflow-x-auto rounded-[6px] border border-white/10 p-5 text-[13px] leading-[1.7] text-muted" style={{ background: "rgba(4,6,46,.7)" }}>{children}</pre>;
}
