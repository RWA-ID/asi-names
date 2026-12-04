import type { Metadata } from "next";
import { Suspense } from "react";
import { PageShell } from "@/components/PageShell";
import { Humans } from "./Humans";

export const metadata: Metadata = {
  title: "Verified humans",
  description: ".asi names held by passport-verified humans (Self Agent ID), checked live on Ethereum and Celo.",
};

export default function Page() {
  return <PageShell wide><Suspense fallback={<div className="mono text-faint">Loading…</div>}><Humans /></Suspense></PageShell>;
}
