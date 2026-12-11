import type { ReactNode } from "react";
import { Nav } from "./Nav";
import { Footer } from "./Footer";

/** `wide`: full-width 1b Neon layout (28px gutters); the page renders its own heading. */
export function PageShell({ children, title, kicker, wide = false }: { children: ReactNode; title?: ReactNode; kicker?: string; wide?: boolean }) {
  return (
    <>
      <Nav />
      {wide ? (
        <main className="relative z-10 mb-24 px-4 pt-6 embed:mb-8 embed:pt-4 min-[720px]:px-7 min-[720px]:pt-10">{children}</main>
      ) : (
        <main className="relative z-10 mx-auto mb-24 max-w-[1100px] px-4 pt-10 md:px-7">
          {kicker && <div className="mono mb-3 text-[13px] tracking-[.08em] text-faint">{kicker}</div>}
          {title && <h1 className="text-[clamp(40px,6vw,76px)] font-normal leading-[1] tracking-[-0.045em]">{title}</h1>}
          <div className="mt-10">{children}</div>
        </main>
      )}
      {/* In a wallet's frame the site footer is noise: the wallet is the navigation. */}
      <div className="embed:hidden"><Footer /></div>
    </>
  );
}
