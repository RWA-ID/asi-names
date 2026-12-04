"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { shortAddr } from "@/lib/asi";
import { isTestnet, listHumanNames, selfNetworkFromSearch, type HumanName } from "@/lib/self";
import { NameCard } from "@/components/NameCard";
import { Arrow, Kicker, fmtLong } from "@/components/Polish";

export function Humans() {
  const network = selfNetworkFromSearch(useSearchParams().get("self"));
  const test = isTestnet(network);
  const [list, setList] = useState<HumanName[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setList(null); setErr(null);
    listHumanNames(network).then((l) => live && setList(l)).catch((e) => live && setErr((e as Error).message.split("\n")[0]!));
    return () => { live = false; };
  }, [network]);

  return (
    <div className="flex flex-col gap-12">
      <div className="flex flex-col gap-7">
        <Kicker>VERIFIED HUMANS{test ? " · SELF TESTNET" : ""}{list ? ` · ${list.length}` : ""}</Kicker>
        <h1 className="m-0 text-[clamp(52px,7.2vw,104px)] font-normal leading-[0.94] tracking-[-0.05em]">
          Names held by <span className="text-accent">real people.</span>
        </h1>
        <p className="max-w-[760px] text-[18px] leading-relaxed text-muted">
          Each owner proved with the <a className="text-accent underline" href="https://docs.self.xyz/docs/agent-id/overview/" target="_blank" rel="noopener noreferrer">Self app</a> that
          a real {test ? "(mock, for testing) passport" : "passport"} stands behind their wallet, without revealing whose. Every entry is checked live: the name links to a Self agent, the
          name&rsquo;s owner holds that agent on Celo, and the proof is fresh. A sold name drops off. Own a name? Open it and use <b className="text-white">Proof of human</b>.
        </p>
        {test && <p className="mono text-[13px] text-[#ffd27a]">TESTNET: mock passports only. Nothing here proves a real person. <Link href="/humans/" className="underline">See mainnet</Link></p>}
      </div>

      {err && <div className="glass p-6 text-[#ffd0c8]">Couldn&rsquo;t read the list: {err}</div>}
      {!list && !err && <div className="mono text-faint">Reading Ethereum and Celo…</div>}
      {list && list.length === 0 && (
        <div className="glass p-6 text-[18px] min-[720px]:p-[30px]">No verified names yet. Be the first: open a name you own and verify with Self.</div>
      )}
      {list && list.length > 0 && (
        <ul className="grid grid-cols-1 gap-5 min-[560px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1100px]:grid-cols-4">
          {list.map(({ name, proof }) => (
            <li key={name}>
              <Link href={`/name/?n=${encodeURIComponent(name)}${test ? "&self=testnet" : ""}`} className="glass group flex flex-col gap-4 p-3 transition-colors hover:bg-[rgba(50,62,170,.5)]">
                <NameCard name={name} className="w-full !rounded-[4px]" />
                <div className="flex items-end justify-between gap-[10px] px-[6px] pb-[6px]">
                  <div className="flex min-w-0 flex-col gap-[6px]">
                    <span className="truncate text-[17px]">{name}</span>
                    <span className={`mono text-[12px] tracking-[.06em] ${test ? "text-[#ffd27a]" : "text-[#9dffc8]"}`}>VERIFIED HUMAN · AGENT #{proof.agentId}</span>
                    <span className="mono text-[12px] text-faint">{proof.owner ? shortAddr(proof.owner) : ""}{proof.proofExpiresAt ? ` · UNTIL ${fmtLong(Number(proof.proofExpiresAt))}` : ""}</span>
                  </div>
                  <span className="flex h-10 shrink-0 items-center rounded-[4px] bg-white/8 px-3 transition-colors group-hover:bg-white/15"><Arrow /></span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
