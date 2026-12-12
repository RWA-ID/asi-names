import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { Providers } from "./providers";
import { SITE } from "@/lib/site";

// Self-hosted (OFL, app/fonts): next/font/google downloads at build time and made CI flaky
// (Turbopack "next/font/google queries have exactly one entry"). Same latin variable files
// Google serves; next/font/local still preloads them and generates the size-adjusted fallback.
const hanken = localFont({ src: "./fonts/HankenGrotesk-latin.woff2", weight: "300 500", variable: "--font-hanken", display: "swap" });
const mono = localFont({ src: "./fonts/GeistMono-latin.woff2", weight: "400 500", variable: "--font-geist-mono", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: "ASI Names: identity for the age of superintelligence", template: "%s · ASI Names" },
  description: SITE.description,
  openGraph: { title: "ASI Names", description: SITE.description, url: SITE.url, siteName: "ASI Names", images: ["/og.png?v=2"], type: "website" },
  twitter: { card: "summary_large_image", site: `@${SITE.x}`, images: ["/og.png?v=2"] },
  icons: { icon: "/favicon.png", apple: "/icon-512.png" },
};

export const viewport: Viewport = { themeColor: "#04062e", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: the script below may add the "embed" class before React hydrates.
    <html lang="en" className={`${hanken.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        {/* Inside a frame (a wallet's app browser: Instant Wallet, Safe{Wallet}): mark it before the
            first paint so the embed: styles (no footer, no hero) never flash. */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(window.self!==window.top)document.documentElement.classList.add('embed')}catch(e){document.documentElement.classList.add('embed')}" }} />
      </head>
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
