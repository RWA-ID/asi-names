import type { Metadata } from "next";
import { Suspense } from "react";
import { PageShell } from "@/components/PageShell";
import { RegisterFlow } from "./RegisterFlow";

export const metadata: Metadata = { title: "Register a name", description: "Register a .asi name in ETH, USDC or USDT. It resolves to your wallet on every EVM chain." };

export default function Page() {
  return (
    <PageShell kicker="REGISTER" title={<>Claim your <span className="text-accent">.asi</span> name</>}>
      <Suspense fallback={<div className="mono text-faint">Loading…</div>}><RegisterFlow /></Suspense>
    </PageShell>
  );
}
