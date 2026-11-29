import type { Metadata } from "next";
import { PageShell } from "@/components/PageShell";
import { MyNames } from "./MyNames";

export const metadata: Metadata = { title: "My names", description: "The .asi names your wallet holds: renew, edit records, set a primary name." };

export default function Page() {
  return <PageShell kicker="MY NAMES" title="Your names"><MyNames /></PageShell>;
}
