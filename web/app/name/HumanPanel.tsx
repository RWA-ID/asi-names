"use client";
// Owner-only: link this name to a Self Agent ID (proof of human), or start the passport flow.
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { selfAgentLinkTexts, type HumanProof, type SelfNetwork, type TxRequest } from "@asi-names/sdk";
import { asi, resolverStep, shortAddr } from "@/lib/asi";
import { isTestnet, selfAgentsOf, selfRegistrationStatus, startSelfRegistration, type SelfAgentHint, type SelfSession } from "@/lib/self";
import { CtaButton, fmtLong } from "@/components/Polish";

type Props = {
  name: string;
  owner: Address;
  wrapped: boolean;
  network: SelfNetwork;
  human: HumanProof | null;
  busy: boolean;
  /** Runs the transactions (wallet signs), then reloads. */
  run: (build: () => Promise<TxRequest[]>, done: string) => void;
  recheck: () => void;
};

const SELF_DOCS = "https://docs.self.xyz/docs/agent-id/overview/";

export function HumanPanel({ name, owner, wrapped, network, human, busy, run, recheck }: Props) {
  const test = isTestnet(network);
  const [hints, setHints] = useState<SelfAgentHint[] | null>(null);
  const [session, setSession] = useState<SelfSession | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [newAgent, setNewAgent] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const needsAgent = human?.reason === "no-agent";
  useEffect(() => {
    setHints(null);
    if (!needsAgent) return;
    let live = true;
    selfAgentsOf(owner, network).then((h) => live && setHints(h)).catch(() => live && setHints([]));
    return () => { live = false; };
  }, [needsAgent, owner, network]);

  // Poll the passport session until the agent is minted. The token rotates on every poll.
  useEffect(() => {
    if (!session) return;
    let live = true, token = session.sessionToken, t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const s = await selfRegistrationStatus(token);
        if (!live) return;
        token = s.sessionToken ?? token;
        setStage(s.stage);
        if (s.stage === "completed" && s.agentId !== undefined) { setNewAgent(String(s.agentId)); setSession(null); return; }
        if (s.stage === "expired" || s.stage === "failed") { setSession(null); return; }
      } catch (e) { if (live) setErr((e as Error).message); }
      if (live) t = setTimeout(tick, 5000);
    };
    t = setTimeout(tick, 5000);
    return () => { live = false; clearTimeout(t); };
  }, [session]);

  const steps = async (id: string, remove: boolean): Promise<TxRequest[]> => {
    const rs = await resolverStep(name, wrapped);
    return [...(rs ? [rs] : []), asi.prepareSetRecords(name, { texts: selfAgentLinkTexts(id, network, remove) })];
  };
  const link = (id: string) => run(() => steps(id, false), `${name} is linked to Self agent #${id}.`);
  const unlink = (id: string) => run(() => steps(id, true), `${name} is unlinked from Self agent #${id}.`);
  const start = async () => {
    setErr(null); setStage(null);
    try { setSession(await startSelfRegistration(owner, network)); } catch (e) { setErr((e as Error).message); }
  };

  const where = test ? "Self testnet (mock passports)" : "Celo";
  let body: React.ReactNode;
  if (!human) body = <p className="mono text-faint">Reading {where}…</p>;
  else if (human.verified === "inconclusive") body = (
    <p>Couldn&rsquo;t reach {where} to check. <button className="text-accent underline" onClick={recheck}>Retry</button></p>
  );
  else if (human.verified === true) body = (
    <>
      <p><b className="text-white">Verified human.</b> Linked to Self agent #{human.agentId}, which this name&rsquo;s owner holds.
        {human.proofExpiresAt ? <> The proof is valid until {fmtLong(Number(human.proofExpiresAt))}.</> : null} If the name changes hands, the badge goes away.</p>
      <button className="btn-ghost h-11 self-start px-4 text-[15px]" disabled={busy} onClick={() => unlink(human.agentId!)}>Unlink agent #{human.agentId}</button>
    </>
  );
  else if (human.reason === "not-linked") body = (
    <>
      <p>This wallet holds Self agent #{human.agentId}. Link it to show the <b className="text-white">Verified human</b> badge.</p>
      <CtaButton className="self-start" disabled={busy} onClick={() => link(human.agentId!)}>Link agent #{human.agentId}</CtaButton>
    </>
  );
  else if (human.reason !== "no-agent") body = (
    <>
      <p>Linked to Self agent #{human.agentId}, but no badge: {{
        "owner-mismatch": <>that agent belongs to {human.agentOwner ? shortAddr(human.agentOwner) : "another wallet"}, not this name&rsquo;s owner.</>,
        "agent-not-found": <>that agent no longer exists.</>,
        "no-human-proof": <>that agent has no proof of human.</>,
        "proof-expired": <>its proof has expired. Refresh it in the Self app.</>,
      }[human.reason as string] ?? human.reason}</p>
      <button className="btn-ghost h-11 self-start px-4 text-[15px]" disabled={busy} onClick={() => unlink(human.agentId!)}>Unlink agent #{human.agentId}</button>
    </>
  );
  else if (newAgent) body = (
    <>
      <p><b className="text-white">Passport verified.</b> Self minted agent #{newAgent} to this wallet. Link it to this name:</p>
      <CtaButton className="self-start" disabled={busy} onClick={() => link(newAgent)}>Link agent #{newAgent}</CtaButton>
    </>
  );
  else if (session) body = (
    <div className="flex flex-col gap-4 min-[720px]:flex-row min-[720px]:items-start">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={session.scanUrl} alt="QR code for the Self app" width={180} height={180} className="rounded-[4px] bg-white p-2" />
      <div className="flex flex-col gap-3">
        <p>Scan this with the <b className="text-white">Self app</b>{test ? <> using a mock passport (Settings → Manage ID documents → Generate Mock Document)</> : null}, then approve. On your phone, <a className="text-accent underline" href={session.deepLink}>open it in the Self app</a>.</p>
        <p className="mono text-[12px] text-faint">{stage === "qr-ready" || !stage ? "WAITING FOR THE SELF APP…" : stage.toUpperCase()}</p>
      </div>
    </div>
  );
  else body = (
    <>
      <p>Prove a real person holds this name, without revealing who. The <a className="text-accent underline" href={SELF_DOCS} target="_blank" rel="noopener noreferrer">Self app</a> reads
        {test ? " a mock passport" : " your passport's chip"} on your phone and proves it in zero knowledge. Self mints a soulbound agent to this wallet on {test ? "Celo Sepolia" : "Celo"}, and you link it here. Free, no gas for the proof; linking is one Ethereum transaction. asinames.xyz never sees passport data.</p>
      {hints && hints.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {hints.map((h) => (
            <CtaButton key={h.agentId} disabled={busy} onClick={() => link(h.agentId)}>Link agent #{h.agentId}{h.isVerified ? "" : " (unverified)"}</CtaButton>
          ))}
        </div>
      )}
      <button className="btn-ghost h-11 self-start px-4 text-[15px]" disabled={busy} onClick={start}>
        {hints && hints.length > 0 ? "Verify another passport" : "Verify with Self"}
      </button>
    </>
  );

  return (
    <div className="glass flex flex-col gap-4 p-6 text-[16px] leading-relaxed text-muted min-[720px]:p-[30px]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[22px] text-white">Proof of human</span>
        <span className="mono text-[12px] tracking-[.06em] text-faint">SELF AGENT ID{test ? " · TESTNET" : ""}</span>
      </div>
      {body}
      {err && <p className="text-[#ffd0c8]">{err}</p>}
    </div>
  );
}
