import type { ReactNode } from "react";
import { Nav } from "./Nav";
import { Footer } from "./Footer";

export function PageShell({ children, title, kicker }: { children: ReactNode; title?: ReactNode; kicker?: string }) {
  return (
    <>
      <Nav />
      <main className="relative z-10 mx-auto mb-24 max-w-[1100px] px-4 pt-10 md:px-7">
        {kicker && <div className="mono mb-3 text-[13px] tracking-[.08em] text-faint">{kicker}</div>}
        {title && <h1 className="text-[clamp(40px,6vw,76px)] font-normal leading-[1] tracking-[-0.045em]">{title}</h1>}
        <div className="mt-10">{children}</div>
      </main>
      <Footer />
    </>
  );
}
