// Procedural cobalt brain (direction 1b "neon"), ported from the design handoff's brain-models.js.
// Math is kept as-is; only the neon variant is retained.
import * as THREE from "three";

type Vec3 = [number, number, number];
type Cached = { verts: Float32Array; idx: number[] };

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const fract = (x: number) => x - Math.floor(x);
const hash = (x: number, y: number, z: number) => fract(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453) * 2 - 1;
const fade = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function vn(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = fade(x - ix), fy = fade(y - iy), fz = fade(z - iz);
  const c = (a: number, b: number, d: number) => hash(ix + a, iy + b, iz + d);
  return lerp(
    lerp(lerp(c(0, 0, 0), c(1, 0, 0), fx), lerp(c(0, 1, 0), c(1, 1, 0), fx), fy),
    lerp(lerp(c(0, 0, 1), c(1, 0, 1), fx), lerp(c(0, 1, 1), c(1, 1, 1), fx), fy), fz);
}

const baseCache: Record<number, Cached> = {};
function base(detail: number): Cached {
  if (baseCache[detail]) return baseCache[detail];
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position!.array as Float32Array;
  const map = new Map<string, number>(), verts: number[] = [], idx: number[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const k = Math.round(p[i]! * 1e5) + "," + Math.round(p[i + 1]! * 1e5) + "," + Math.round(p[i + 2]! * 1e5);
    let j = map.get(k);
    if (j === undefined) { j = verts.length / 3; map.set(k, j); verts.push(p[i]!, p[i + 1]!, p[i + 2]!); }
    idx.push(j);
  }
  g.dispose();
  return (baseCache[detail] = { verts: new Float32Array(verts), idx });
}

function folds(x: number, y: number, z: number, seed: number) {
  const W = 1.7, w = 0.35;
  const wx = vn(x * W + seed, y * W, z * W) * w, wy = vn(x * W, y * W + seed + 3.1, z * W) * w, wz = vn(x * W, y * W, z * W + seed + 7.7) * w;
  const F = 4.8, qx = (x + wx) * F, qy = (y + wy) * F, qz = (z + wz) * F;
  const v = vn(qx, qy, qz) + 0.25 * vn(qx * 2.1 + 9, qy * 2.1, qz * 2.1);
  const g = Math.abs(Math.sin(v * 7.5));
  return 1 - Math.pow(1 - g, 2.8);
}

function build(fn: (x: number, y: number, z: number) => Vec3, detail: number) {
  const { verts, idx } = base(detail), out = new Float32Array(verts.length);
  for (let i = 0; i < verts.length; i += 3) {
    const r = fn(verts[i]!, verts[i + 1]!, verts[i + 2]!);
    out[i] = r[0]; out[i + 1] = r[1]; out[i + 2] = r[2];
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(out, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Geometry for the hemispheres and cerebellum is expensive (~200-400ms), so it is built once per page.
const geoCache: Record<string, THREE.BufferGeometry> = {};
function hemiGeo(h: 1 | -1) {
  const key = "h" + h;
  if (geoCache[key]) return geoCache[key];
  return (geoCache[key] = build((dx, dy, dz) => {
    const lx = dx * h;
    let x = lx > 0 ? lx * 0.4 : lx * 0.06, y = dy > 0 ? dy * 0.47 : dy * 0.3;
    const z = dz * 0.62;
    const back = Math.max(0, -dz), front = Math.max(0, dz);
    x *= 1 - 0.18 * back * back;
    if (dy > 0) y -= 0.1 * front * front * dy;
    if (dy < 0 && lx > 0) y -= 0.13 * Math.exp(-(((dz - 0.2) / 0.4) ** 2)) * lx * -dy;
    if (dy < 0 && dz > 0.3) y *= 1 - 0.35 * (dz - 0.3);
    let nx = (lx > 0 ? lx / 0.4 : lx / 0.06) * h, ny = dy / (dy > 0 ? 0.47 : 0.3), nz = dz / 0.62;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const X = h * (0.075 + x);
    let amp = 0.058;
    if (lx < 0) amp *= 1 + 0.65 * lx;
    let d = amp * (folds(X, y, z, 1.3) - 1);
    if (lx > 0.25 && z > -0.25 && z < 0.5) {
      const s = y - (-0.06 - 0.36 * (z - 0.35));
      d -= 0.045 * Math.exp(-((s / 0.022) ** 2)) * Math.min(1, (lx - 0.25) * 3);
    }
    return [X + nx * d, y + ny * d, z + nz * d];
  }, 72));
}

function cerebGeo() {
  if (geoCache.c) return geoCache.c;
  return (geoCache.c = build((dx, dy, dz) => {
    const x = dx * 0.34, z = dz * 0.21;
    let y = dy * 0.15;
    if (dy > 0) y -= 0.04 * Math.exp(-((x / 0.06) ** 2));
    let nx = dx / 0.34, ny = dy / 0.15, nz = dz / 0.21;
    const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const f = Math.abs(Math.sin(y * 95 + vn(x * 5, y * 5, z * 5) * 3 + z * 20));
    const d = 0.012 * (1 - Math.pow(1 - f, 2) - 1);
    return [x + nx * d, y + ny * d, z + nz * d];
  }, 40));
}

/** Lateral surface point on the right hemisphere, for the implant. */
function anchor(ty: number, tz: number) {
  const p = hemiGeo(1).attributes.position!.array as Float32Array;
  let best: THREE.Vector3 | null = null;
  for (let i = 0; i < p.length; i += 3) {
    if (Math.abs(p[i + 1]! - ty) < 0.03 && Math.abs(p[i + 2]! - tz) < 0.03 && (!best || p[i]! > best.x)) best = V(p[i]!, p[i + 1]!, p[i + 2]!);
  }
  return best;
}

const mesh = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string) => { const m = new THREE.Mesh(geo, mat); m.name = name; return m; };
const std = (name: string, color: number, o: THREE.MeshStandardMaterialParameters = {}) =>
  Object.assign(new THREE.MeshStandardMaterial({ color, roughness: 0.4, metalness: 0.1, ...o }), { name });
const phys = (name: string, color: number, o: THREE.MeshPhysicalMaterialParameters = {}) =>
  Object.assign(new THREE.MeshPhysicalMaterial({ color, roughness: 0.4, metalness: 0, ...o }), { name });
const tube = (pts: Vec3[], r: number, mat: THREE.Material, name: string, seg = 64) =>
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), seg, r, 12), mat, name);
const cyl = (r: number, h: number, mat: THREE.Material, name: string, axis: "x" | "y" | "z" = "y", r2 = r) => {
  const g = new THREE.CylinderGeometry(r, r2, h, 40);
  if (axis === "x") g.rotateZ(Math.PI / 2);
  if (axis === "z") g.rotateX(Math.PI / 2);
  return mesh(g, mat, name);
};

function rr(w: number, l: number, r: number) {
  const s = new THREE.Shape(), x = -w / 2, y = -l / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + l - r); s.quadraticCurveTo(x + w, y + l, x + w - r, y + l);
  s.lineTo(x + r, y + l); s.quadraticCurveTo(x, y + l, x, y + l - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function plate(w: number, l: number, r: number, t: number, depth: number, mat: THREE.Material, name: string, bevel = 0.012) {
  const s = rr(w, l, r);
  if (t) s.holes.push(rr(w - 2 * t, l - 2 * t, Math.max(0.02, r - t)));
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 24 });
  g.rotateX(-Math.PI / 2);
  return mesh(g, mat, name);
}

function brain(m: { cortex: THREE.Material; stem: THREE.Material; cerebellum: THREE.Material }) {
  const g = new THREE.Group(); g.name = "brain";
  const L = mesh(hemiGeo(-1), m.cortex, "hemisphere_left");
  const R = mesh(hemiGeo(1), m.cortex, "hemisphere_right");
  const C = mesh(cerebGeo(), m.cerebellum, "cerebellum"); C.position.set(0, -0.26, -0.38);
  g.add(L, R, C);
  const s = cyl(0.075, 0.36, m.stem, "brainstem", "y", 0.055);
  s.position.set(0, -0.42, -0.16); s.rotation.x = 0.35; g.add(s);
  return g;
}

/** Brand cobalt brain with an emissive accent collar, a signal ring, an implant and hanging live cables. */
export function buildCobaltBrain() {
  const m = {
    cortex: phys("cortex_cobalt", 0x2536d9, { roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.18, metalness: 0.05 }),
    accent: std("accent_glow", 0xff6a3d, { emissive: 0xff6a3d, emissiveIntensity: 1.1, roughness: 0.5 }),
    cyan: std("signal_glow", 0x78e6ff, { emissive: 0x78e6ff, emissiveIntensity: 0.9, roughness: 0.5 }),
    navy: std("navy_metal", 0x0c1596, { metalness: 0.35, roughness: 0.35 }),
  };
  const g = new THREE.Group();
  g.add(brain({ cortex: m.cortex, stem: m.navy, cerebellum: m.cortex }));
  const r1 = plate(1.0, 1.26, 0.3, 0.012, 0.014, m.accent, "accent_ring", 0.004); r1.position.y = -0.24; g.add(r1);
  const r2 = plate(0.92, 1.14, 0.27, 0.008, 0.01, m.cyan, "signal_ring", 0.003); r2.position.y = -0.31; g.add(r2);
  const a = anchor(0.06, 0.04);
  if (a) {
    const p = cyl(0.055, 0.03, m.navy, "implant_housing", "x"); p.position.copy(a); g.add(p);
    const c = cyl(0.03, 0.035, m.accent, "implant_core", "x"); c.position.copy(a).add(V(0.004, 0, 0)); g.add(c);
  }
  const drops: Vec3[] = [[0.22, 0.25, -0.86], [0.1, 0.42, -0.98], [-0.18, 0.3, -0.8], [-0.28, 0.05, -0.92], [0.3, -0.12, -0.74], [-0.06, -0.3, -0.88], [0.12, 0.05, -1.04]];
  drops.forEach(([x, z, end], i) => {
    g.add(tube([[x, -0.3, z], [x * 1.15, -0.5, z + 0.04], [x * 1.05, end, z + 0.02]], 0.005, i % 3 === 0 ? m.accent : m.cyan, "live_cable_" + i, 40));
    const tip = mesh(new THREE.SphereGeometry(0.016, 20, 12), i % 3 === 0 ? m.cyan : m.accent, "cable_tip_" + i);
    tip.position.set(x * 1.05, end, z + 0.02); g.add(tip);
  });
  const w = new THREE.Group(); w.name = "asi_brain_neon";
  g.scale.setScalar(0.15); w.add(g);
  return w;
}

/** True for geometry shared across mounts (do not dispose it on unmount). */
export const isCachedGeometry = (g: THREE.BufferGeometry) => Object.values(geoCache).includes(g);
