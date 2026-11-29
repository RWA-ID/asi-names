"use client";
import { useEffect, useRef } from "react";
import { mountBrain } from "@/lib/brain";

export function Brain({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => (ref.current ? mountBrain(ref.current) : undefined), []);
  return <canvas ref={ref} aria-hidden className={`block h-full w-full ${className}`} />;
}
