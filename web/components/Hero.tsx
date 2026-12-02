import Link from "next/link";
import { Brain } from "./Brain";
import { SearchPanel } from "./SearchPanel";

const CALLOUTS = [
  { label: ["Every EVM", "chain"], href: "/#every-chain", pos: { left: 360, top: 300 } },
  { label: ["Agent-native", "via MCP"], href: "/developers/#mcp", pos: { left: 560, top: 420 } },
  { label: ["No gateways,", "no CCIP"], href: "/#onchain", pos: { left: 600, top: 215 } },
];

function Callout({ label, href }: { label: string[]; href: string }) {
  return (
    <Link href={href} className="group flex items-center gap-3">
      <span className="flex h-[42px] w-[42px] items-center justify-center rounded-full border-[1.5px] border-white/70 transition-colors group-hover:border-accent">
        <span className="h-[6px] w-[6px] rounded-full bg-white" />
      </span>
      <span className="text-[16px] leading-[1.25]">{label[0]}<br />{label[1]}</span>
    </Link>
  );
}

/** Direction 1b "Neon". 1440x900 absolute layout on desktop; stacks below 720px. */
export function Hero() {
  return (
    <section className="relative overflow-hidden max-[719px]:min-h-[calc(100svh-92px)] min-[720px]:h-[clamp(760px,100svh,1000px)]">
      {/* Brain: left 20 / top 110 / 960x760 on desktop; behind the headline at 60% between 720 and 1100 */}
      <div className="pointer-events-none absolute z-0 hidden min-[720px]:block min-[720px]:max-[1099px]:right-0 min-[720px]:max-[1099px]:top-[60px] min-[720px]:max-[1099px]:h-[640px] min-[720px]:max-[1099px]:w-[800px] min-[720px]:max-[1099px]:opacity-60 min-[1100px]:left-[20px] min-[1100px]:top-[110px] min-[1100px]:h-[760px] min-[1100px]:w-[960px]">
        <Brain />
      </div>

      {/* Callouts (desktop only) */}
      <div className="absolute left-[20px] top-[110px] z-10 hidden h-[760px] w-[960px] min-[1100px]:block">
        {CALLOUTS.map((c) => (
          <div key={c.href} className="absolute" style={c.pos}><Callout label={c.label} href={c.href} /></div>
        ))}
      </div>

      <h1 className="relative z-10 px-5 pt-6 text-left font-normal leading-[0.94] tracking-[-0.05em] text-[clamp(56px,13vw,96px)] min-[720px]:absolute min-[720px]:right-[28px] min-[720px]:top-[10px] min-[720px]:p-0 min-[720px]:text-right min-[720px]:text-[clamp(64px,min(10.5vw,22svh),190px)]">
        <span className="text-accent">Onchain</span><br />names for<br />AI agents
      </h1>

      {/* Mobile: the brain sits behind the headline and search, which stay in the first screen */}
      <div className="pointer-events-none absolute left-1/2 top-[70px] z-0 aspect-square w-[min(135vw,640px)] -translate-x-1/2 opacity-70 min-[720px]:hidden"><Brain /></div>

      <div className="relative z-20 px-4 pb-5 max-[719px]:mt-7 min-[720px]:absolute min-[720px]:bottom-[20px] min-[720px]:left-[20px] min-[720px]:w-[620px] min-[720px]:p-0">
        <SearchPanel sheetOnMobile />
      </div>

      <div className="mono absolute bottom-[28px] right-[28px] z-10 hidden text-[13px] tracking-[.08em] text-faint min-[720px]:block">
        ENSIP-11 · ENSIP-19 · ERC-1155
      </div>
    </section>
  );
}
