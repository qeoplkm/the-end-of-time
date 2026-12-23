import * as THREE from 'three';

const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt));

/** Orbit camera: inertia, horizon limit, hold to reverse time, tap to pick, two-finger pinch */
export class Rig {
  constructor(camera, el) {
    this.camera = camera;
    this.el = el;
    this.target = new THREE.Vector3(0, 15.6, 0);
    this.az = 0.62;
    this.el_ = -0.05;
    this.dist = 104;
    this.goal = { az: 0.62, el: -0.05, dist: 104 };
    this.lambda = 0.9;
    this.vAz = 0;
    this.vEl = 0;
    this.enabled = false;
    this.min = 23;
    this.max = 98;
    this.ndc = new THREE.Vector2(9, 9);
    this.speed = 0;
    this.idle = 0;
    this.parallax = new THREE.Vector2();
    this.held = false;
    this.dragging = false;
    this.shake = 0;
    this.drift = 1;
    this.t = 0;
    this.on = { tap() {}, hold() {}, move() {} };
    const pts = new Map();
    let start = null,
      timer = 0,
      pinch = 0;
    const setN = (e) => {
      const r = el.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * 2 - 1,
        y = -((e.clientY - r.top) / r.height) * 2 + 1;
      this.speed = Math.min(3, this.speed + Math.hypot(x - this.ndc.x, y - this.ndc.y) * 6);
      this.ndc.set(x, y);
    };
    const endHold = () => {
      clearTimeout(timer);
      if (this.held) {
        this.held = false;
        this.on.hold(false);
      }
    };
    el.addEventListener('pointerdown', (e) => {
      if (e.button) return;
      el.setPointerCapture?.(e.pointerId);
      setN(e);
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      this.idle = 0;
      if (pts.size === 1) {
        start = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
        this.vAz = this.vEl = 0;
        clearTimeout(timer);
        timer = setTimeout(() => {
          if (start && !start.moved && this.enabled) {
            this.held = true;
            this.on.hold(true);
          }
        }, 340);
      } else {
        endHold();
        start && (start.moved = true);
        const p = [...pts.values()];
        pinch = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
      }
    });
    el.addEventListener('pointermove', (e) => {
      setN(e);
      this.on.move();
      const p = pts.get(e.pointerId);
      if (!p) return;
      const dx = e.clientX - p[0],
        dy = e.clientY - p[1];
      p[0] = e.clientX;
      p[1] = e.clientY;
      this.idle = 0;
      if (pts.size === 2) {
        const q = [...pts.values()],
          d = Math.hypot(q[0][0] - q[1][0], q[0][1] - q[1][1]);
        if (pinch && this.enabled) this.zoom((pinch - d) * 0.006);
        pinch = d;
        return;
      }
      if (start && !start.moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 7) {
        start.moved = true;
        if (!this.held) clearTimeout(timer);
      }
      if (start?.moved && this.enabled) {
        this.dragging = true;
        el.style.cursor = 'grabbing';
        const k = 3.1 / el.clientHeight;
        this.goal.az -= dx * k;
        this.goal.el += dy * k * 0.7;
        this.vAz = -dx * k;
        this.clamp();
      }
    });
    const up = (e) => {
      if (!pts.delete(e.pointerId)) return;
      if (pts.size) return;
      const s = start;
      start = null;
      clearTimeout(timer);
      const was = this.held;
      endHold();
      if (this.dragging) {
        this.goal.az += this.vAz * 5;
        this.dragging = false;
        el.style.cursor = '';
      }
      if (s && !s.moved && !was && this.enabled) {
        setN(e);
        this.on.tap(e);
      }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', () => {
      if (!pts.size) this.ndc.set(9, 9);
    });
    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (this.enabled) {
          this.zoom(THREE.MathUtils.clamp(e.deltaY * (e.deltaMode ? 16 : 1), -120, 120) * 0.0014);
          this.idle = 0;
        }
      },
      { passive: false },
    );
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  zoom(k) {
    this.goal.dist = THREE.MathUtils.clamp(this.goal.dist * Math.exp(k), this.min, this.max);
    this.clamp();
  }
  nudge(az, el) {
    this.goal.az += az;
    this.goal.el += el;
    this.idle = 0;
    this.clamp();
  }
  clamp() {
    const lo = Math.asin(THREE.MathUtils.clamp((1.7 - this.target.y) / this.goal.dist, -1, 1));
    this.goal.el = THREE.MathUtils.clamp(this.goal.el, lo, 1.08);
  }
  /** Search for a camera pose that is sure to put a world position in frame, then glide there */
  lookToward(p) {
    const c = this.probe || (this.probe = this.camera.clone()),
      v = new THREE.Vector3(),
      base = Math.atan2(p.x, p.z),
      g = this.goal;
    let best = null;
    c.copy(this.camera);
    c.clearViewOffset();
    for (const dist of [62, 74, 86, 98].map((d) => Math.min(this.max, this.fit(d))))
      for (const el of [-0.2, -0.1, 0.02, 0.16])
        for (const off of [0, 0.2, -0.2, 0.42, -0.42]) {
          const e = Math.max(el, Math.asin(THREE.MathUtils.clamp((1.7 - this.target.y) / dist, -1, 1))),
            a = base + off,
            k = Math.cos(e) * dist;
          c.position.set(
            this.target.x + Math.sin(a) * k,
            this.target.y + Math.sin(e) * dist,
            this.target.z + Math.cos(a) * k,
          );
          c.lookAt(this.target);
          c.updateMatrixWorld();
          const near = c.position.distanceTo(p);
          v.copy(p).project(c);
          const out = Math.max(0, Math.abs(v.x) - 0.55) + Math.max(0, v.y - 0.62) + Math.max(0, -0.42 - v.y); // keep the bottom clear for captions and the dial
          const turn = Math.abs(((((a - g.az + Math.PI * 3) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI);
          const cost =
            out * 40 +
            Math.max(0, 24 - near) * 0.25 +
            Math.abs(dist - 74) * 0.012 +
            Math.abs(e + 0.1) * 0.5 +
            turn * 0.12;
          if (!best || cost < best.cost) best = { cost, a, e, dist };
        }
    let d = (best.a - g.az) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    g.az += d;
    g.el = best.e;
    g.dist = best.dist;
    this.clamp();
    this.lambda = 2.2;
    this.idle = 0;
  }
  update(dt) {
    this.t += dt;
    this.idle += dt;
    this.speed *= Math.exp(-dt * 3.2);
    const g = this.goal;
    this.clamp();
    if (this.enabled && !this.dragging && this.idle > 7) g.az += dt * 0.011 * this.drift;
    if (this.dragging) this.lambda = 7;
    else this.lambda = damp(this.lambda, 2.6, 1.2, dt);
    this.az = damp(this.az, g.az, this.lambda, dt);
    this.el_ = damp(this.el_, g.el, this.lambda, dt);
    this.dist = damp(this.dist, g.dist, this.lambda, dt);
    const inside = Math.abs(this.ndc.x) <= 1 ? this.ndc : { x: 0, y: 0 };
    this.parallax.x = damp(this.parallax.x, inside.x, 1.4, dt);
    this.parallax.y = damp(this.parallax.y, inside.y, 1.4, dt);
    const az = this.az - this.parallax.x * 0.028 + Math.sin(this.t * 0.11) * 0.01 * this.drift,
      el = this.el_ + this.parallax.y * -0.012 + Math.sin(this.t * 0.17) * 0.004 * this.drift;
    const c = this.camera,
      ce = Math.cos(el);
    c.position.set(
      this.target.x + Math.sin(az) * ce * this.dist,
      this.target.y + Math.sin(el) * this.dist,
      this.target.z + Math.cos(az) * ce * this.dist,
    );
    if (c.position.y < 1.5) c.position.y = 1.5;
    if (this.shake > 0.001) {
      const s = this.shake;
      c.position.x += Math.sin(this.t * 61) * s;
      c.position.y += Math.sin(this.t * 73 + 1) * s;
      this.shake *= Math.exp(-dt * 2.4);
    }
    c.up.set(0, 1, 0);
    c.lookAt(this.target);
    c.updateMatrixWorld();
  }
}
