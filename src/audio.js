/** All sound is synthesised live: the low drone, a slowing pendulum, twelve bells, reversal and rebirth */
export class Sound {
  constructor() {
    this.on = true;
    this.ctx = null;
    this.nextTick = 0;
  }
  start() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain();
    this.master.gain.value = 0;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3.5;
    this.master.connect(comp).connect(c.destination);
    // Reverb impulse: seven seconds of empty space
    const len = c.sampleRate * 7,
      ir = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const k = 0.75 * (1 - t) + 0.04;
        lp += (Math.random() * 2 - 1 - lp) * k;
        d[i] = lp * Math.pow(1 - t, 3.2);
      }
    }
    this.rev = c.createConvolver();
    this.rev.buffer = ir;
    const rg = c.createGain();
    rg.gain.value = 0.85;
    this.rev.connect(rg).connect(this.master);
    // Bass layer
    this.lp = c.createBiquadFilter();
    this.lp.type = 'lowpass';
    this.lp.frequency.value = 190;
    this.lp.Q.value = 0.8;
    this.droneG = c.createGain();
    this.droneG.gain.value = 0.3;
    this.lp.connect(this.droneG);
    this.droneG.connect(this.master);
    this.droneG.connect(this.rev);
    this.osc = [
      [36.71, 'sawtooth', 0.3],
      [36.86, 'sawtooth', 0.28],
      [55.06, 'sawtooth', 0.14],
      [73.42, 'triangle', 0.24],
      [110.0, 'sine', 0.1],
      [146.9, 'sine', 0.05],
    ].map(([f, type, g]) => {
      const o = c.createOscillator(),
        a = c.createGain();
      o.type = type;
      o.frequency.value = f;
      a.gain.value = g;
      o.connect(a).connect(this.lp);
      o.start();
      const l = c.createOscillator(),
        lg = c.createGain();
      l.frequency.value = 0.03 + Math.random() * 0.07;
      lg.gain.value = g * 0.45;
      l.connect(lg).connect(a.gain);
      l.start();
      return o;
    });
    // Wind and sand
    const nb = c.createBuffer(1, c.sampleRate * 4, c.sampleRate),
      nd = nb.getChannelData(0);
    let b0 = 0;
    for (let i = 0; i < nd.length; i++) {
      b0 = 0.985 * b0 + 0.09 * (Math.random() * 2 - 1);
      nd[i] = b0;
    }
    this.noiseBuf = nb;
    const n = c.createBufferSource();
    n.buffer = nb;
    n.loop = true;
    this.windF = c.createBiquadFilter();
    this.windF.type = 'bandpass';
    this.windF.frequency.value = 420;
    this.windF.Q.value = 0.7;
    this.windG = c.createGain();
    this.windG.gain.value = 0.1;
    n.connect(this.windF).connect(this.windG);
    this.windG.connect(this.master);
    this.windG.connect(this.rev);
    n.start();
    const wl = c.createOscillator(),
      wlg = c.createGain();
    wl.frequency.value = 0.07;
    wlg.gain.value = 190;
    wl.connect(wlg).connect(this.windF.frequency);
    wl.start();
    this.master.gain.linearRampToValueAtTime(this.on ? 0.8 : 0, c.currentTime + 4);
    this.nextTick = c.currentTime + 2;
  }
  toggle() {
    this.on = !this.on;
    if (this.ctx) {
      this.master.gain.cancelScheduledValues(0);
      this.master.gain.setTargetAtTime(this.on ? 0.8 : 0, this.ctx.currentTime, 0.25);
    }
    return this.on;
  }
  tone(f, t, dur, gain, type = 'sine', wet = 1, dry = 0.4, attack = 0.004) {
    const c = this.ctx,
      o = c.createOscillator(),
      g = c.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const w = c.createGain();
    w.gain.value = wet;
    const d = c.createGain();
    d.gain.value = dry;
    o.connect(g);
    g.connect(w).connect(this.rev);
    g.connect(d).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.1);
    return o;
  }
  bell(h) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + 0.02,
      scale = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 27],
      f = 146.83 * Math.pow(2, scale[(h - 1) % 12] / 12);
    for (const [m, g, d] of [
      [0.5, 0.16, 7],
      [1, 0.2, 5.5],
      [1.19, 0.07, 4.2],
      [1.5, 0.06, 3.6],
      [2.0, 0.09, 3],
      [2.74, 0.05, 2],
      [3.76, 0.03, 1.3],
      [5.1, 0.018, 0.7],
    ])
      this.tone(f * m, t, d, g);
  }
  land(h) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.tone(49, t, 2.6, 0.5, 'sine', 0.7, 0.7);
    this.tone(73.4, t, 1.6, 0.22, 'triangle', 0.8, 0.4);
    this.bell(h);
  }
  hover() {
    if (this.ctx) this.tone(1174.7, this.ctx.currentTime, 0.7, 0.014, 'sine', 1, 0.1);
  }
  tick(gain = 1) {
    const c = this.ctx,
      t = c.currentTime;
    this.odd = !this.odd;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = this.odd ? 2100 : 1550;
    f.Q.value = 7;
    const g = c.createGain();
    g.gain.setValueAtTime(1.5 * gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    s.connect(f).connect(g);
    const w = c.createGain();
    w.gain.value = 1.3;
    g.connect(w).connect(this.rev);
    g.connect(this.master);
    s.start(t, Math.random() * 3, 0.1);
    this.tone(this.odd ? 98 : 82, t, 0.18, 0.1 * gain, 'sine', 0.9, 0.5);
  }
  /** Per frame: the tick interval follows the flow of time */
  update(flow, interval, warm) {
    if (!this.ctx) return;
    const c = this.ctx,
      t = c.currentTime;
    if (t > this.nextTick) {
      if (Math.abs(flow) > 0.12) this.tick(0.8);
      this.nextTick = t + interval / Math.max(0.35, Math.abs(flow));
    }
    const det = (flow - 1) * 260;
    for (const o of this.osc) o.detune.setTargetAtTime(det, t, 0.25);
    this.lp.frequency.setTargetAtTime(
      190 + warm * 620 + (1 - Math.min(1, Math.abs(flow))) * -80 + (flow < 0 ? 420 : 0),
      t,
      0.4,
    );
    this.windG.gain.setTargetAtTime(0.1 + (flow < 0 ? 0.16 : 0), t, 0.3);
  }
  riser(dur) {
    if (!this.ctx) return;
    const c = this.ctx,
      t = c.currentTime,
      s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(110, t);
    f.frequency.exponentialRampToValueAtTime(3800, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(1.1, t + dur * 0.97);
    g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(f).connect(g);
    g.connect(this.master);
    g.connect(this.rev);
    s.start(t);
    s.stop(t + dur + 0.05);
    for (const m of [1, 1.005, 1.5]) {
      const o = c.createOscillator(),
        a = c.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(36.7 * m, t);
      o.frequency.exponentialRampToValueAtTime(293.7 * m, t + dur);
      a.gain.setValueAtTime(0.0001, t);
      a.gain.exponentialRampToValueAtTime(0.09, t + dur * 0.96);
      a.gain.linearRampToValueAtTime(0, t + dur);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(200, t);
      lp.frequency.exponentialRampToValueAtTime(2600, t + dur);
      o.connect(a).connect(lp);
      lp.connect(this.master);
      lp.connect(this.rev);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    this.droneG.gain.setTargetAtTime(0, t + dur - 0.05, 0.02);
  }
  dawn() {
    if (!this.ctx) return;
    const c = this.ctx,
      t = c.currentTime;
    this.tone(36.7, t, 6, 0.55, 'sine', 0.5, 0.8);
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const g = c.createGain();
    g.gain.setValueAtTime(0.7, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
    s.connect(g);
    g.connect(this.master);
    g.connect(this.rev);
    s.start(t);
    s.stop(t + 3.6);
    [146.83, 220, 293.66, 369.99, 440, 554.37, 739.99].forEach((f, i) => {
      for (const d of [0.998, 1.002])
        this.tone(f * d, t + 0.25 + i * 0.16, 13 - i * 0.6, 0.055, i < 3 ? 'triangle' : 'sine', 1, 0.25, 1.6);
    });
    this.osc[2].frequency.setTargetAtTime(55, t, 1);
    this.osc[4].frequency.setTargetAtTime(92.5, t, 1);
    this.osc[5].frequency.setTargetAtTime(146.8, t, 1);
    this.droneG.gain.setTargetAtTime(0.26, t + 1, 2.5);
  }
  reset() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.osc[4].frequency.setTargetAtTime(110, t, 1);
    this.droneG.gain.setTargetAtTime(0.3, t, 1);
  }
}
