import type { Metadata } from "next";
import { PageShell } from "@/components/PageShell";
import { TreasuryView } from "./TreasuryView";

export const metadata: Metadata = {
  title: "Treasury",
  description: "Every paid .asi registration and renewal, every withdrawal to the Safe, and how the revenue is split. Read live from Ethereum.",
};

export default function Page() {
  return <PageShell wide><TreasuryView /></PageShell>;
}
