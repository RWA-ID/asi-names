import type { Metadata, Viewport } from "next";
import { Hanken_Grotesk, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Providers } from "./providers";
import { SITE } from "@/lib/site";

const hanken = Hanken_Grotesk({ subsets: ["latin"], weight: ["300", "400", "500"], variable: "--font-hanken", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: "ASI Names: onchain .asi names for AI agents", template: "%s · ASI Names" },
  description: SITE.description,
  openGraph: { title: "ASI Names", description: SITE.description, url: SITE.url, siteName: "ASI Names", images: ["/og.png"], type: "website" },
  twitter: { card: "summary_large_image", site: `@${SITE.x}`, images: ["/og.png"] },
  icons: { icon: "/favicon.png", apple: "/icon-512.png" },
};

export const viewport: Viewport = { themeColor: "#04062e", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${hanken.variable} ${mono.variable}`}>
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
