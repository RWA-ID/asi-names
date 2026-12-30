import type { StepState } from "@/lib/tx";

/**
 * The two transactions that wrap a name (approve, then wrap), each as a circle that fills as it goes.
 * Pass no steps to show what is coming before the first click.
 */
const PARTS = [
  { title: "Allow the wrap", what: "Lets the NameWrapper contract wrap this name, and only this name.", done: "Wrap allowed." },
  { title: "Create the card", what: "Wraps the name, which gives it its onchain SVG card.", done: "Wrapped. The card is onchain." },
] as const;

type Status = StepState["status"];
const WORD: Record<Status, string> = { pending: "Not started", signing: "Confirm in your wallet", mining: "Confirming onchain…", done: "Done", failed: "Failed" };
/** Share of the circle drawn. Signing and mining also turn, since nobody knows how long they take. */
const FILL: Record<Status, number> = { pending: 0, signing: 0.25, mining: 0.7, done: 1, failed: 1 };
const COLOR: Record<Status, string> = { pending: "#aab3ff", signing: "#ff6a3d", mining: "#ff6a3d", done: "#9dffc8", failed: "#ff9a8a" };

export function WrapProgress({ steps, compact = false }: { steps: StepState[]; compact?: boolean }) {
  // An approval from an earlier try is reused, so then the wrap is the only step.
  const [allow, card]: (StepState | undefined)[] = steps.length === 1 ? [{ description: "", status: "done" }, steps[0]] : [steps[0], steps[1]];
  return (
    <ol className={`grid gap-[10px] ${compact ? "" : "min-[720px]:grid-cols-2"}`}>
      {[allow, card].map((s, i) => {
        const part = PARTS[i]!, status = s?.status ?? "pending";
        return (
          <li key={part.title} data-status={status} className="field flex items-center gap-4 p-4">
            <Ring status={status} n={i + 1} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="text-[17px] leading-tight">{part.title}</span>
              <span className="text-[14px] leading-[1.45] text-muted">{status === "done" ? part.done : part.what}</span>
              <span className="mono flex flex-wrap gap-x-3 text-[12px]">
                <span role="status" style={{ color: COLOR[status] }}>{s?.safe && status === "mining" ? "Waiting for the Safe to execute it" : WORD[status]}</span>
                {s?.hash && <a className="text-accent underline" href={`https://etherscan.io/tx/${s.hash}`} target="_blank" rel="noopener noreferrer">View transaction</a>}
              </span>
              {s?.error && <span className="break-words text-[14px] text-[#ff9a8a]">{s.error}</span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function Ring({ status, n }: { status: Status; n: number }) {
  const turning = status === "signing" || status === "mining";
  return (
    <span aria-hidden className="relative flex h-[64px] w-[64px] shrink-0 items-center justify-center">
      <svg viewBox="0 0 64 64" className={`absolute inset-0 -rotate-90 ${turning ? "ring-turn" : ""}`} fill="none" strokeWidth="4">
        <circle cx="32" cy="32" r="29" stroke="rgba(255,255,255,.16)" />
        <circle cx="32" cy="32" r="29" pathLength={1} stroke={COLOR[status]} strokeDasharray="1 1" strokeDashoffset={1 - FILL[status]}
          strokeLinecap={FILL[status] ? "round" : "butt"} className="transition-[stroke-dashoffset,stroke] duration-500" />
      </svg>
      {status === "done" ? (
        <svg viewBox="0 0 24 24" className="tick h-7 w-7" fill="none" stroke={COLOR.done} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M5.5 12.5l4.5 4.5 9-10" pathLength={1} /></svg>
      ) : status === "failed" ? (
        <svg viewBox="0 0 24 24" className="h-6 w-6" stroke={COLOR.failed} strokeWidth="2.2" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>
      ) : <span className="mono text-[18px]">{n}</span>}
    </span>
  );
}
