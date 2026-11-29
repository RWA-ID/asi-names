// .asi hero brain: framework-free canvas renderer, ported 1:1 from the design handoff (direction 1b).
type P3 = { x: number; y: number; z: number };
type Edge = [number, number, boolean];

export function genBrain(n: number) {
  const P: P3[] = [], rnd = Math.random;
  while (P.length < n) {
    const cere = rnd() < 0.08;
    const u = rnd() * Math.PI * 2, v = Math.acos(2 * rnd() - 1);
    let dx = Math.sin(v) * Math.cos(u), dy = Math.cos(v);
    const dz = Math.sin(v) * Math.sin(u);
    let x: number, y: number, z: number;
    if (cere) { x = dx * 0.3; y = -0.36 + dy * 0.14; z = -0.42 + dz * 0.2; }
    else {
      const h = rnd() < 0.5 ? -1 : 1;
      if (dx * h < 0) dx *= 0.25;
      if (dy < 0) dy *= 0.72;
      const g = 1 + 0.075 * Math.sin(u * 9 + v * 3) * Math.cos(v * 8 + u * 2) + 0.04 * Math.sin(u * 17) * Math.sin(v * 13);
      x = h * 0.035 + dx * 0.34 * g + h * 0.16; y = 0.04 + dy * 0.44 * g; z = dz * 0.62 * g;
      if (z > 0.35) y -= 0.06 * (z - 0.35);
    }
    P.push({ x, y, z });
  }
  const E: Edge[] = [], adj: number[][] = P.map(() => []);
  for (let i = 0; i < P.length; i++) {
    const d: [number, number][] = [];
    for (let j = 0; j < P.length; j++) {
      if (i === j) continue;
      const a = P[i]!, b = P[j]!;
      const dd = (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2;
      if (dd < 0.018) d.push([dd, j]);
    }
    d.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < Math.min(3, d.length); k++) {
      const j = d[k]![1];
      if (j > i || !adj[j]!.includes(i)) { E.push([i, j, Math.random() < 0.18]); adj[i]!.push(j); adj[j]!.push(i); }
    }
  }
  return { P, E, adj };
}

export function mountBrain(canvas: HTMLCanvasElement, { speed = 1, count = 700 } = {}) {
  const { P, E, adj } = genBrain(count);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let pulses: { a: number; b: number; p: number; s: number; life: number }[] = [];
  let raf = 0, w = 0, h = 0, dpr = 1, visible = true;
  const ctx = canvas.getContext("2d")!;
  const size = () => { dpr = Math.min(2, devicePixelRatio || 1); w = canvas.offsetWidth; h = canvas.offsetHeight; canvas.width = w * dpr; canvas.height = h * dpr; };
  const ro = new ResizeObserver(() => { size(); if (reduce) draw(0); }); ro.observe(canvas); size();
  const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; }); io.observe(canvas);
  const spawn = () => {
    const i = Math.floor(Math.random() * P.length), nb = adj[i]!; if (!nb.length) return;
    pulses.push({ a: i, b: nb[Math.floor(Math.random() * nb.length)]!, p: 0, s: 0.012 + Math.random() * 0.02, life: 4 + Math.floor(Math.random() * 6) });
  };
  function draw(t: number) {
    if (!w) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
    const ang = -0.7 + t * 0.00012 * speed, ca = Math.cos(ang), sa = Math.sin(ang), ct = Math.cos(0.28), st = Math.sin(0.28);
    const R = Math.min(w, h) * 0.62, cx = w / 2, cy = h / 2, f = 3.2;
    const S = P.map((p) => {
      const x = p.x * ca + p.z * sa, z = -p.x * sa + p.z * ca, y2 = p.y * ct - z * st, z2 = p.y * st + z * ct, s = f / (f - z2);
      return { x: cx + x * s * R, y: cy - y2 * s * R, d: Math.max(0, Math.min(1, (z2 + 0.7) / 1.4)) };
    });
    ctx.globalCompositeOperation = "lighter";
    for (const [i, j, acc] of E) {
      const a = S[i]!, b = S[j]!, d = (a.d + b.d) / 2;
      ctx.strokeStyle = `rgba(${acc ? "255,106,61" : "60,140,255"},${0.06 + 0.6 * d * d})`; ctx.lineWidth = acc ? 1.2 : 1;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    for (const s of S) { ctx.fillStyle = `rgba(170,210,255,${0.1 + 0.6 * s.d})`; ctx.fillRect(s.x - 0.7, s.y - 0.7, 1.4, 1.4); }
    if (!reduce) {
      while (pulses.length < 36) spawn();
      const adv = 0.6 + 0.4 * speed;
      pulses = pulses.filter((q) => {
        q.p += q.s * adv;
        if (q.p >= 1) { if (--q.life <= 0) return false; const nb = adj[q.b]!; q.a = q.b; q.b = nb[Math.floor(Math.random() * nb.length)]!; q.p = 0; }
        return true;
      });
      for (const q of pulses) {
        const a = S[q.a]!, b = S[q.b]!, x = a.x + (b.x - a.x) * q.p, y = a.y + (b.y - a.y) * q.p, d = (a.d + b.d) / 2;
        const g = ctx.createRadialGradient(x, y, 0, x, y, 10);
        g.addColorStop(0, `rgba(120,230,255,${0.7 * (0.3 + d)})`); g.addColorStop(1, "rgba(120,230,255,0)");
        ctx.fillStyle = g; ctx.fillRect(x - 10, y - 10, 20, 20);
        ctx.fillStyle = `rgba(255,240,225,${0.4 + 0.6 * d})`; ctx.beginPath(); ctx.arc(x, y, 1.4, 0, 7); ctx.fill();
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }
  if (reduce) draw(0);
  else { const loop = (t: number) => { if (visible && !document.hidden) draw(t); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop); }
  return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
}
