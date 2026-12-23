import * as THREE from 'three';
import { Pipeline } from './render/pipeline.js';
import { makeNoise, makeSky, makeEnv } from './render/textures.js';
import { buildMonument, buildHands, DIAL } from './world/monument.js';
import { buildRelics } from './world/relics.js';
import { buildTraveler } from './world/traveler.js';
import { buildWater } from './world/water.js';
import { buildSand } from './world/sand.js';
import { Rig } from './controls.js';
import { Story } from './story.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';

const ui = new UI(),
  sound = new Sound(),
  canvas = document.querySelector('#stage');
const query = new URLSearchParams(location.search),
  reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const nextFrame = () => new Promise((r) => setTimeout(r, 30));

async function boot() {
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
    depth: false,
  });
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float'))
    throw new Error('float');
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.info.autoReset = false;
  const coarse = matchMedia('(pointer: coarse)').matches,
    q = query.get('q') || (coarse ? 'low' : 'high');
  const Q = q === 'low' ? { dpr: 1.25, bh: 0.42, sand: 192, steps: 84 } : { dpr: 1.6, bh: 0.72, sand: 400, steps: 116 };

  // Tilt the accretion disk slightly so the frame gets a diagonal
  const tilt = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.05, 0, -0.21)),
    toDisk = new THREE.Matrix3().setFromMatrix4(tilt.clone().invert());
  await nextFrame();
  const V = (value) => ({ value });
  const shared = {
    uBH: V(new THREE.Vector3(0, DIAL.y, 0)),
    uRs: V(2.0),
    uDisk: V(toDisk),
    uMass: V(1),
    uDiskT: V(40),
    uDiskScale: V(1),
    uGain: V(1),
    uCore: V(0),
    uBirth: V(0),
    uHaze: V(1),
    uHazeDir: V(new THREE.Vector3(0, 0, -1)),
    uFrame: V(0),
    uTime: V(0),
    uClock: V(0),
    uFlow: V(1),
    uRestored: V(0),
    uBroken: V(new Array(13).fill(1)),
    uPulse: V(new Array(13).fill(0)),
    uMend: V(new Array(13).fill(0)),
    uFlash: V(0),
    uFade: V(1),
    uNoise: V(makeNoise(renderer)),
    uSky0: V(null),
    uSky1: V(null),
    diskInv: new THREE.Matrix3().setFromMatrix4(tilt),
  };
  shared.uSky0.value = makeSky(renderer, 0);
  await nextFrame();
  shared.uSky1.value = makeSky(renderer, 1);
  await nextFrame();

  const scene = new THREE.Scene();
  scene.environment = makeEnv(renderer);
  scene.environmentIntensity = 0.55;
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 5000);
  // The Doppler shift lights the stone too: ice-white on the approaching side, ember on the receding one
  const lights = [
    [-11, 3, 9, 0xcfdcf2, 1.0],
    [11, -2, 9, 0xff8243, 0.62],
    [11, -2, -9, 0xcfdcf2, 1.0],
    [-11, 3, -9, 0xff8243, 0.62],
  ].map(([x, y, z, c, i]) => {
    const l = new THREE.PointLight(c, 1, 0, 1.25);
    l.position.set(x, DIAL.y + y, z);
    l.userData.i = i * 62;
    scene.add(l);
    return l;
  });
  const moon = new THREE.DirectionalLight(0x9fb0c4, 0.42);
  moon.position.set(-30, 60, 45);
  scene.add(moon);

  const water = buildWater(shared);
  await nextFrame();
  const sand = buildSand(shared, Q.sand),
    monument = buildMonument(shared);
  await nextFrame();
  const relics = buildRelics(shared),
    traveler = buildTraveler(shared),
    hands = buildHands(shared);
  scene.add(water.floor, water.mesh, sand.points, monument, relics.group, traveler, hands.hour, hands.minute);
  await nextFrame();

  const pipe = new Pipeline(renderer, scene, camera, shared, { water, sand });
  pipe.bh.uniforms.uSteps.value = Q.steps;
  const rig = new Rig(camera, canvas);
  if (reduced) rig.drift = 0;
  rig.fit = (d) => d * Math.max(1, 1.22 / camera.aspect); // Pull back on portrait screens so the whole clock stays in frame
  const story = new Story(shared, { rig, sound, ui, water, sand, hands, reduced });
  scene.add(story.group);

  // ---- Sizing and adaptive resolution
  let scale = 1,
    shift = 1;
  const size = () => {
    const w = innerWidth,
      h = innerHeight,
      d = Math.min(devicePixelRatio || 1, Q.dpr) * scale,
      W = Math.max(2, Math.round(w * d)),
      Hh = Math.max(2, Math.round(h * d));
    renderer.setPixelRatio(1);
    renderer.setSize(W, Hh, false);
    camera.aspect = w / h;
    pipe.resize(W, Hh, Q.bh);
    rig.max = rig.fit(98);
    rig.min = 23;
  };
  addEventListener('resize', size);
  size();
  rig.dist = rig.goal.dist = rig.fit(96);

  // ---- Interaction
  const rayC = new THREE.Raycaster(),
    hitW = new THREE.Vector3(),
    sea = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  rig.on.tap = () => {
    const it = story.pick(rig.ndc, camera);
    if (it) {
      story.collect(it);
      return;
    }
    rayC.setFromCamera(rig.ndc, camera);
    if (rayC.ray.intersectPlane(sea, hitW) && hitW.length() < 84) {
      water.drop(hitW.x, hitW.z, 1.5, 0.9);
      story.shock(hitW.clone(), 34);
      if (sound.ctx) sound.tone(220 + Math.random() * 60, sound.ctx.currentTime, 1.6, 0.03, 'sine', 1, 0.1);
    }
  };
  rig.on.hold = (on) => {
    if (story.phase === 'play') {
      story.flowGoal = on ? -1.7 : 1;
      canvas.style.cursor = on ? 'wait' : '';
    }
  };
  ui.onFind = (h) => {
    const it = story.items[h - 1];
    if (it.state !== 'lost') return ui.caption(h);
    rig.lookToward(it.mesh.position);
    it.ping = 4;
  };
  const start = () => {
    if (story.phase !== 'title') return;
    sound.start();
    story.phase = 'play';
    ui.phase('play');
    rig.enabled = true;
    rig.lambda = 0.55;
    Object.assign(rig.goal, { az: 0.17, el: -0.17, dist: rig.fit(76) });
    rig.clamp();
  };
  document.querySelector('#enter').onclick = start;
  document.querySelector('#again').onclick = () => {
    ui.reset();
    story.restart();
    rig.lambda = 0.6;
    Object.assign(rig.goal, { dist: rig.fit(76), el: -0.17 });
  };
  const flip = () => ui.sound(sound.toggle());
  document.querySelector('#sound').onclick = flip;
  addEventListener('keydown', (e) => {
    if (e.target.closest?.('button') && (e.key === ' ' || e.key === 'Enter')) return;
    const k = e.key;
    if (k === 'm' || k === 'M') flip();
    else if (k === 'Enter' && story.phase === 'title') start();
    else if (!rig.enabled) return;
    else if (k === 'ArrowLeft') rig.nudge(-0.16, 0);
    else if (k === 'ArrowRight') rig.nudge(0.16, 0);
    else if (k === 'ArrowUp') rig.nudge(0, 0.08);
    else if (k === 'ArrowDown') rig.nudge(0, -0.08);
    else if (k === '+' || k === '=') rig.zoom(-0.12);
    else if (k === '-') rig.zoom(0.12);
    else if (k === ' ' && !e.repeat) {
      e.preventDefault();
      rig.on.hold(true);
    }
  });
  addEventListener('keyup', (e) => {
    if (e.key === ' ') rig.on.hold(false);
  });
  addEventListener('blur', () => rig.on.hold(false));
  document.addEventListener('visibilitychange', () => {
    if (sound.ctx) document.hidden ? sound.ctx.suspend() : sound.ctx.resume();
  });
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    ui.fail('errorLost');
  });

  // ---- Main loop
  const lastMouse = new THREE.Vector3();
  let last = performance.now(),
    slow = 0,
    fast = 0,
    frames = 0,
    spinT = 0,
    wasOver = false,
    debris = 1;
  const step = (dt) => {
    frames++;
    shared.uFrame.value = frames % 64;
    renderer.info.reset();
    const flow = shared.uFlow.value;
    shared.uTime.value += dt * flow;
    shared.uClock.value += dt;
    shared.uDiskT.value += dt * flow * (story.spin || 1);
    spinT += dt * (story.phase === 'dawn' ? 1 : flow < 0 ? flow * 0.8 : (story.restored / 12) * 0.6);
    relics.update(spinT);
    const titled = story.phase === 'title';
    shift += ((titled ? 1 : story.phase === 'dawn' ? 1 : 0) - shift) * (1 - Math.exp(-dt * 0.9));
    rig.update(dt);
    const W = pipe.w,
      Hh = pipe.h,
      wide = camera.aspect > 0.95;
    if (shift > 0.002) camera.setViewOffset(W, Hh, wide ? -W * 0.13 * shift : 0, wide ? 0 : -Hh * 0.17 * shift, W, Hh);
    else camera.clearViewOffset();
    camera.near = 0.1;
    camera.far = 5000;
    camera.updateProjectionMatrix();
    // The pointer stirs sand and water
    const inside = Math.abs(rig.ndc.x) <= 1;
    const mu = sand.u;
    let hover = null;
    if (inside) {
      rayC.setFromCamera(rig.ndc, camera);
      mu.uRayO.value.copy(rayC.ray.origin);
      mu.uRayD.value.copy(rayC.ray.direction);
      if (rayC.ray.intersectPlane(sea, hitW) && hitW.length() < 84) {
        const sp = lastMouse.distanceTo(hitW);
        if (sp > 0.12 && sp < 14 && rig.speed > 0.05) water.drop(hitW.x, hitW.z, 0.62, Math.min(0.24, sp * 0.1));
        lastMouse.copy(hitW);
      }
      hover = rig.dragging ? null : story.pick(rig.ndc, camera);
    }
    mu.uMouse.value += ((inside ? Math.min(1.3, 0.12 + rig.speed) : 0) - mu.uMouse.value) * (1 - Math.exp(-dt * 6));
    if (hover !== story.hover) {
      story.hover = hover;
      if (hover) sound.hover();
    }
    if (!!hover !== wasOver) {
      wasOver = !!hover;
      canvas.classList.toggle('over', wasOver);
    }
    story.update(dt, shared.uClock.value, camera);
    // Debris falls into the sea now and then
    debris -= dt * Math.max(0, flow);
    if (debris < 0) {
      debris = 0.5 + Math.random() * 1.6;
      const a = Math.random() * 6.283,
        r = 8 + Math.random() * 30;
      water.drop(Math.cos(a) * r, Math.sin(a) * r, 0.7, 0.28);
    }
    const birth = shared.uBirth.value,
      gain =
        Math.min(shared.uGain.value, 4) *
        (0.94 + 0.06 * Math.sin(shared.uClock.value * 1.7) * Math.sin(shared.uClock.value * 0.9));
    lights.forEach((l, i) => {
      l.intensity = l.userData.i * gain * (1 + birth * 0.35);
      l.color.set(i === 0 || i === 2 ? 0xcfdcf2 : 0xff8243).lerp(new THREE.Color(i % 2 ? 0xffb27a : 0xffe2c4), birth);
    });
    moon.intensity = 0.42 + birth * 0.8;
    moon.color.set(0x9fb0c4).lerp(new THREE.Color(0xffc9a8), birth);
    scene.environmentIntensity = (0.55 + birth * 0.55) * Math.min(1, gain + 0.1);
    pipe.uF.uT.value = shared.uClock.value;
    pipe.uF.uFlash.value = shared.uFlash.value;
    pipe.uF.uFade.value = shared.uFade.value;
    pipe.uF.uFreeze.value += ((flow < 0 ? 1 : 0) - pipe.uF.uFreeze.value) * (1 - Math.exp(-dt * 4));
    pipe.uF.uCA.value = 1 + pipe.uF.uFreeze.value * 0.8 + rig.shake * 3;
    pipe.uF.uExp.value = 1.0;
    ui.hands(story.handH);
    sound.update(
      flow,
      story.phase === 'dawn' ? 1 : 3.4 - 2.2 * (story.restored / 12),
      birth || (story.restored / 12) * 0.3,
    );
    water.step(renderer, dt);
    sand.step(renderer, dt);
    pipe.render();
  };
  // Warm up: compile shaders and spread the particles before the first visible frame
  await renderer.compileAsync?.(scene, camera);
  for (let i = 0; i < 40; i++) {
    sand.step(renderer, 0.05);
    if (i % 10 === 0) await nextFrame();
  }
  step(0.016);
  await nextFrame();
  ui.ready();
  let fade = 1;
  const loop = (now) => {
    const raw = (now - last) / 1000;
    last = now;
    const dt = Math.min(0.05, Math.max(0.001, raw));
    if (story.phase !== 'finale' && story.phase !== 'dawn' && fade > 0) {
      fade = Math.max(0, fade - dt / 2.6);
      shared.uFade.value = fade * fade;
    }
    if (api.auto) {
      try {
        step(dt);
      } catch (err) {
        renderer.setAnimationLoop(null);
        throw err;
      }
    }
    if (!query.has('fixed') && frames > 90 && raw < 0.25 && document.visibilityState === 'visible') {
      slow = raw > 1 / 42 ? slow + 1 : Math.max(0, slow - 0.5);
      fast = raw < 1 / 57 ? fast + 1 : 0;
      if (slow > 40 && scale > 0.55) {
        scale = Math.max(0.55, scale * 0.86);
        slow = 0;
        size();
      } else if (fast > 900 && scale < 1) {
        scale = Math.min(1, scale * 1.08);
        fast = 0;
        size();
      }
    }
  };
  const api = {
    auto: true,
    step,
    story,
    rig,
    shared,
    pipe,
    renderer,
    sand,
    water,
    camera,
    scene,
    sound,
    start,
    get scale() {
      return scale;
    },
  };
  if (import.meta.env.DEV || query.has('debug')) window.__eot = api;
  renderer.setAnimationLoop(loop);
}

boot().catch((e) => {
  console.error(e);
  ui.fail(e.message === 'float' || /WebGL/i.test(e.message) ? 'errorWebGL' : 'errorLoad');
});
