import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { solidMaterial } from './solid.js';

export const DIAL = { y: 17, r0: 21, r1: 26, rm: 23.5 };
const TAU = Math.PI * 2;
// XII I II III IIII V VI VII VIII IX X XI
const RUIN = [0.1, 0.22, 0.62, 0.42, 0.16, 0.34, 0.5, 0.26, 0.14, 0.48, 0.72, 0.24];

export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const hourAngle = (h) => Math.PI / 2 - (h * Math.PI) / 6;

const clip = (poly, nx, ny, d) => {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    const da = nx * a[0] + ny * a[1] - d,
      db = nx * b[0] + ny * b[1] - d;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
};

/** Collects triangles and per-shard attributes */
class ChunkBuilder {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.piv = [];
    this.off = [];
    this.spin = [];
    this.surf = [];
    this.delay = [];
  }
  begin(meta) {
    this.m = meta;
  }
  tri(a, b, c, sa, sb, sc, type) {
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2],
      vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2];
    let nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l;
    ny /= l;
    nz /= l;
    const m = this.m;
    for (const [p, s] of [
      [a, sa],
      [b, sb],
      [c, sc],
    ]) {
      this.pos.push(...p);
      this.nor.push(nx, ny, nz);
      this.piv.push(...m.pivot);
      this.off.push(...m.off);
      this.spin.push(...m.spin);
      this.surf.push(s[0], s[1], type, m.group);
      this.delay.push(m.delay);
    }
  }
  /** Extrude a convex 2D polygon into a bevelled shard */
  prism(poly, map, half, bevel, edgeType, maxSeg = 0.7, faceType = 0) {
    let cx = 0,
      cy = 0;
    for (const p of poly) {
      cx += p[0];
      cy += p[1];
    }
    cx /= poly.length;
    cy /= poly.length;
    const ring = [],
      types = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length],
        L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 1e-4) continue;
      const n = Math.max(1, Math.ceil(L / maxSeg)),
        t = edgeType(a, b);
      for (let k = 0; k < n; k++) {
        ring.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
        types.push(t);
      }
    }
    let rad = 1e9;
    for (const p of ring) rad = Math.min(rad, Math.hypot(p[0] - cx, p[1] - cy));
    const f = 1 - Math.min(0.35, bevel / Math.max(rad, 0.05));
    const inn = ring.map((p) => [cx + (p[0] - cx) * f, cy + (p[1] - cy) * f]);
    const N = ring.length,
      h = half,
      hb = half - bevel;
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N,
        A = ring[i],
        B = ring[j],
        a = inn[i],
        b = inn[j],
        t = types[i];
      for (const s of [1, -1]) {
        const c0 = map(cx, cy, h * s),
          p0 = map(a[0], a[1], h * s),
          p1 = map(b[0], b[1], h * s),
          q0 = map(A[0], A[1], hb * s),
          q1 = map(B[0], B[1], hb * s);
        if (s > 0) {
          this.tri(c0, p0, p1, [cx, cy], a, b, faceType);
          this.tri(p0, q0, q1, a, A, B, t);
          this.tri(p0, q1, p1, a, B, b, t);
        } else {
          this.tri(c0, p1, p0, [cx, cy], b, a, faceType);
          this.tri(p0, q1, q0, a, B, A, t);
          this.tri(p0, p1, q1, a, b, B, t);
        }
      }
      const u0 = map(A[0], A[1], hb),
        u1 = map(B[0], B[1], hb),
        l0 = map(A[0], A[1], -hb),
        l1 = map(B[0], B[1], -hb);
      this.tri(u0, l0, l1, A, A, B, t);
      this.tri(u0, l1, u1, A, B, B, t);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry(),
      f = (n, a, s) => g.setAttribute(n, new THREE.BufferAttribute(new Float32Array(a), s));
    f('position', this.pos, 3);
    f('normal', this.nor, 3);
    f('aPivot', this.piv, 3);
    f('aOff', this.off, 3);
    f('aSpin', this.spin, 4);
    f('aSurf', this.surf, 4);
    f('aDelay', this.delay, 1);
    return g;
  }
}

function voronoi(sites, w, box, wrap) {
  const near = 7;
  return sites.map(([x, y], i) => {
    let poly = box(x, y);
    for (let j = 0; j < sites.length; j++) {
      if (j === i) continue;
      let sx = sites[j][0],
        sy = sites[j][1];
      if (wrap) {
        if (sx - x > w / 2) sx -= w;
        if (x - sx > w / 2) sx += w;
      }
      if (Math.abs(sx - x) > near) continue;
      const nx = sx - x,
        ny = sy - y;
      poly = clip(poly, nx, ny, (sx * sx + sy * sy - x * x - y * y) / 2);
      if (poly.length < 3) break;
    }
    return poly;
  });
}

export function buildMonument(shared) {
  const R = rng(1159),
    B = new ChunkBuilder(),
    { y: CY, r0, r1, rm } = DIAL;
  const W = TAU * rm;
  // Arc length -> world position (u runs clockwise, like the dial)
  const mapDial = (u, r, z) => {
    const a = Math.PI / 2 - u / rm;
    return [Math.cos(a) * r, CY + Math.sin(a) * r, z];
  };
  const axis = () => {
    const a = R() * TAU,
      z = R() * 2 - 1,
      s = Math.sqrt(1 - z * z);
    return [s * Math.cos(a), s * Math.sin(a), z];
  };
  const meta = (pivot, group, amt = 1) => {
    const dx = pivot[0],
      dy = pivot[1] - CY,
      l = Math.hypot(dx, dy) || 1,
      rx = dx / l,
      ry = dy / l;
    // Every hour is ruined differently: some only cracked, some already adrift
    const ruin = RUIN[group % 12],
      loose = R() < ruin ? 1 : 0,
      q = 0.1 + ruin * 0.35,
      far = loose * Math.pow(R(), 1.6);
    const a = R() - 0.5,
      b = R() - 0.5,
      c = R() - 0.5;
    const rad = (a * q + loose * a * 1.6 + far * (R() - 0.66) * 15) * amt,
      tan = (b * q + loose * b * 1.8 + far * (R() - 0.25) * 9) * amt,
      z = (c * q * 1.6 + loose * c * 2.4 + far * (R() - 0.5) * 17) * amt;
    return {
      pivot,
      group,
      delay: R(),
      off: [rx * rad + ry * tan, ry * rad - rx * tan, z],
      spin: [...axis(), (R() - 0.5) * (0.14 + ruin * 0.3 + loose * 2.2 + far * 7)],
    };
  };
  const hourOf = (u) => ((Math.round((u / W) * 12) % 12) + 12) % 12;

  // ---- Main ring: basalt shattered into Voronoi cells
  const sites = [],
    n = 330;
  while (sites.length < n) {
    const p = [R() * W, r0 + R() * (r1 - r0)];
    const min = 0.95 + R() * 0.5;
    if (
      sites.every((s) => {
        let d = Math.abs(s[0] - p[0]);
        d = Math.min(d, W - d);
        return Math.hypot(d, s[1] - p[1]) > min || R() < 0.004;
      })
    )
      sites.push(p);
  }
  const polys = voronoi(
    sites,
    W,
    (x) => [
      [x - 6, r0],
      [x + 6, r0],
      [x + 6, r1],
      [x - 6, r1],
    ],
    true,
  );
  polys.forEach((poly, i) => {
    if (poly.length < 3) return;
    const [u, r] = sites[i];
    B.begin(meta(mapDial(u, r, 0), hourOf(u)));
    const on = (a, b) =>
      (Math.abs(a[1] - r0) < 1e-3 && Math.abs(b[1] - r0) < 1e-3) ||
      (Math.abs(a[1] - r1) < 1e-3 && Math.abs(b[1] - r1) < 1e-3)
        ? 1
        : 2;
    B.prism(poly, mapDial, 0.8, 0.09, on);
  });
  // surf.x holds arc length here, convert it to an angle
  for (let i = 0; i < B.surf.length; i += 4) B.surf[i] /= rm;

  // ---- Thin gold rings, guard rails and sixty minute studs
  const arc = (u0, u1, ra, rb, zc, half, group, amt) => {
    B.begin(meta(mapDial((u0 + u1) / 2, (ra + rb) / 2, zc), group, amt));
    const m = (u, r, z) => mapDial(u, r, z + zc);
    B.prism(
      [
        [u0, ra],
        [u1, ra],
        [u1, rb],
        [u0, rb],
      ],
      m,
      half,
      Math.min(half, (rb - ra) / 2) * 0.45,
      () => 3,
      1.0,
      3,
    );
  };
  const ringOf = (ra, rb, zc, half, pieces, amt, skip = 0) => {
    for (let h = 0; h < 12; h++) {
      const s = ((h - 0.5) / 12) * W,
        L = W / 12;
      let c = s;
      const cuts = Array.from({ length: pieces - 1 }, () => R())
        .sort((a, b) => a - b)
        .map((t) => s + (0.06 + t * 0.88) * L)
        .concat(s + L);
      for (const e of cuts) {
        if (e - c > 0.25 && R() >= skip) arc(c, e, ra, rb, zc, half, h, amt);
        c = e;
      }
    }
  };
  for (const z of [0.86, -0.86]) {
    ringOf(21.02, 21.3, z, 0.13, 4, 1);
    ringOf(25.7, 25.98, z, 0.13, 4, 1);
  }
  ringOf(19.72, 19.84, 0, 0.06, 3, 1.3);
  ringOf(27.55, 27.72, 0, 0.09, 3, 1.4);
  for (let i = 0; i < 60; i++) {
    const u = (i / 60) * W,
      big = i % 5 === 0,
      w = big ? 0.42 : 0.12,
      h = Math.round(i / 5) % 12;
    arc(u - w / 2, u + w / 2, 26.35, big ? 27.25 : 26.95, 0, big ? 0.34 : 0.12, h, 1.2);
    if (big) arc(u - 0.05, u + 0.05, 17.9, 19.4, 0, 0.05, h, 1.6);
  }

  // ---- The stone steps to the singularity
  const steps = 17;
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1),
      z0 = 35.5 - i * 1.98 - t * t * 3,
      w = 5.4 - t * 1.9,
      d = 1.72,
      y0 = 0.28 + Math.pow(t, 1.75) * 12.2;
    const m = (u, v, k) => [u, y0 + k, z0 - v];
    const cnt = i === 0 ? 5 : 3 + ((R() * 4) | 0);
    const ss = Array.from({ length: cnt }, () => [(R() - 0.5) * w, (R() - 0.5) * d]);
    const ps = voronoi(
      ss,
      100,
      () => [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [w / 2, d / 2],
        [-w / 2, d / 2],
      ],
      false,
    );
    ps.forEach((poly, k) => {
      if (poly.length < 3) return;
      const g = t * t,
        f = Math.pow(R(), 2);
      B.begin({
        pivot: m(ss[k][0], ss[k][1], 0),
        group: 12,
        delay: R(),
        spin: [...axis(), (R() - 0.5) * (0.12 + g * 3.2)],
        off: [
          (R() - 0.5) * (0.12 + g * 5) + ss[k][0] * (0.03 + g * 0.5),
          (R() - 0.5) * (0.06 + g * 3.4) + f * g * 3,
          (R() - 0.5) * (0.08 + g * 3) - g * f * 4,
        ],
      });
      B.prism(
        poly,
        m,
        0.24 + (1 - t) * 0.1,
        0.045,
        (a, b) => {
          const e = (q, c, L) => Math.abs(Math.abs(q[c]) - L / 2) < 1e-3;
          return (e(a, 0, w) && e(b, 0, w)) || (e(a, 1, d) && e(b, 1, d)) ? 4 : 2;
        },
        1.2,
        4,
      );
    });
  }

  const mesh = new THREE.Mesh(
    B.geometry(),
    solidMaterial(shared, { chunked: true, dial: true, params: { flatShading: false } }),
  );
  mesh.frustumCulled = false;
  return mesh;
}

// ---- Roman numerals: hand-drawn serif glyphs, only I, V and X are needed
const H = 3;
const glyphs = {
  I: {
    w: 1.02,
    polys: [
      [
        [-0.5, 0],
        [0.5, 0],
        [0.5, 0.13],
        [0.25, 0.3],
        [0.25, H - 0.3],
        [0.5, H - 0.13],
        [0.5, H],
        [-0.5, H],
        [-0.5, H - 0.13],
        [-0.25, H - 0.3],
        [-0.25, 0.3],
        [-0.5, 0.13],
      ],
    ],
  },
  V: {
    w: 2.0,
    polys: [
      [
        [-0.92, H],
        [-0.34, H],
        [0.19, 0.92],
        [0.66, H],
        [0.86, H],
        [0.09, 0],
        [-0.07, 0],
      ],
      [
        [-1.12, H - 0.13],
        [-0.14, H - 0.13],
        [-0.14, H],
        [-1.12, H],
      ],
      [
        [0.42, H - 0.13],
        [1.06, H - 0.13],
        [1.06, H],
        [0.42, H],
      ],
    ],
  },
  X: {
    w: 2.05,
    polys: [
      [
        [-0.92, H],
        [-0.34, H],
        [0.94, 0],
        [0.36, 0],
      ],
      [
        [0.62, H],
        [0.82, H],
        [-0.62, 0],
        [-0.82, 0],
      ],
      [
        [-1.1, H - 0.13],
        [-0.14, H - 0.13],
        [-0.14, H],
        [-1.1, H],
      ],
      [
        [0.36, H - 0.13],
        [1.04, H - 0.13],
        [1.04, H],
        [0.36, H],
      ],
      [
        [-1.04, 0],
        [-0.36, 0],
        [-0.36, 0.13],
        [-1.04, 0.13],
      ],
      [
        [0.14, 0],
        [1.12, 0],
        [1.12, 0.13],
        [0.14, 0.13],
      ],
    ],
  },
};
export const ROMAN = ['', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export function numeralGeometry(h) {
  const str = ROMAN[h];
  let x = 0;
  const parts = [];
  for (const ch of str) {
    const g = glyphs[ch];
    for (const poly of g.polys) {
      const sh = new THREE.Shape(poly.map((p) => new THREE.Vector2(p[0] + x + g.w / 2, p[1])));
      parts.push(
        new THREE.ExtrudeGeometry(sh, {
          depth: 1.95,
          bevelEnabled: true,
          bevelSize: 0.035,
          bevelThickness: 0.05,
          bevelSegments: 2,
          curveSegments: 1,
        }),
      );
    }
    x += g.w * 1.04;
  }
  const geo = mergeGeometries(parts);
  parts.forEach((p) => p.dispose());
  const sx = Math.min(1, 4.6 / x);
  geo.translate(-x / 2, -H / 2, -0.975);
  geo.scale(sx * 0.92, 0.92, 1);
  return geo;
}

export function buildHands(shared) {
  const extrude = (s) => {
    const g = new THREE.ExtrudeGeometry(s, {
      depth: 0.16,
      bevelEnabled: true,
      bevelSize: 0.04,
      bevelThickness: 0.06,
      bevelSegments: 2,
      curveSegments: 28,
    });
    g.translate(0, 0, -0.08);
    const m = new THREE.Mesh(g, solidMaterial(shared, { metal: true }));
    m.position.set(0, DIAL.y, 0);
    m.frustumCulled = false;
    return m;
  };
  // Minute hand: a very thin lance
  const lance = (r0, r1, w) => {
    const s = new THREE.Shape(),
      L = r1 - r0;
    s.moveTo(-0.012, r0);
    s.lineTo(0.012, r0);
    s.quadraticCurveTo(0.03, r0 + L * 0.45, w * 0.5, r0 + L * 0.8);
    s.lineTo(0, r1);
    s.lineTo(-w * 0.5, r0 + L * 0.8);
    s.quadraticCurveTo(-0.03, r0 + L * 0.45, -0.012, r0);
    return extrude(s);
  };
  const mk = (r0, r1, w, moon) => {
    // Breguet-style hand, its inner end drawn into a thread by the hole
    const s = new THREE.Shape(),
      L = r1 - r0,
      mr = moon,
      mc = r1 - L * 0.24;
    s.moveTo(-0.012, r0);
    s.lineTo(0.012, r0);
    s.bezierCurveTo(0.03, r0 + L * 0.2, w * 0.5, r0 + L * 0.35, w * 0.5, mc - mr * 0.98);
    s.absarc(0, mc, mr, -Math.PI / 2 + 0.25, Math.PI / 2 - 0.22, false);
    s.lineTo(w * 0.42, mc + mr);
    s.lineTo(0, r1);
    s.lineTo(-w * 0.42, mc + mr);
    s.absarc(0, mc, mr, Math.PI / 2 + 0.22, Math.PI * 1.5 - 0.25, false);
    s.bezierCurveTo(-w * 0.5, r0 + L * 0.35, -0.03, r0 + L * 0.2, -0.012, r0);
    const hole = new THREE.Path();
    hole.absarc(mr * 0.12, mc, mr * 0.66, 0, TAU, true);
    s.holes.push(hole);
    return extrude(s);
  };
  const hour = mk(6.4, 16.6, 0.5, 1.05),
    minute = lance(6.4, 20.4, 0.62);
  hour.position.z = 0.32;
  minute.position.z = 0.62;
  return { hour, minute };
}
