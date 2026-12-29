import type { Metadata } from "next";
import { PageShell } from "@/components/PageShell";
import { AuctionView } from "./AuctionView";

export const metadata: Metadata = {
  title: "Auction",
  description: "Ten .asi names, 48 hours, bids from 0.75 ETH. Starts January 22, 2027 at 16:00 UTC, onchain on Ethereum.",
};

export default function Page() {
  return <PageShell wide><AuctionView /></PageShell>;
}
