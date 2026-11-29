"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { useAppKit } from "@reown/appkit/react";
import { fmtDate, listNames, type OwnedName } from "@/lib/asi";
import { asi } from "@/lib/asi";

export function MyNames() {
  const { address, status } = useAccount();
  const { open } = useAppKit();
  const [names, setNames] = useState<OwnedName[] | null>(null);
  const [primary, setPrimary] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!address) return;
    let live = true;
    setNames(null); setErr(null);
    Promise.all([listNames(address), asi.getName(address)])
      .then(([n, p]) => { if (live) { setNames(n); setPrimary(p); } })
      .catch((e) => live && setErr((e as Error).message.split("\n")[0]!));
    return () => { live = false; };
  }, [address]);

  if (status === "reconnecting" || status === "connecting") return <div className="glass p-6">Reconnecting your wallet…</div>;
  if (!address) return <div className="glass flex flex-wrap items-center justify-between gap-4 p-6"><span>Connect a wallet to see its .asi names.</span><button onClick={() => open()} className="btn-accent px-5 py-3">Connect wallet</button></div>;
  if (err) return <div className="glass p-6 text-[#ffd0c8]">Couldn&rsquo;t read your names: {err}</div>;
  if (!names) return <div className="mono text-faint">Reading Ethereum…</div>;
  if (!names.length) return <div className="glass p-6">This wallet holds no .asi names yet. <Link href="/register/" className="text-accent underline">Register one →</Link></div>;
  const soon = Date.now() / 1000 + 30 * 86400;
  return (
    <ul className="grid gap-3">
      {names.map((n) => (
        <li key={n.name}>
          <Link href={`/name/?n=${encodeURIComponent(n.name)}`} className="glass flex flex-wrap items-center justify-between gap-4 p-5 hover:bg-white/5">
            <span className="text-[22px] tracking-[-0.02em]">{n.name}{primary === n.name && <span className="mono ml-3 text-[12px] text-accent">PRIMARY</span>}</span>
            <span className="mono flex gap-5 text-[13px] text-muted">
              {!n.wrapped && <span className="text-[#ffd27a]">unwrapped · no card</span>}
              <span className={n.expires < soon ? "text-[#ffd27a]" : ""}>expires {fmtDate(n.expires)}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
