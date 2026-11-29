import type { Metadata } from "next";
import { Suspense } from "react";
import { PageShell } from "@/components/PageShell";
import { NameView } from "./NameView";

export const metadata: Metadata = { title: "Name", description: "A .asi name: owner, addresses on every EVM chain, records and card." };

export default function Page() {
  return <PageShell wide><Suspense fallback={<div className="mono text-faint">Loading…</div>}><NameView /></Suspense></PageShell>;
}
