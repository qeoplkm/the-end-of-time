import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { solidMaterial } from './solid.js';
import { DIAL, rng } from './monument.js';

const TAU = Math.PI * 2;

function gearGeometry(r, teeth, spokes, depth, broken = 0, seed = 1) {
  const R = rng(seed),
    s = new THREE.Shape(),
    tip = r * 1.0,
    root = r * (1 - 2.1 / teeth),
    st = TAU / teeth;
  let first = true;
  for (let i = 0; i < teeth; i++) {
    const a = i * st,
      chip = R() < broken ? 0.35 + R() * 0.4 : 1;
    const rt = root + (tip - root) * chip;
    for (const [da, rr] of [
      [0, root],
      [0.22, root],
      [0.36, rt],
      [0.64, rt],
      [0.78, root],
    ]) {
      const x = Math.cos(a + da * st) * rr,
        y = Math.sin(a + da * st) * rr;
      first ? s.moveTo(x, y) : s.lineTo(x, y);
      first = false;
    }
  }
  s.closePath();
  const rimIn = root * 0.8,
    hub = r * 0.22,
    half = (0.055 * r) / rimIn;
  for (let i = 0; i < spokes; i++) {
    if (R() < broken * 0.5) continue;
    const a0 = (i / spokes) * TAU,
      a1 = ((i + 1) / spokes) * TAU,
      h = new THREE.Path();
    const hb = (0.055 * r) / hub,
      seg = 14;
    for (let k = 0; k <= seg; k++) {
      const a = a0 + half + (a1 - a0 - 2 * half) * (k / seg);
      const x = Math.cos(a) * rimIn,
        y = Math.sin(a) * rimIn;
      k ? h.lineTo(x, y) : h.moveTo(x, y);
    }
    for (let k = seg; k >= 0; k--) {
      const a = a0 + hb + (a1 - a0 - 2 * hb) * (k / seg);
      h.lineTo(Math.cos(a) * hub, Math.sin(a) * hub);
    }
    s.holes.push(h);
  }
  const c = new THREE.Path();
  c.absarc(0, 0, r * 0.09, 0, TAU, true);
  s.holes.push(c);
  const b = Math.min(0.12, depth * 0.2);
  const body = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelSize: b,
    bevelThickness: b,
    bevelSegments: 2,
    curveSegments: 32,
  });
  body.translate(0, 0, -depth / 2);
  return body;
}

function springGeometry(r0, r1, turns, width) {
  // A broken mainspring: a flat ribbon on an Archimedean spiral, pulled loose at the end
  const N = 420,
    pos = [],
    idx = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N,
      a = t * turns * TAU,
      r = r0 + (r1 - r0) * Math.pow(t, 1.25),
      lift = Math.pow(t, 3) * 5.5,
      tk = 0.07;
    for (const [dr, dz] of [
      [-tk, -width],
      [tk, -width],
      [tk, width],
      [-tk, width],
    ])
      pos.push(Math.cos(a) * (r + dr), Math.sin(a) * (r + dr), dz + lift);
    if (i < N)
      for (let k = 0; k < 4; k++) {
        const A = i * 4 + k,
          B = i * 4 + ((k + 1) % 4),
          C = A + 4,
          D = B + 4;
        idx.push(A, B, C, B, D, C);
      }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g = g.toNonIndexed();
  g.computeVertexNormals();
  return g;
}

export function buildRelics(shared) {
  const group = new THREE.Group(),
    stone = solidMaterial(shared),
    gold = solidMaterial(shared, { metal: true });
  // [radius, teeth, spokes, thickness, x, y, z, tilt x, tilt y, tilt z, gold?]
  const defs = [
    [7.5, 34, 6, 1.0, -40, 2.4, 8, -0.22, 0.62, 0.2],
    [4.2, 22, 5, 0.7, -33, 0.6, 20, -1.12, 0.3, 0.5],
    [10.5, 44, 7, 1.4, 46, 3.0, -16, 0.18, -0.75, 0.9],
    [3.4, 20, 5, 0.55, 27, 0.7, 14, 0.35, -0.7, 0.1, 1],
    [5.4, 28, 6, 0.8, 21, -0.4, -34, -0.9, 0.2, 0],
    [8.4, 38, 6, 1.1, -28, 3.6, -44, 0.12, 0.42, 0.3],
    [2.6, 18, 4, 0.45, -19.5, 0.5, 21, -0.72, 0.35, 1.0, 1],
    [6.0, 30, 5, 0.9, 62, 1.6, 22, 0.1, -1.15, 0.4],
    [5.0, 26, 6, 0.8, -66, 1.2, -14, 0.1, 1.1, 0.4],
    // Giant gears in the haze give the scene its scale
    [44, 60, 8, 5, -170, 6, -190, 0.05, 0.62, 0.1],
    [62, 72, 9, 7, 205, 2, -250, -0.03, -0.55, 0.4],
    [36, 52, 7, 4, 190, 8, 150, 0.04, 0.9, 0.2],
    [50, 64, 8, 6, -150, -4, 210, 0.02, -0.7, 0.9],
  ];
  const spin = [];
  defs.forEach((d, i) => {
    const [r, teeth, sp, dep, x, y, z, rx, ry, rz, au] = d;
    const m = new THREE.Mesh(gearGeometry(r, teeth, sp, dep, 0.16, 40 + i), au ? gold : stone);
    const holder = new THREE.Group();
    holder.position.set(x, y, z);
    holder.rotation.set(rx, ry, 0);
    m.rotation.z = rz;
    holder.add(m);
    group.add(holder);
    spin.push({ m, base: rz, rate: ((i % 2 ? -1 : 1) * 1.6) / r });
  });

  const sp2 = new THREE.Mesh(springGeometry(0.5, 6.5, 7, 0.6), stone);
  sp2.position.set(-22, 1.0, -30);
  sp2.rotation.set(-0.5, 0.9, 0.3);
  group.add(sp2);

  // Ecliptic ring: thin, tilted 23.5 degrees, passing through the sea
  const ecl = new THREE.Group();
  ecl.position.y = DIAL.y;
  ecl.rotation.set(1.22, 0.0, -0.41);
  const parts = [];
  const R = rng(77);
  for (let i = 0; i < 24; i++) {
    if ([4, 11, 12, 19].includes(i)) continue;
    const t = new THREE.TorusGeometry(31.5, 0.085, 8, 18, TAU / 24 - 0.012);
    t.rotateZ((i / 24) * TAU);
    parts.push(t.toNonIndexed());
  }
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU,
      big = i % 6 === 0;
    if (R() < 0.12) continue;
    const b = new THREE.BoxGeometry(big ? 1.1 : 0.45, 0.05, 0.05);
    b.translate(31.5 - (big ? 0.55 : 0.22), 0, 0);
    b.rotateZ(a);
    parts.push(b.toNonIndexed());
  }
  for (const [a, r] of [
    [0.7, 0.62],
    [2.5, 0.42],
    [3.6, 0.85],
    [5.3, 0.5],
  ]) {
    const s = new THREE.SphereGeometry(r, 32, 20);
    s.translate(Math.cos(a) * 31.5, Math.sin(a) * 31.5, 0);
    parts.push(s.toNonIndexed());
  }
  const eclMesh = new THREE.Mesh(mergeGeometries(parts), gold);
  eclMesh.frustumCulled = false;
  ecl.add(eclMesh);
  group.add(ecl);

  return {
    group,
    update(clock) {
      for (const s of spin) s.m.rotation.z = s.base + clock * s.rate;
      eclMesh.rotation.z = clock * 0.012;
    },
  };
}
