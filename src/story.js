import * as THREE from 'three';
import { MOMENTS } from './moments.js';
import { numeralGeometry, hourAngle, DIAL } from './world/monument.js';
import { solidMaterial } from './world/solid.js';

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (t) => Math.max(0, Math.min(1, t));

/** Game state: the twelve numerals as they drift, get picked up and return home, then the finale */
export class Story {
  constructor(shared, { rig, sound, ui, water, sand, hands, reduced }) {
    Object.assign(this, { shared, rig, sound, ui, water, sand, hands, reduced });
    this.group = new THREE.Group();
    this.items = [];
    this.phase = 'title';
    this.queue = [];
    this.handH = -1 / 720;
    this.handM = -1 / 60;
    this.goalH = this.handH;
    this.goalM = this.handM; // one minute to midnight
    this.flowGoal = 1;
    this.time = 0;
    this.hover = null;
    this.finaleT = -1;
    const beamGeo = new THREE.PlaneGeometry(1, 1);
    beamGeo.translate(0, 0.5, 0);
    for (let h = 1; h <= 12; h++) {
      const mat = solidMaterial(shared, { metal: true });
      const mesh = new THREE.Mesh(numeralGeometry(h), mat);
      mesh.frustumCulled = false;
      const a = hourAngle(h),
        home = new THREE.Vector3(Math.cos(a) * DIAL.rm, DIAL.y + Math.sin(a) * DIAL.rm, 0),
        homeQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a - Math.PI / 2);
      const hit = new THREE.Mesh(new THREE.SphereGeometry(3.1, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
      const beam = new THREE.Mesh(
        beamGeo,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.CustomBlending,
          blendSrc: THREE.OneFactor,
          blendDst: THREE.OneFactor,
          blendSrcAlpha: THREE.ZeroFactor,
          blendDstAlpha: THREE.OneFactor,
          uniforms: { uA: { value: 0 }, uTime: shared.uClock },
          vertexShader: `varying vec2 vU; void main(){ vU=uv; vec4 o=modelMatrix*vec4(0.,0.,0.,1.); vec3 f=normalize(cameraPosition-o.xyz); vec3 s=normalize(vec3(f.z,0.,-f.x)); gl_Position=projectionMatrix*viewMatrix*vec4(o.xyz+s*position.x*2.4+vec3(0.,position.y*20.,0.),1.); }`,
          fragmentShader: `varying vec2 vU; uniform float uA,uTime; void main(){ float x=abs(vU.x-.5)*2.; float c=exp(-x*x*700.)*.5+exp(-x*x*14.)*.05*(1.-x); float y=pow(1.-vU.y,2.6); y*=.8+.2*sin(vU.y*30.-uTime*1.4); gl_FragColor=vec4(vec3(1.,.72,.42)*c*y*uA,1.); }`,
        }),
      );
      beam.frustumCulled = false;
      beam.renderOrder = 11;
      this.group.add(mesh, hit, beam);
      this.items.push({
        h,
        mesh,
        mat,
        hit,
        beam,
        home,
        homeQ,
        state: 'lost',
        t: 0,
        m: MOMENTS[h],
        glow: 0,
        seed: h * 1.7,
        from: new THREE.Vector3(),
        fromQ: new THREE.Quaternion(),
        hot: 0,
      });
    }
    this.ray = new THREE.Raycaster();
  }
  get restored() {
    return this.items.filter((i) => i.state === 'home').length;
  }
  get taken() {
    return this.items.filter((i) => i.state !== 'lost').length;
  }

  lostPose(it, clock, out, q) {
    if (it.m.orbit) {
      const a = clock * 0.16 + 1.1,
        l = new THREE.Vector3(Math.cos(a) * it.m.orbit, 0, Math.sin(a) * it.m.orbit);
      out.copy(l.applyMatrix3(this.shared.diskInv)).add(this.shared.uBH.value);
      q.setFromEuler(new THREE.Euler(0, -a + Math.PI / 2, Math.sin(clock * 0.3) * 0.2));
      return;
    }
    const b = it.m.pos[1] < 3 ? 0.18 : 0.75;
    out.set(...it.m.pos);
    out.y += Math.sin(clock * 0.55 + it.seed) * b;
    q.setFromEuler(
      new THREE.Euler(
        it.m.rot[0] + Math.sin(clock * 0.31 + it.seed) * 0.07,
        it.m.rot[1] + Math.sin(clock * 0.19 + it.seed) * 0.22,
        it.m.rot[2] + Math.cos(clock * 0.27 + it.seed) * 0.06,
      ),
    );
  }

  pick(ndc, camera) {
    if (this.phase !== 'play' || Math.abs(ndc.x) > 1) return null;
    this.ray.setFromCamera(ndc, camera);
    const hits = this.ray.intersectObjects(
      this.items.filter((i) => i.state === 'lost').map((i) => i.hit),
      false,
    );
    return hits.length ? this.items.find((i) => i.hit === hits[0].object) : null;
  }
  collect(it) {
    if (!it || it.state !== 'lost') return false;
    it.state = 'fly';
    it.t = 0;
    it.from.copy(it.mesh.position);
    it.fromQ.copy(it.mesh.quaternion);
    const out = it.from.clone().setY(it.from.y + 7),
      side = new THREE.Vector3(-it.from.z, 0, it.from.x).normalize().multiplyScalar(9);
    it.path = new THREE.CatmullRomCurve3(
      [
        it.from.clone(),
        out.add(side.clone().multiplyScalar(0.5)),
        it.from
          .clone()
          .lerp(it.home, 0.6)
          .add(side)
          .setY(Math.max(it.from.y, it.home.y) * 0.6 + 11),
        it.home.clone().add(new THREE.Vector3(0, 0, it.from.z >= 0 ? 9 : -9)),
        it.home.clone(),
      ],
      false,
      'centripetal',
    );
    this.sound.bell(it.h);
    this.water.drop(it.from.x, it.from.z, 1.6, 0.8);
    this.shock(it.from, 26);
    this.ui.caption(it.h);
    this.ui.mark(it.h, true);
    this.goalH = this.nearest(this.handH, it.h / 12);
    this.goalM = this.handM - (((this.handM % 1) + 1) % 1) + 2;
    return true;
  }
  nearest(cur, target) {
    let d = (target - cur) % 1;
    if (d > 0.5) d -= 1;
    if (d < -0.5) d += 1;
    return cur + d;
  }
  shock(p, amp) {
    this.sand.u.uShock.value.set(p.x, p.y, p.z, 0.5);
    this.sand.u.uShockA.value = amp;
  }

  update(dt, clock, camera) {
    const S = this.shared,
      P = new THREE.Vector3(),
      Q = new THREE.Quaternion();
    this.time += dt;
    S.uFlow.value += (this.flowGoal - S.uFlow.value) * (1 - Math.exp(-dt * 3.2));
    const reversing = this.flowGoal < 0;
    let carrier = null;
    for (const it of this.items) {
      const idx = it.h % 12;
      let glowGoal = 0,
        beamGoal = 0;
      if (it.state === 'lost') {
        this.lostPose(it, clock, P, Q);
        it.mesh.position.copy(P);
        it.mesh.quaternion.copy(Q);
        it.hot += ((it === this.hover ? 1 : 0) - it.hot) * (1 - Math.exp(-dt * 7));
        glowGoal = 0.34 + 0.16 * Math.sin(this.time * 1.7 + it.seed) + it.hot * 1.5 + (it.ping > 0 ? 1.2 : 0);
        beamGoal = this.phase === 'play' ? 0.42 + it.hot * 1.8 + (it.ping > 0 ? 2.4 : 0) : 0.12;
        if (it.ping > 0) it.ping -= dt;
        it.mesh.scale.setScalar(1 + it.hot * 0.1);
        it.mesh.scale.z *= 0.32;
      } else if (it.state === 'fly') {
        it.t += dt / 3.3;
        const k = ease(clamp01(it.t));
        it.path.getPoint(k, P);
        it.mesh.position.copy(P);
        it.mesh.quaternion.slerpQuaternions(it.fromQ, it.homeQ, clamp01(k * 1.15));
        const roll = Math.sin(k * Math.PI) * 2.2;
        it.mesh.rotateY(roll);
        it.mesh.scale.set(1, 1, 0.32 + 0.9 * k * k);
        glowGoal = 2.4 * (1 - k * 0.6);
        carrier = it;
        if (it.t >= 1) {
          it.state = 'home';
          it.mesh.scale.set(1, 1, 1.22);
          it.mesh.position.copy(it.home);
          it.mesh.quaternion.copy(it.homeQ);
          S.uPulse.value[idx] = 2.4;
          this.sound.land(it.h);
          this.shock(it.home, 60);
          this.rig.shake = this.reduced ? 0 : 0.16;
          this.water.drop(it.home.x, 0, 3.0, 1.0);
          if (this.restored === 12) this.beginFinale();
        }
      } else glowGoal = 0.95 + S.uPulse.value[idx] * 0.8;
      it.glow += (glowGoal - it.glow) * (1 - Math.exp(-dt * 5));
      it.mat.userData.uGlow && (it.mat.userData.uGlow.value = it.glow);
      it.beam.material.uniforms.uA.value += (beamGoal - it.beam.material.uniforms.uA.value) * (1 - Math.exp(-dt * 3));
      it.beam.visible = it.beam.material.uniforms.uA.value > 0.004;
      if (it.state !== 'home') {
        it.beam.position.copy(it.mesh.position);
        it.hit.position.copy(it.mesh.position);
        it.hit.updateMatrixWorld();
      }
      const want = it.state === 'home' || this.phase === 'finale' || this.phase === 'dawn' ? 0 : reversing ? 0.06 : 1;
      const b = S.uBroken.value;
      b[idx] += (want - b[idx]) * (1 - Math.exp(-dt * (want < b[idx] ? 1.5 : 0.75)));
      S.uPulse.value[idx] *= Math.exp(-dt * 1.1);
      S.uMend.value[idx] += ((it.state === 'home' ? 1 : 0) - S.uMend.value[idx]) * (1 - Math.exp(-dt * 2));
    }
    const prog = this.restored / 12,
      sWant = this.phase === 'dawn' || this.phase === 'finale' ? 0 : reversing ? 0.05 : 1 - prog * 0.85;
    S.uBroken.value[12] += (sWant - S.uBroken.value[12]) * (1 - Math.exp(-dt * 1.2));
    S.uPulse.value[12] *= Math.exp(-dt);
    S.uMend.value[12] = Math.pow(prog, 3);
    S.uRestored.value += (prog - S.uRestored.value) * (1 - Math.exp(-dt));
    const A = this.sand.u.uAttract.value;
    if (carrier) A.set(carrier.mesh.position.x, carrier.mesh.position.y, carrier.mesh.position.z, 1);
    else A.w *= Math.exp(-dt * 5);
    const sh = this.sand.u;
    sh.uShock.value.w += dt * 26;
    sh.uShockA.value *= Math.exp(-dt * 1.5);
    this.finale(dt);
    // Clock hands
    if (this.phase === 'dawn' && this.dawnT > 4.5) {
      const d = new Date(),
        s = d.getSeconds() + d.getMilliseconds() / 1000,
        mm = (d.getMinutes() + s / 60) / 60,
        hh = ((d.getHours() % 12) + mm) / 12;
      this.goalM = this.nearest(this.handM, mm);
      this.goalH = this.nearest(this.handH, hh);
    }
    const hk = 1 - Math.exp(-dt * (this.phase === 'finale' ? 1.6 : 1.25));
    this.handH += (this.goalH - this.handH) * hk;
    this.handM += (this.goalM - this.handM) * hk;
    const tremble =
      this.phase === 'play' || this.phase === 'title'
        ? Math.sin(this.time * 23) * Math.pow(Math.max(0, Math.sin(this.time * 0.9)), 18) * 0.0016
        : 0;
    this.hands.hour.rotation.z = -this.handH * Math.PI * 2;
    this.hands.minute.rotation.z = -(this.handM + tremble) * Math.PI * 2;
  }

  beginFinale() {
    this.phase = 'finale';
    this.finaleT = 0;
    this.hover = null;
    this.flags = {};
  }
  once(k, t, fn) {
    if (this.finaleT >= t && !this.flags[k]) {
      this.flags[k] = 1;
      fn();
    }
  }
  finale(dt) {
    const S = this.shared,
      rig = this.rig;
    if (this.phase === 'dawn') {
      this.dawnT += dt;
      const t = this.dawnT,
        k = 1 - Math.exp(-t * 0.95);
      S.uBirth.value = Math.max(S.uBirth.value, clamp01(t * 3));
      S.uDiskScale.value = 0.05 + 1.12 * k;
      S.uGain.value = 1 + 5 * Math.exp(-t * 1.6);
      S.uCore.value = 0.62 + 9 * Math.exp(-t * 1.3);
      S.uHaze.value = 1 + 2.2 * Math.exp(-t * 0.8);
      S.uFlash.value *= Math.exp(-dt * 1.5);
      this.sand.u.uBurst.value = Math.exp(-t * 2.2) * 1.0;
      S.uFade.value = 0;
      this.flowGoal = 1;
      return;
    }
    if (this.phase !== 'finale') return;
    this.finaleT += dt;
    const t = this.finaleT;
    this.once('cam', 1.4, () => {
      rig.enabled = false;
      rig.lambda = 0.5;
      const a = Math.round(rig.goal.az / (Math.PI * 2)) * Math.PI * 2;
      rig.goal.az = a;
      rig.goal.el = -0.16;
      rig.goal.dist = rig.fit(58);
      this.ui.finale();
      this.goalH = Math.ceil(this.handH) + 2;
      this.goalM = Math.ceil(this.handM) + 24;
    });
    this.once('rise', 3.0, () => this.sound.riser(5.2));
    const c = clamp01((t - 3.0) / 5.2),
      c3 = c * c * c;
    if (t > 3) {
      this.sand.u.uSuck.value = c3;
      S.uGain.value = 1 + c3 * 2.6;
      S.uDiskScale.value = 1 - c3 * 0.93;
      S.uMass.value = Math.max(0.0, 1 - Math.pow(c, 7));
      rig.shake = this.reduced ? 0 : Math.max(rig.shake, c3 * 0.2);
      this.spin = 1 + c3 * 9;
    }
    if (t > 8.2) {
      S.uGain.value = 0;
      S.uFade.value = clamp01((t - 8.2) / 0.06);
    }
    this.once('zero', 8.9, () => this.ui.zero(true));
    this.once('zero2', 10.7, () => this.ui.zero(false));
    if (t > 11.6) {
      this.phase = 'dawn';
      this.dawnT = 0;
      this.spin = 1;
      S.uFade.value = 0;
      S.uFlash.value = this.reduced ? 0.25 : 1;
      S.uMass.value = 0;
      S.uBirth.value = 0.6;
      this.sand.u.uSuck.value = 0;
      this.sound.dawn();
      this.shock(S.uBH.value, 120);
      for (let i = 0; i < 5; i++) this.water.drop((i - 2) * 9, 4, 5, 1.4);
      for (let i = 0; i < 13; i++) S.uPulse.value[i] = 2;
      rig.shake = this.reduced ? 0 : 0.6;
      this.ui.dawn();
      rig.goal.dist = rig.fit(72);
      rig.goal.el = -0.17;
      rig.lambda = 0.35;
      setTimeout(() => {
        rig.enabled = true;
      }, 6500);
    }
  }
  restart() {
    const S = this.shared;
    for (const it of this.items) {
      it.state = 'lost';
      it.t = 0;
      it.hot = 0;
      S.uPulse.value[it.h % 12] = 0;
    }
    S.uBirth.value = 0;
    S.uMass.value = 1;
    S.uDiskScale.value = 1;
    S.uGain.value = 1;
    S.uCore.value = 0;
    S.uFlash.value = 0;
    S.uFade.value = 0;
    S.uHaze.value = 1;
    this.sand.u.uInit.value = 1;
    this.sand.u.uBurst.value = 0;
    this.sand.u.uSuck.value = 0;
    this.goalH = this.handH = -1 / 720;
    this.goalM = this.handM = -1 / 60;
    this.phase = 'play';
    this.finaleT = -1;
    this.flowGoal = 1;
    this.sound.reset();
  }
}
