import type { StepState } from "@/lib/tx";

const ICON: Record<StepState["status"], string> = { pending: "○", signing: "◔", mining: "◑", done: "●", failed: "✕" };
const LABEL: Record<StepState["status"], string> = { pending: "waiting", signing: "confirm in your wallet", mining: "confirming onchain…", done: "done", failed: "failed" };

export function Steps({ steps }: { steps: StepState[] }) {
  if (!steps.length) return null;
  return (
    <ol className="space-y-2">
      {steps.map((s, i) => (
        <li key={i} className="field flex flex-wrap items-center gap-3 px-4 py-3">
          <span className={s.status === "done" ? "text-[#9dffc8]" : s.status === "failed" ? "text-[#ff9a8a]" : "text-accent"}>{ICON[s.status]}</span>
          <span className="flex-1">{s.description}</span>
          <span className="mono text-[12px] text-faint">{s.safe && s.status === "mining" ? "waiting for the Safe to execute it" : LABEL[s.status]}</span>
          {s.hash && <a className="mono text-[12px] text-accent underline" href={`https://etherscan.io/tx/${s.hash}`} target="_blank" rel="noopener noreferrer">tx</a>}
          {s.error && <div className="w-full text-[14px] text-[#ff9a8a]">{s.error}</div>}
        </li>
      ))}
    </ol>
  );
}
