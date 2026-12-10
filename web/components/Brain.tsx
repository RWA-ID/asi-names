"use client";
import { useEffect, useRef, useState } from "react";

/** The 3D hero brain. three.js is code-split and only loaded at 720px and wider (no brain on mobile). */
export function Brain({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 720px)");
    const on = () => setWide(mq.matches);
    on(); mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);

  useEffect(() => {
    const canvas = ref.current;
    if (!wide || !canvas) return;
    let cleanup: (() => void) | undefined, dead = false;
    import("@/lib/brain").then(({ mountBrain }) => { if (!dead) cleanup = mountBrain(canvas); }).catch(() => {});
    return () => { dead = true; cleanup?.(); };
  }, [wide]);

  return wide ? <canvas ref={ref} aria-hidden className={`block h-full w-full ${className}`} /> : null;
}
