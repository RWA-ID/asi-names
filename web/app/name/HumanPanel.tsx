"use client";
// Owner-only: link this name to a Self Agent ID (proof of human), or start the passport flow.
import { useEffect, useState } from "react";
import type { Address } from "viem";
import { selfAgentLinkTexts, type HumanProof, type SelfNetwork, type TxRequest } from "@asi-names/sdk";
import { asi, resolverStep, shortAddr } from "@/lib/asi";
import { isTestnet, selfAgentsOf, selfRegistrationStatus, startSelfRegistration, type SelfAgentHint, type SelfSession } from "@/lib/self";
import { Chevron, CtaButton, fmtLong } from "@/components/Polish";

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
const APP_STORE = "https://apps.apple.com/us/app/self-human-agent-identity/id6478563710";
const GOOGLE_PLAY = "https://play.google.com/store/apps/details?id=com.proofofpassportapp";

export function SelfLogo({ size = 22 }: { size?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brands/self-logomark.svg" alt="Self" width={size} height={size} className="shrink-0" />;
}

function AppleIcon() {
  return <svg width="20" height="24" viewBox="0 0 384 512" aria-hidden fill="currentColor"><path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z"/></svg>;
}
function PlayIcon() {
  // Google Play's four-colour mark.
  return (
    <svg width="20" height="22" viewBox="0 0 23 26" aria-hidden>
      <path d="M1 1 L13.5 13 L1 25 Z" fill="#00D7FE" />
      <path d="M1 1 L13.5 13 L17.5 9.3 Z" fill="#00F076" />
      <path d="M1 25 L13.5 13 L17.5 16.7 Z" fill="#FF3A44" />
      <path d="M13.5 13 L17.5 9.3 L22 12 Q22.8 13 22 14 L17.5 16.7 Z" fill="#FFD500" />
    </svg>
  );
}

/** App Store and Google Play badges for the Self app, in the stores' own black badge style.
 *  Inline white: globals.css `a { color: inherit }` is unlayered and beats Tailwind's text-white. */
export function StorePills() {
  const badge = "inline-flex h-12 items-center gap-[10px] rounded-[9px] border border-[#a6a6a6] bg-black pl-3 pr-4 text-white transition-[border-color,translate] duration-150 hover:-translate-y-[1px] hover:border-white";
  const small = "block text-[10px] leading-none tracking-[.01em]";
  const big = "block text-[19px] font-medium leading-[1.1] tracking-[-0.01em]";
  return (
    <div className="flex flex-wrap gap-2">
      <a className={badge} style={{ color: "#fff" }} href={APP_STORE} target="_blank" rel="noopener noreferrer" aria-label="Download the Self app on the App Store">
        <AppleIcon /><span><span className={small}>Download on the</span><span className={big}>App Store</span></span>
      </a>
      <a className={badge} style={{ color: "#fff" }} href={GOOGLE_PLAY} target="_blank" rel="noopener noreferrer" aria-label="Get the Self app on Google Play">
        <PlayIcon /><span><span className={`${small} uppercase`}>Get it on</span><span className={big}>Google Play</span></span>
      </a>
    </div>
  );
}

function HowTo({ test }: { test: boolean }) {
  const steps: React.ReactNode[] = [
    <>Install the <b className="text-white">Self app</b> on your phone.</>,
    test
      ? <>In the app, add a mock passport: Settings → Manage ID documents → Generate Mock Document.</>
      : <>In the app, add your passport or ID card: it reads the document&rsquo;s NFC chip. Your data stays on your phone.</>,
    <>Press <b className="text-white">Verify with Self</b> below and scan the QR code with the Self app (on your phone, tap the link instead).</>,
    <>Approve in the app. Self mints a soulbound agent to this wallet on {test ? "Celo Sepolia" : "Celo"}, free.</>,
    <>Come back here and press <b className="text-white">Link agent</b>. That is one Ethereum transaction from the wallet that owns this name.</>,
  ];
  return (
    <ol className="flex flex-col gap-2">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-3">
          <span className="mono mt-[3px] flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/22 text-[12px] text-white">{i + 1}</span>
          <span>{s}</span>
        </li>
      ))}
    </ol>
  );
}

function Disclaimer() {
  return (
    <p className="border-t border-white/8 pt-4 text-[13px] leading-relaxed text-faint">
      The Self app is a third-party service from Self (self.xyz). ASI Names is not affiliated with Self and does not
      run, control or guarantee it; your use of the Self app is under Self&rsquo;s own terms and privacy policy. asinames.xyz never
      sees, receives or stores passport data. The badge only shows that this name&rsquo;s current owner holds a Self agent with a
      valid proof of human; it does not identify that person and is not KYC. App Store is a service mark of Apple Inc.; Google
      Play is a trademark of Google LLC.
    </p>
  );
}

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
        <p className="text-[14px]">No Self app yet? Install it, add your {test ? "mock passport" : "passport"}, then scan.</p>
        <StorePills />
        <p className="mono text-[12px] text-faint">{stage === "qr-ready" || !stage ? "WAITING FOR THE SELF APP…" : stage.toUpperCase()}</p>
      </div>
    </div>
  );
  else body = (
    <>
      <p>Prove a real person holds this name, without revealing who. The <a className="text-accent underline" href={SELF_DOCS} target="_blank" rel="noopener noreferrer">Self app</a> reads
        {test ? " a mock passport" : " your passport's chip"} on your phone and proves it in zero knowledge. Free, no gas for the proof; linking is one Ethereum transaction.</p>
      <details className="group">
        <summary className="mono flex list-none items-center gap-2 text-[12px] tracking-[.06em] text-faint [&::-webkit-details-marker]:hidden">
          HOW IT WORKS <span className="transition-transform group-open:rotate-180"><Chevron color="#aab3ff" /></span>
        </summary>
        <div className="mt-4 flex flex-col gap-4"><HowTo test={test} /><StorePills /></div>
      </details>
      {hints && hints.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {hints.map((h) => (
            <CtaButton key={h.agentId} disabled={busy} onClick={() => link(h.agentId)}>Link agent #{h.agentId}{h.isVerified ? "" : " (unverified)"}</CtaButton>
          ))}
        </div>
      )}
      <button className="flex h-12 items-center gap-[10px] self-start rounded-[6px] border border-accent bg-accent/8 px-[18px] text-[16px] text-white shadow-[0_0_0_4px_rgba(255,106,61,.12)] transition-colors hover:bg-accent/18 disabled:cursor-not-allowed disabled:opacity-50" disabled={busy} onClick={start}>
        <SelfLogo size={18} />{hints && hints.length > 0 ? "Verify another passport" : "Verify with Self"}
      </button>
    </>
  );

  return (
    <div className="glass flex flex-col gap-4 p-6 text-[16px] leading-relaxed text-muted min-[720px]:p-[30px]">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-3 text-[22px] text-white"><SelfLogo size={26} />Proof of human</span>
        <span className="mono text-[12px] tracking-[.06em] text-faint">SELF AGENT ID{test ? " · TESTNET" : ""}</span>
      </div>
      {body}
      {err && <p className="text-[#ffd0c8]">{err}</p>}
      <Disclaimer />
    </div>
  );
}
