"use client";
// Owner-only: create a subname (label.parent.asi) under a wrapped name. Costs gas only, no USDC.
import Link from "next/link";
import { useState } from "react";
import { encodeFunctionData, getAddress, isAddress, parseAbi, zeroAddress, type Address } from "viem";
import { namehash, normalizeAsiName, type TxRequest } from "@asi-names/sdk";
import { asi, C, publicClient, shortAddr } from "@/lib/asi";
import { Chevron, CtaButton, Seg } from "@/components/Polish";

const wrapperAbi = parseAbi([
  "function setSubnodeRecord(bytes32 parentNode, string label, address owner, address resolver, uint64 ttl, uint32 fuses, uint64 expiry) returns (bytes32)",
  "function safeTransferFrom(address from, address to, uint256 id, uint256 amount, bytes data)",
  "function getData(uint256 id) view returns (address owner, uint32 fuses, uint64 expiry)",
]);
const MAX_UINT64 = 2n ** 64n - 1n; // the NameWrapper caps a subname's expiry at its parent's

type Props = {
  name: string;
  me: Address;
  busy: boolean;
  /** Runs the transactions (wallet signs), then reloads. */
  run: (build: () => Promise<TxRequest[]>, done: string) => Promise<void>;
};

/** "agent" -> "agent.parent.asi" or an error; one label only, normalized like every .asi name. */
function subnameOf(label: string, parent: string): { name: string; label: string } | { error: string } {
  const raw = label.trim().replace(new RegExp(`\\.${parent.replace(/\./g, "\\.")}$`, "i"), "");
  if (!raw) return { error: "Type a label." };
  if (raw.includes(".")) return { error: "One label only: no dots." };
  try {
    const name = normalizeAsiName(`${raw}.${parent}`);
    return { name, label: name.slice(0, -(parent.length + 1)) };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export function SubnamePanel({ name, me, busy, run }: Props) {
  const [open, setOpen] = useState(false); // folded until asked for: most owners never make one
  const [label, setLabel] = useState("");
  const [ownerMode, setOwnerMode] = useState<"me" | "other">("me");
  const [ownerIn, setOwnerIn] = useState("");
  const [pointIn, setPointIn] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  const sub = label ? subnameOf(label, name) : null;
  const owner = ownerMode === "me" ? me : isAddress(ownerIn.trim()) ? getAddress(ownerIn.trim()) : null;
  const pointsTo = pointIn.trim() ? (isAddress(pointIn.trim()) ? getAddress(pointIn.trim()) : null) : owner;
  const ready = !!sub && "name" in sub && !!owner && !!pointsTo;

  const submit = async () => {
    if (!sub || !("name" in sub) || !owner || !pointsTo) return;
    setErr(null); setCreated(null);
    const subName = sub.name;
    const node = namehash(subName);
    // Refuse to overwrite: setSubnodeRecord would silently take back an existing subname.
    const [current] = await publicClient.readContract({ address: C.nameWrapper, abi: wrapperAbi, functionName: "getData", args: [BigInt(node)] });
    if (current !== zeroAddress) { setErr(`${subName} already exists (owner ${shortAddr(current)}). Open it to manage it.`); return; }
    const toOther = getAddress(owner) !== getAddress(me);
    await run(async () => {
      const steps: TxRequest[] = [
        // Created owned by this wallet first, so it can write the address record; fuses 0 = the parent keeps control.
        { to: C.nameWrapper, value: 0n, chainId: 1, description: `Create ${subName}`,
          data: encodeFunctionData({ abi: wrapperAbi, functionName: "setSubnodeRecord", args: [namehash(name), sub.label, me, C.publicResolver, 0n, 0, MAX_UINT64] }) },
        { ...asi.prepareSetRecords(subName, { address: pointsTo }), description: `Point ${subName} at ${shortAddr(pointsTo)} on every EVM chain` },
      ];
      if (toOther) steps.push({ to: C.nameWrapper, value: 0n, chainId: 1, description: `Send ${subName} to ${shortAddr(owner)}`,
        data: encodeFunctionData({ abi: wrapperAbi, functionName: "safeTransferFrom", args: [me, owner, BigInt(node), 1n, "0x"] }) });
      return steps;
    }, `${subName} is created${toOther ? ` and sent to ${shortAddr(owner)}` : ""}. It resolves to ${shortAddr(pointsTo)}.`);
    // Only offer the link once the chain shows the subname.
    const [after] = await publicClient.readContract({ address: C.nameWrapper, abi: wrapperAbi, functionName: "getData", args: [BigInt(node)] });
    if (after !== zeroAddress) { setCreated(subName); setLabel(""); }
  };

  const input = "mono h-12 w-full rounded-[6px] border border-white/22 bg-transparent px-3 text-[15px] text-white outline-none placeholder:text-faint focus:border-white";
  return (
    <div className="glass flex flex-col gap-4 p-6 text-[16px] leading-relaxed text-muted min-[720px]:p-[30px]">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="flex items-center justify-between gap-3 text-left">
        <span className="text-[22px] text-white">Subnames</span>
        <span className="flex items-center gap-3">
          <span className="mono text-[12px] tracking-[.06em] text-faint">GAS ONLY · NO FEE</span>
          <span className="flex h-9 w-9 items-center justify-center rounded-[4px] bg-white/8"><Chevron up={open} /></span>
        </span>
      </button>
      <p>Give an agent, a teammate or a service its own name under <b className="text-white">{name}</b>.{open && " A subname resolves on every EVM chain like any .asi name and costs only Ethereum gas."}</p>
      {open && <>

      <label className="flex flex-col gap-2">
        <span className="mono text-[12px] tracking-[.06em] text-faint">LABEL</span>
        <div className="flex items-center gap-2">
          <input className={input} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="agent" autoComplete="off" spellCheck={false} />
          <span className="mono shrink-0 text-[15px] text-faint">.{name}</span>
        </div>
        {sub && "error" in sub && <span className="text-[14px] text-[#ffd0c8]">{sub.error}</span>}
      </label>

      <div className="flex flex-col gap-2">
        <span className="mono text-[12px] tracking-[.06em] text-faint">OWNER</span>
        <div className="grid grid-cols-2 gap-[6px] min-[720px]:max-w-[420px]">
          <Seg active={ownerMode === "me"} onClick={() => setOwnerMode("me")}>This wallet</Seg>
          <Seg active={ownerMode === "other"} onClick={() => setOwnerMode("other")}>Another wallet</Seg>
        </div>
        {ownerMode === "other" && (
          <input className={input} value={ownerIn} onChange={(e) => setOwnerIn(e.target.value)} placeholder="0x… owner of the subname" spellCheck={false} />
        )}
        {ownerMode === "other" && ownerIn && !owner && <span className="text-[14px] text-[#ffd0c8]">Not a valid 0x address.</span>}
      </div>

      <label className="flex flex-col gap-2">
        <span className="mono text-[12px] tracking-[.06em] text-faint">RESOLVES TO <span className="normal-case tracking-normal">(optional, defaults to the owner)</span></span>
        <input className={input} value={pointIn} onChange={(e) => setPointIn(e.target.value)} placeholder={owner ?? "0x…"} spellCheck={false} />
        {pointIn && !pointsTo && <span className="text-[14px] text-[#ffd0c8]">Not a valid 0x address.</span>}
      </label>

      <CtaButton className="self-start" disabled={busy || !ready} onClick={submit}
        note={ownerMode === "other" ? "3 TXS" : "2 TXS"}>
        {sub && "name" in sub ? `Create ${sub.name}` : "Create subname"}
      </CtaButton>
      {err && <p className="text-[#ffd0c8]">{err}</p>}
      {created && !busy && <p>Open <Link className="text-accent underline" href={`/name/?n=${encodeURIComponent(created)}`}>{created}</Link> to edit its records.</p>}

      <p className="border-t border-white/8 pt-4 text-[13px] leading-relaxed text-faint">
        The subname is created owned by this wallet, gets its address record, and {ownerMode === "other" ? "is then sent to the owner you chose" : "stays with this wallet"}.
        No fuses are burned, so the owner of {name} can still replace or take back the subname, and it expires when {name} does. Only give subnames to wallets that trust you with that.
      </p>
      </>}
    </div>
  );
}
