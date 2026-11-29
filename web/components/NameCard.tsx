"use client";
import { useEffect, useState } from "react";
import { cardSvg } from "@/lib/asi";

/** The onchain card art (ASIMetadataService.svg), rendered as an image. */
export function NameCard({ name, className = "" }: { name: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setSrc(null);
    cardSvg(name).then((svg) => { if (live) setSrc(`data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`); }).catch(() => {});
    return () => { live = false; };
  }, [name]);
  return (
    <div className={`relative aspect-square overflow-hidden rounded-[6px] bg-[#0b0908] ${className}`}>
      {src ? <img src={src} alt={`${name} card`} className="h-full w-full" /> : <div className="h-full w-full animate-pulse bg-[#0b0908]" />}
    </div>
  );
}
