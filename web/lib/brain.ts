// .asi hero brain: three.js scene for the cobalt brain (design handoff "Hero - Cobalt Brain").
import * as THREE from "three";
import { buildCobaltBrain, isCachedGeometry } from "./brain3d";

/** Mounts the scene into `canvas` (sized by its parent) and returns a cleanup function. */
export function mountBrain(canvas: HTMLCanvasElement) {
  const host = canvas.parentElement ?? canvas;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.01, 50);

  scene.add(new THREE.HemisphereLight(0xdfe3ff, 0x0c1596, 0.8));
  const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(4, 7, 5); scene.add(key);
  const fill = new THREE.DirectionalLight(0xfff4e6, 0.5); fill.position.set(-5, 3, -4); scene.add(fill);
  const rim = new THREE.DirectionalLight(0xff6a3d, 2.0); rim.position.set(-4, 2, -5); scene.add(rim);
  const cool = new THREE.DirectionalLight(0x3c8cff, 1.3); cool.position.set(5, -1, -3); scene.add(cool);
  const cursorLight = new THREE.PointLight(0xff8a5c, 0, 0.6, 1.6); scene.add(cursorLight);

  const model = buildCobaltBrain();
  // Frame on the brain body only; cables hang below the frame.
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model.getObjectByName("brain")!);
  model.position.sub(box.getCenter(new THREE.Vector3()));
  const pivot = new THREE.Group(); pivot.add(model); scene.add(pivot);
  const radius = box.getBoundingSphere(new THREE.Sphere()).radius;
  const dist = (radius / Math.tan((camera.fov * Math.PI) / 360)) * 0.92;
  camera.position.set(0, radius * 0.12, dist); camera.lookAt(0, 0, 0);

  const glows: THREE.MeshStandardMaterial[] = [];
  const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>();
  model.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const mat = o.material as THREE.MeshStandardMaterial;
    geos.add(o.geometry); mats.add(mat);
    if (/glow/.test(mat.name) && !glows.includes(mat)) glows.push(mat);
  });

  const fit = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  };
  const ro = new ResizeObserver(fit); ro.observe(host); fit();

  // Pointer, normalized to the brain box: motion is strongest near the brain and eases off far away.
  const target = { x: 0, y: 0, near: 0 }, cur = { x: 0, y: 0, near: 0 };
  let active = false;
  const clamp = (v: number) => Math.max(-1.4, Math.min(1.4, v));
  const onMove = (e: PointerEvent) => {
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nx = ((e.clientX - r.left) / r.width) * 2 - 1, ny = ((e.clientY - r.top) / r.height) * 2 - 1;
    target.x = clamp(nx); target.y = clamp(ny);
    target.near = Math.max(0, 1 - Math.hypot(nx, ny * 1.2) / 0.9);
    active = true;
  };
  const onLeave = () => { target.x = 0; target.y = 0; target.near = 0; active = false; };
  window.addEventListener("pointermove", onMove);
  document.addEventListener("pointerleave", onLeave);

  let visible = true;
  const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; }); io.observe(host);

  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  const lightSphere = new THREE.Sphere(new THREE.Vector3(), radius * 0.75);
  const t0 = performance.now();
  let raf = 0;
  const frame = () => {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) return;
    const t = (performance.now() - t0) / 1000, k = reduce ? 1 : 0.06;
    cur.x += (target.x - cur.x) * k; cur.y += (target.y - cur.y) * k;
    cur.near += (target.near - cur.near) * (reduce ? 1 : 0.08);
    const idle = reduce ? 0 : Math.sin(t * 0.25) * 0.35;
    pivot.rotation.y = -Math.PI / 2 + idle * (active ? 0.25 : 0.5) + cur.x * 0.5;
    pivot.rotation.x = cur.y * 0.32;
    pivot.rotation.z = -cur.x * 0.06;
    pivot.position.x = cur.x * radius * 0.06;
    pivot.position.y = (reduce ? 0 : Math.sin(t * 1.1) * radius * 0.015) - cur.y * radius * 0.04;
    const pulse = reduce ? 0 : 0.15 * Math.sin(t * 2.4);
    for (const m of glows) m.emissiveIntensity = 1 + pulse + cur.near * 1.4;
    // Put the cursor light where the pointer would hit a sphere around the brain.
    ndc.set(cur.x, -cur.y); ray.setFromCamera(ndc, camera);
    if (ray.ray.intersectSphere(lightSphere, hit)) { cursorLight.position.copy(hit).multiplyScalar(1.15); cursorLight.distance = radius * 1.4; }
    cursorLight.intensity = cur.near * 0.35;
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(frame);

  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect(); io.disconnect();
    window.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerleave", onLeave);
    for (const g of geos) if (!isCachedGeometry(g)) g.dispose();
    for (const m of mats) m.dispose();
    renderer.dispose();
  };
}
