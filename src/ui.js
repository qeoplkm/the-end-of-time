import { ROMAN } from './world/monument.js';
import { MOMENTS } from './moments.js';
import { COPY, initialLang, rememberLang } from './i18n.js';

const $ = (selector) => document.querySelector(selector);
const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);

/** Write an array of lines into an element, one <span class="line"> each. */
function setLines(el, lines) {
  const spans = lines.map((text) =>
    Object.assign(document.createElement('span'), { className: 'line', textContent: text }),
  );
  el.replaceChildren(...spans.flatMap((span, i) => (i ? [' ', span] : [span])));
}

/** Everything drawn in HTML over the canvas: title, hint, captions, locator dial, finale text. */
export class UI {
  constructor() {
    this.dial = $('#dial');
    this.cap = $('#caption');
    this.buttons = {};
    this.found = new Set();
    this.captionHour = 0;
    this.isReady = false;
    this.soundOn = true;
    this.errorKey = null;
    this.onFind = () => {};

    for (const h of HOURS) {
      const button = document.createElement('button');
      const angle = (h * Math.PI) / 6;
      button.textContent = ROMAN[h];
      button.style.transform = `translate(${Math.sin(angle) * 53}px, ${-Math.cos(angle) * 53}px)`;
      button.onclick = () => this.onFind(h);
      this.dial.append(button);
      this.buttons[h] = button;
    }
    this.hand = document.createElement('i');
    this.dial.append(this.hand);

    this.setLang(initialLang());
    $('#lang').onclick = () => {
      const next = this.lang === 'en' ? 'zh' : 'en';
      rememberLang(next);
      this.setLang(next);
    };
  }

  /** Swap every visible and spoken string. Safe to call at any point of the story. */
  setLang(lang) {
    const t = (this.t = COPY[lang]);
    this.lang = lang;
    document.documentElement.lang = t.htmlLang;
    document.title = t.title;

    setLines($('#title h1'), t.heading);
    setLines($('#title p'), t.intro);
    setLines($('#enter span'), this.isReady ? t.enter : t.loading);
    setLines($('#hint'), matchMedia('(pointer: coarse)').matches ? t.hintTouch : t.hint);
    setLines($('#zero span'), [t.zero]);
    setLines($('#dawn h2'), t.dawn);
    setLines($('#again span'), t.again);
    $('#now').textContent = t.clock(new Date());

    $('#stage').setAttribute('aria-label', t.scene);
    this.dial.setAttribute('aria-label', t.dial);
    HOURS.forEach((h) => this.labelHour(h));
    if (this.captionHour) this.cap.querySelector('span').textContent = MOMENTS[this.captionHour][lang];
    this.sound(this.soundOn);
    if (this.errorKey) this.fail(this.errorKey);

    const other = COPY[lang === 'en' ? 'zh' : 'en'];
    const button = $('#lang');
    button.textContent = lang === 'en' ? '中文' : 'English';
    button.lang = other.htmlLang;
  }

  labelHour(h) {
    this.buttons[h].setAttribute(
      'aria-label',
      this.found.has(h) ? this.t.found(h, MOMENTS[h][this.lang]) : this.t.find(h),
    );
  }

  phase(name) {
    document.body.dataset.phase = name;
    const dawn = name === 'dawn';
    $('#dawn').setAttribute('aria-hidden', String(!dawn));
    $('#again').tabIndex = dawn ? 0 : -1;
  }

  ready() {
    this.isReady = true;
    $('#enter').disabled = false;
    setLines($('#enter span'), this.t.enter);
    this.phase('title');
  }

  caption(h) {
    clearTimeout(this.captionTimer);
    const show = () => {
      this.captionHour = h;
      this.cap.querySelector('b').textContent = ROMAN[h];
      this.cap.querySelector('span').textContent = MOMENTS[h][this.lang];
      this.cap.classList.add('on');
      this.captionTimer = setTimeout(() => this.cap.classList.remove('on'), 7600);
    };
    if (!this.cap.classList.contains('on')) return show();
    this.cap.classList.remove('on');
    this.captionTimer = setTimeout(show, 700);
  }

  mark(h, on) {
    if (on) this.found.add(h);
    else this.found.delete(h);
    this.buttons[h].classList.toggle('lit', on);
    this.labelHour(h);
    if (on) document.body.classList.add('learned');
  }

  hands(h) {
    this.hand.style.rotate = `${h * 360}deg`;
  }

  sound(on) {
    this.soundOn = on;
    const button = $('#sound');
    button.textContent = on ? this.t.soundOn : this.t.soundOff;
    button.setAttribute('aria-pressed', String(on));
  }

  finale() {
    clearTimeout(this.captionTimer);
    this.cap.classList.remove('on');
    this.phase('finale');
  }

  zero(on) {
    $('#zero').classList.toggle('on', on);
  }

  dawn() {
    const tick = () => ($('#now').textContent = this.t.clock(new Date()));
    setTimeout(() => {
      tick();
      this.phase('dawn');
      this.clockTimer = setInterval(tick, 1000);
    }, 3800);
  }

  reset() {
    clearInterval(this.clockTimer);
    HOURS.forEach((h) => this.mark(h, false));
    document.body.classList.remove('learned');
    this.phase('play');
  }

  /** @param {'errorWebGL' | 'errorLoad' | 'errorLost'} key */
  fail(key) {
    this.errorKey = key;
    const box = $('#fail');
    box.hidden = false;
    box.textContent = this.t[key];
  }
}
