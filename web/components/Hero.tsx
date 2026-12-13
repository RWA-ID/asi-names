import { Brain } from "./Brain";
import { SearchPanel } from "./SearchPanel";

/** Direction 1b "Neon". 1440x900 absolute layout on desktop; stacks below 720px. */
export function Hero() {
  return (
    <section className="relative overflow-hidden max-[719px]:min-h-[calc(100svh-92px)] min-[720px]:h-[clamp(760px,100svh,1000px)]">
      {/* AI chip glowing in the background, just below "superintelligence." (behind the brain and the text; 720px+ only) */}
      <div aria-hidden className="hero-chip pointer-events-none absolute z-0" />

      {/* Brain (720px+ only): body framed in the upper part so the SearchPanel only covers the hanging cables */}
      <div className="pointer-events-none absolute z-0 hidden min-[720px]:block min-[720px]:max-[1099px]:right-[96px] min-[720px]:max-[1099px]:top-[40px] min-[720px]:max-[1099px]:h-[560px] min-[720px]:max-[1099px]:w-[800px] min-[720px]:max-[1099px]:opacity-60 min-[1100px]:left-[-56px] min-[1100px]:top-0 min-[1100px]:h-[700px] min-[1100px]:w-[1000px]">
        <Brain />
      </div>

      <h1 className="relative z-10 px-5 pt-6 text-left font-normal leading-[0.94] tracking-[-0.05em] text-[clamp(36px,calc((100vw_-_48px)/7.1),96px)] min-[720px]:absolute min-[720px]:right-[28px] min-[720px]:top-[10px] min-[720px]:p-0 min-[720px]:text-right min-[720px]:text-[clamp(64px,min(10.5vw,22svh),190px)]">
        <span className="text-accent">Identity</span><br />for the age of<br />superintelligence.
      </h1>

      <div className="relative z-20 px-4 pb-5 max-[719px]:mt-7 min-[720px]:absolute min-[720px]:bottom-[20px] min-[720px]:left-[20px] min-[720px]:w-[620px] min-[720px]:p-0">
        <SearchPanel sheetOnMobile />
      </div>

      <div className="mono absolute bottom-[28px] right-[28px] z-10 hidden text-[13px] tracking-[.08em] text-faint min-[720px]:block">
        ENSIP-11 · ENSIP-19 · ERC-1155
      </div>
    </section>
  );
}
