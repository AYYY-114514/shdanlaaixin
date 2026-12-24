/* 雪夜来信 · 前台交互
 * 不依赖任何框架或第三方库。
 * 所有后台文字都通过 textContent 写入页面，避免 HTML 注入。
 */

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const rand = (min, max) => min + Math.random() * (max - min);

const REDUCED_MOTION = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE_POINTER = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const PREVIEW_MODE = new URLSearchParams(window.location.search).has('preview');
const STORAGE = {
  rituals: 'snowletter:rituals:v1',
  letter: 'snowletter:letter-open:v1',
};

if (PREVIEW_MODE) document.body.classList.add('is-preview');

const state = {
  content: null,
  version: 0,
  selectedWish: null,
  rituals: new Set(),
  letterOpen: false,
};

const els = {
  header: $('#siteHeader'),
  hero: $('.hero'),
  globeWrap: $('#globeWrap'),
  globeStage: $('#globeStage'),
  globeSnow: $('#globeSnow'),
  snowCanvas: $('#snowCanvas'),
  musicToggle: $('#musicToggle'),
  envelopeStage: $('#envelopeStage'),
  envelopeButton: $('#envelopeButton'),
  letterPaper: $('#letterPaper'),
  letterClose: $('#letterClose'),
  letterBody: $('#letterBody'),
  ritualList: $('#ritualList'),
  ritualCount: $('#ritualCount'),
  ritualBar: $('#ritualBar'),
  wishOrbs: $('#wishOrbs'),
  wishCard: $('#wishCard'),
  wishLabel: $('#wishLabel'),
  wishCount: $('#wishCount'),
  wishQuote: $('#wishQuote'),
  wishHint: $('#wishHint'),
  countdown: $('#countdown'),
  countdownLabel: $('#countdownLabel'),
  countdownClock: $('#countdownClock'),
  countdownToday: $('#countdownToday'),
  cdDays: $('#cdDays'),
  cdHours: $('#cdHours'),
  cdMinutes: $('#cdMinutes'),
  cdSeconds: $('#cdSeconds'),
  marqueeTrack: $('#marqueeTrack'),
  toast: $('#toast'),
  pageTitle: $('#pageTitle'),
  metaDescription: $('#metaDescription'),
  ogTitle: $('#ogTitle'),
  ogDescription: $('#ogDescription'),
};

function readPath(object, path) {
  return path.split('.').reduce((value, key) => (value == null ? undefined : value[key]), object);
}

function safeStorageGet(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, value) {
  try {
    storage.setItem(key, value);
  } catch {
    /* 无痕模式或存储已满时忽略即可 */
  }
}

function safeStorageRemove(storage, key) {
  try {
    storage.removeItem(key);
  } catch {
    /* ignore */
  }
}

let toastTimer = 0;
function showToast(message) {
  if (!els.toast || !message) return;
  els.toast.textContent = message;
  els.toast.classList.add('is-visible');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => els.toast.classList.remove('is-visible'), 2800);
}

/* ─────────────────────────── 飘雪画布 ─────────────────────────── */

class Snowfall {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = null;
    this.w = 0;
    this.h = 0;
    this.dpr = 1;
    this.flakes = [];
    this.bursts = [];
    this.running = false;
    this.enabled = false;
    this.last = 0;
    this.raf = 0;
    this.tick = this.tick.bind(this);
    this.onResize = this.onResize.bind(this);
    window.addEventListener('resize', this.onResize, { passive: true });
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (this.enabled) this.start();
    else this.stop();
  }

  init() {
    if (this.ctx) return;
    this.ctx = this.canvas.getContext('2d');
    if (!this.ctx) return;
    this.resize();
  }

  start() {
    if (!this.enabled || REDUCED_MOTION) return;
    this.init();
    if (!this.ctx || this.running) return;
    this.canvas.hidden = false;
    this.running = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    if (this.ctx) {
      this.ctx.clearRect(0, 0, this.w, this.h);
    }
    this.bursts.length = 0;
  }

  onResize() {
    if (!this.enabled) return;
    this.resize();
  }

  resize() {
    if (!this.ctx) return;
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.makeFlakes();
  }

  makeFlakes() {
    const count = clamp(Math.round((this.w * this.h) / 23000), 30, 88);
    this.flakes = Array.from({ length: count }, () => this.newFlake(true));
  }

  newFlake(anywhere = false) {
    const size = rand(0.8, 2.7);
    return {
      x: rand(0, this.w),
      y: anywhere ? rand(0, this.h) : rand(-30, -4),
      r: size,
      speed: rand(15, 44),
      drift: rand(-11, 11),
      sway: rand(8, 23),
      phase: rand(0, Math.PI * 2),
      twinkle: rand(0.5, 1.3),
      alpha: rand(0.25, 0.7),
      crystal: Math.random() < 0.13,
      rotate: rand(0, Math.PI),
    };
  }

  burst(x, y, count = 72) {
    if (!this.enabled || REDUCED_MOTION) return;
    this.init();
    if (!this.ctx) return;
    if (!this.running) this.start();
    for (let i = 0; i < count; i += 1) {
      const angle = rand(-Math.PI, 0);
      const speed = rand(90, 390);
      const size = rand(1, 3.5);
      this.bursts.push({
        x: x + rand(-12, 12),
        y: y + rand(-12, 12),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - rand(40, 170),
        r: size,
        age: 0,
        life: rand(1.15, 2.25),
        alpha: rand(0.45, 0.95),
        gravity: rand(140, 250),
        drag: rand(0.982, 0.993),
        crystal: Math.random() < 0.18,
        rotate: rand(0, Math.PI),
        spin: rand(-2.6, 2.6),
      });
    }
  }

  drawDot(flake, alpha, large = false) {
    const ctx = this.ctx;
    if (flake.crystal && (large || flake.r > 1.65)) {
      ctx.save();
      ctx.translate(flake.x, flake.y);
      ctx.rotate(flake.rotate);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#fffdf5';
      ctx.lineWidth = Math.max(0.75, flake.r * 0.44);
      ctx.lineCap = 'round';
      const h = flake.r * 2.3;
      const s = flake.r * 0.62;
      ctx.beginPath();
      ctx.moveTo(-h, 0);
      ctx.lineTo(h, 0);
      ctx.moveTo(0, -h);
      ctx.lineTo(0, h);
      ctx.moveTo(-h * 0.66, -h * 0.66);
      ctx.lineTo(h * 0.66, h * 0.66);
      ctx.moveTo(h * 0.66, -h * 0.66);
      ctx.lineTo(-h * 0.66, h * 0.66);
      ctx.moveTo(-h, 0);
      ctx.lineTo(-h + s, -s);
      ctx.moveTo(-h, 0);
      ctx.lineTo(-h + s, s);
      ctx.moveTo(h, 0);
      ctx.lineTo(h - s, -s);
      ctx.moveTo(h, 0);
      ctx.lineTo(h - s, s);
      ctx.stroke();
      ctx.restore();
      return;
    }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#fffdf5';
    ctx.beginPath();
    ctx.arc(flake.x, flake.y, flake.r, 0, Math.PI * 2);
    ctx.fill();
  }

  tick(now) {
    if (!this.running || !this.ctx) return;
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016);
    this.last = now;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.w, this.h);

    for (const flake of this.flakes) {
      flake.phase += dt * flake.twinkle;
      flake.y += flake.speed * dt;
      flake.x += (flake.drift + Math.sin(flake.phase) * flake.sway) * dt;
      flake.rotate = (flake.rotate || 0) + dt * 0.25;
      if (flake.y > this.h + 14) {
        Object.assign(flake, this.newFlake(false));
      }
      if (flake.x < -16) flake.x = this.w + 14;
      if (flake.x > this.w + 16) flake.x = -14;
      const twinkle = 0.82 + Math.sin(flake.phase * 1.8) * 0.18;
      this.drawDot(flake, flake.alpha * twinkle);
    }

    for (let i = this.bursts.length - 1; i >= 0; i -= 1) {
      const b = this.bursts[i];
      b.age += dt;
      if (b.age >= b.life || b.y > this.h + 40) {
        this.bursts.splice(i, 1);
        continue;
      }
      b.vy += b.gravity * dt;
      b.vx *= Math.pow(b.drag, dt * 60);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rotate += b.spin * dt;
      const lifeLeft = 1 - b.age / b.life;
      this.drawDot(b, b.alpha * Math.min(1, lifeLeft * 2.2), true);
    }

    ctx.globalAlpha = 1;
    this.raf = requestAnimationFrame(this.tick);
  }
}

const snowfall = new Snowfall(els.snowCanvas);

/* ─────────────────────────── 音乐盒（Web Audio 合成） ─────────────────────────── */

const ARP_PATTERN = [0, 1, 2, 3, 4, 3, 2, 1];
// 一首原创的八小节雪夜摇篮曲：F – C/E – Dm7 – B♭ – F/A – B♭ – C – F
const MUSIC_BARS = [
  {
    chord: [53, 60, 65, 69, 72],
    melody: [[0, 69], [2, 72], [4, 77], [8, 76], [10, 72], [12, 69], [14, 72]],
  },
  {
    chord: [52, 60, 64, 67, 72],
    melody: [[0, 74], [2, 72], [4, 67], [8, 72], [12, 76], [14, 72]],
  },
  {
    chord: [50, 57, 60, 65, 69],
    melody: [[0, 69], [2, 72], [4, 77], [6, 76], [8, 74], [12, 72], [14, 69]],
  },
  {
    chord: [46, 53, 58, 62, 65],
    melody: [[0, 70], [2, 74], [4, 77], [8, 76], [10, 74], [12, 70], [14, 72]],
  },
  {
    chord: [45, 53, 57, 60, 65],
    melody: [[0, 69], [2, 72], [4, 77], [6, 81], [8, 79], [10, 77], [12, 76], [14, 72]],
  },
  {
    chord: [46, 53, 58, 62, 65],
    melody: [[0, 74], [2, 77], [4, 76], [6, 74], [8, 72], [10, 70], [12, 74]],
  },
  {
    chord: [48, 55, 60, 64, 67],
    melody: [[0, 72], [2, 76], [4, 79], [6, 76], [8, 74], [10, 72], [12, 67], [14, 69]],
  },
  {
    chord: [41, 53, 60, 65, 69],
    melody: [[0, 72], [2, 69], [4, 65], [8, 69], [12, 72]],
  },
];

class MusicBox {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.convolver = null;
    this.convolverSend = null;
    this.bus = null;
    this.playing = false;
    this.timer = 0;
    this.step = 0;
    this.nextTime = 0;
    this.stepDuration = 60 / 74 / 4;
    this.totalSteps = MUSIC_BARS.length * 16;
    this.visibilityHandler = () => {
      if (!this.ctx || !this.playing) return;
      if (document.hidden) {
        this.ctx.suspend().catch(() => {});
      } else {
        this.ctx.resume().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', this.visibilityHandler);
  }

  init() {
    if (this.ctx) return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error('Web Audio is not supported');
    this.ctx = new AudioContextClass();

    const master = this.ctx.createGain();
    master.gain.value = 0.66;
    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 3;
    master.connect(compressor);
    compressor.connect(this.ctx.destination);
    this.master = master;

    const seconds = 2.8;
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const impulse = this.ctx.createBuffer(2, length, this.ctx.sampleRate);
    for (let channel = 0; channel < 2; channel += 1) {
      const data = impulse.getChannelData(channel);
      for (let i = 0; i < length; i += 1) {
        const decay = Math.pow(1 - i / length, 2.8);
        data[i] = (Math.random() * 2 - 1) * decay * (channel === 0 ? 0.9 : 0.72);
      }
    }
    const convolver = this.ctx.createConvolver();
    convolver.buffer = impulse;
    const send = this.ctx.createGain();
    send.gain.value = 0.42;
    this.convolverSend = send;
    this.convolver = convolver;
    send.connect(convolver);
    convolver.connect(master);
  }

  makeBus() {
    const bus = this.ctx.createGain();
    bus.gain.value = 0.0001;
    const now = this.ctx.currentTime;
    bus.gain.exponentialRampToValueAtTime(1, now + 0.08);
    bus.connect(this.master);
    bus.connect(this.convolverSend);
    return bus;
  }

  async start() {
    this.init();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (this.bus) {
      try {
        this.bus.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.bus = this.makeBus();
    this.playing = true;
    this.step = 0;
    this.nextTime = this.ctx.currentTime + 0.12;
    this.schedule();
    window.clearInterval(this.timer);
    this.timer = window.setInterval(() => this.schedule(), 80);
  }

  stop() {
    this.playing = false;
    window.clearInterval(this.timer);
    this.timer = 0;
    if (this.bus && this.ctx) {
      const oldBus = this.bus;
      this.bus = null;
      const now = this.ctx.currentTime;
      oldBus.gain.cancelScheduledValues(now);
      oldBus.gain.setValueAtTime(Math.max(0.0001, oldBus.gain.value), now);
      oldBus.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
      window.setTimeout(() => {
        try {
          oldBus.disconnect();
        } catch {
          /* ignore */
        }
      }, 420);
    }
  }

  schedule() {
    if (!this.playing || !this.ctx) return;
    while (this.nextTime < this.ctx.currentTime + 0.62) {
      this.scheduleStep(this.step, this.nextTime);
      this.nextTime += this.stepDuration;
      this.step = (this.step + 1) % this.totalSteps;
    }
  }

  scheduleStep(step, time) {
    const barIndex = Math.floor(step / 16);
    const local = step % 16;
    const bar = MUSIC_BARS[barIndex];
    if (!bar) return;

    if (local % 2 === 0) {
      const arpIndex = ARP_PATTERN[local / 2];
      this.playNote(bar.chord[arpIndex], time, 0.05, 1.65);
    }
    if (local === 0) {
      this.playNote(bar.chord[0], time, 0.036, 2.9);
    }
    const melody = bar.melody.find(([position]) => position === local);
    if (melody) {
      this.playNote(melody[1], time, 0.115, 2.35);
    }
    if ((barIndex === 3 || barIndex === 7) && local === 15) {
      this.playNote(barIndex === 3 ? 84 : 89, time, 0.022, 1.7);
    }
  }

  playNote(midi, time, gainValue, decay) {
    if (!this.ctx || !this.bus) return;
    const frequency = 440 * Math.pow(2, (midi - 69) / 12);
    const start = Math.max(time, this.ctx.currentTime + 0.005);

    const fundamental = this.ctx.createOscillator();
    fundamental.type = 'sine';
    fundamental.frequency.value = frequency;

    const overtone = this.ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.value = frequency * 2.004;
    const overtoneGain = this.ctx.createGain();
    overtoneGain.gain.setValueAtTime(gainValue * 0.16, start);
    overtoneGain.gain.exponentialRampToValueAtTime(0.00001, start + decay * 0.43);

    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.linearRampToValueAtTime(gainValue, start + 0.012);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + decay);

    fundamental.connect(envelope);
    overtone.connect(overtoneGain);
    overtoneGain.connect(envelope);
    envelope.connect(this.bus);

    fundamental.start(start);
    overtone.start(start);
    fundamental.stop(start + decay + 0.06);
    overtone.stop(start + decay * 0.5 + 0.06);
    fundamental.onended = () => {
      try {
        envelope.disconnect();
      } catch {
        /* ignore */
      }
    };
  }
}

const musicBox = new MusicBox();

function updateMusicUI() {
  els.musicToggle.setAttribute('aria-pressed', String(musicBox.playing));
  els.musicToggle.setAttribute('aria-label', musicBox.playing ? '关闭雪夜铃音' : '开启雪夜铃音');
}

async function toggleMusic() {
  if (musicBox.playing) {
    musicBox.stop();
    updateMusicUI();
    return;
  }
  try {
    await musicBox.start();
    updateMusicUI();
  } catch (error) {
    console.warn('无法播放雪夜铃音:', error);
    updateMusicUI();
    showToast('当前浏览器无法播放铃音，请检查静音或声音权限。');
  }
}

/* ─────────────────────────── 水晶球与飘雪 ─────────────────────────── */

function buildGlobeSnow() {
  if (!els.globeSnow || els.globeSnow.childElementCount > 0) return;
  const fragment = document.createDocumentFragment();
  const count = window.innerWidth <= 600 ? 24 : 32;
  for (let i = 0; i < count; i += 1) {
    const flake = document.createElement('i');
    flake.className = 'globe__flake';
    flake.setAttribute('aria-hidden', 'true');
    flake.style.setProperty('--left', `${rand(6, 94).toFixed(1)}%`);
    flake.style.setProperty('--size', `${rand(1.4, 4.2).toFixed(1)}px`);
    flake.style.setProperty('--dur', `${rand(4.5, 9.5).toFixed(2)}s`);
    flake.style.setProperty('--delay', `${rand(-10, 0).toFixed(2)}s`);
    flake.style.setProperty('--drift', `${rand(-20, 20).toFixed(0)}px`);
    flake.style.setProperty('--opacity', rand(0.35, 0.85).toFixed(2));
    fragment.appendChild(flake);
  }
  els.globeSnow.appendChild(fragment);
}

let shakeTimer = 0;
function shakeSnow() {
  if (!els.globeStage) return;
  els.globeStage.classList.remove('is-shaking');
  // 触发重排，让连续点击也能重新播放动画
  void els.globeStage.offsetWidth;
  els.globeStage.classList.add('is-shaking');
  window.clearTimeout(shakeTimer);
  shakeTimer = window.setTimeout(() => els.globeStage.classList.remove('is-shaking'), 1320);

  const rect = els.globeStage.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height * 0.43;
  snowfall.burst(centerX, centerY, 76);
  if (typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(18);
    } catch {
      /* ignore */
    }
  }
}

function setupTilt() {
  if (!FINE_POINTER || REDUCED_MOTION || !els.hero || !els.globeWrap) return;
  let frame = 0;
  let pending = null;
  els.hero.addEventListener(
    'pointermove',
    (event) => {
      pending = event;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!pending) return;
        const rect = els.hero.getBoundingClientRect();
        const x = clamp((pending.clientX - rect.left) / rect.width - 0.5, -0.5, 0.5);
        const y = clamp((pending.clientY - rect.top) / rect.height - 0.5, -0.5, 0.5);
        els.globeWrap.style.setProperty('--tilt-y', `${(x * 11).toFixed(2)}deg`);
        els.globeWrap.style.setProperty('--tilt-x', `${(-y * 8).toFixed(2)}deg`);
      });
    },
    { passive: true },
  );
  els.hero.addEventListener('pointerleave', () => {
    els.globeWrap.style.setProperty('--tilt-x', '0deg');
    els.globeWrap.style.setProperty('--tilt-y', '0deg');
  });
}

/* ─────────────────────────── 内容渲染 ─────────────────────────── */

function setBoundText(root, content) {
  for (const node of $$('[data-bind]', root)) {
    const value = readPath(content, node.dataset.bind);
    if (typeof value === 'string') node.textContent = value;
  }
}

function renderLetterBody(content) {
  const body = content.letter?.body || '';
  const paragraphs = body
    .split(/\n\s*\n+/)
    .map((part) => part.trim())
    .filter(Boolean);
  els.letterBody.replaceChildren(
    ...paragraphs.map((text) => {
      const p = document.createElement('p');
      p.textContent = text;
      return p;
    }),
  );
}

function buildRitualList() {
  const items = Array.isArray(state.content?.moments?.items) ? state.content.moments.items : [];
  const fragment = document.createDocumentFragment();
  items.forEach((item, index) => {
    const li = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ritual';
    button.dataset.ritual = String(index);

    const number = document.createElement('span');
    number.className = 'ritual__num';
    number.setAttribute('aria-hidden', 'true');
    number.textContent = String(index + 1).padStart(2, '0');

    const body = document.createElement('span');
    body.className = 'ritual__body';
    const title = document.createElement('strong');
    title.className = 'ritual__title';
    title.textContent = item.title || '';
    const text = document.createElement('span');
    text.className = 'ritual__text';
    text.textContent = item.text || '';
    const done = document.createElement('span');
    done.className = 'ritual__done';
    done.textContent = item.doneLabel || '';
    body.append(title, text, done);

    const mark = document.createElement('span');
    mark.className = 'ritual__mark';
    mark.setAttribute('aria-hidden', 'true');
    mark.innerHTML =
      '<svg class="icon icon-star" viewBox="0 0 24 24"><use href="#i-star"></use></svg>' +
      '<svg class="icon icon-check" viewBox="0 0 24 24"><use href="#i-check"></use></svg>';

    button.append(number, body, mark);
    li.append(button);
    fragment.append(li);
  });
  els.ritualList.replaceChildren(fragment);
  updateRitualUI();
}

function updateRitualUI(justChanged = null) {
  const items = state.content?.moments?.items || [];
  const count = items.reduce((total, _, index) => total + (state.rituals.has(index) ? 1 : 0), 0);
  els.ritualCount.textContent = String(count);
  els.ritualBar.style.width = `${items.length ? (count / items.length) * 100 : 0}%`;
  for (const button of $$('.ritual', els.ritualList)) {
    const index = Number(button.dataset.ritual);
    const lit = state.rituals.has(index);
    button.classList.toggle('is-lit', lit);
    button.setAttribute('aria-pressed', String(lit));
    if (justChanged === index && lit) {
      button.classList.remove('is-popping');
      void button.offsetWidth;
      button.classList.add('is-popping');
      window.setTimeout(() => button.classList.remove('is-popping'), 650);
    }
  }
}

function loadRituals() {
  state.rituals = new Set();
  const raw = safeStorageGet(window.localStorage, STORAGE.rituals);
  if (!raw) return;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const value of parsed) {
        if (Number.isInteger(value) && value >= 0 && value < 3) state.rituals.add(value);
      }
    }
  } catch {
    /* 忽略损坏的本地状态 */
  }
}

function saveRituals() {
  safeStorageSet(window.localStorage, STORAGE.rituals, JSON.stringify([...state.rituals].sort()));
}

function toggleRitual(index) {
  if (!Number.isInteger(index) || index < 0 || index >= (state.content?.moments?.items?.length || 0)) return;
  if (state.rituals.has(index)) state.rituals.delete(index);
  else state.rituals.add(index);
  saveRituals();
  updateRitualUI(index);
}

const ORB_COLORS = ['red', 'teal', 'gold', 'red', 'gold', 'teal'];

function buildWishOrbs() {
  const items = Array.isArray(state.content?.wishes?.items) ? state.content.wishes.items : [];
  if (!Number.isInteger(state.selectedWish) || state.selectedWish < 0 || state.selectedWish >= items.length) {
    state.selectedWish = null;
  }
  const fragment = document.createDocumentFragment();
  items.forEach((item, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `wish-orb wish-orb--${ORB_COLORS[index % ORB_COLORS.length]}`;
    button.dataset.wish = String(index);
    button.textContent = String(index + 1).padStart(2, '0');
    button.setAttribute('aria-label', `星愿 ${index + 1}：${item.label || ''}，点一下拆开`);
    button.setAttribute('aria-pressed', String(state.selectedWish === index));
    button.title = item.label || `星愿 ${index + 1}`;
    fragment.appendChild(button);
  });
  els.wishOrbs.replaceChildren(fragment);
  updateWishCard(false);
}

function updateWishCard(animate = true) {
  const wishes = state.content?.wishes;
  if (!wishes) return;
  const items = Array.isArray(wishes.items) ? wishes.items : [];
  const index = state.selectedWish;
  const item = Number.isInteger(index) ? items[index] : null;

  for (const button of $$('.wish-orb', els.wishOrbs)) {
    const active = Number(button.dataset.wish) === index;
    button.classList.toggle('is-selected', active);
    button.setAttribute('aria-pressed', String(active));
  }

  if (item) {
    els.wishCard.classList.add('is-active');
    els.wishLabel.textContent = item.label || '';
    els.wishCount.textContent = `${String(index + 1).padStart(2, '0')} / ${String(items.length).padStart(2, '0')}`;
    els.wishQuote.textContent = item.text || '';
    els.wishHint.textContent = wishes.selectedHint || '';
  } else {
    els.wishCard.classList.remove('is-active');
    els.wishLabel.textContent = 'TO YOU';
    els.wishCount.textContent = `— / ${String(items.length).padStart(2, '0')}`;
    els.wishQuote.textContent = wishes.placeholder || '';
    els.wishHint.textContent = wishes.placeholderHint || '';
  }

  if (animate) {
    els.wishCard.classList.remove('is-revealing');
    void els.wishCard.offsetWidth;
    els.wishCard.classList.add('is-revealing');
    window.setTimeout(() => els.wishCard.classList.remove('is-revealing'), 650);
  }
}

function selectWish(index) {
  const items = state.content?.wishes?.items || [];
  if (!Number.isInteger(index) || index < 0 || index >= items.length) return;
  state.selectedWish = index;
  updateWishCard(true);
}

function applySettings() {
  const settings = state.content?.settings || {};
  const snowEnabled = settings.snowfall !== false;
  snowfall.setEnabled(snowEnabled);
  if (els.globeSnow) els.globeSnow.hidden = !snowEnabled;
  if (els.snowCanvas) els.snowCanvas.hidden = !snowEnabled;
  els.countdown.hidden = settings.showCountdown === false;
  if (musicBox.playing && !snowEnabled) {
    // 雪景开关只控制飘雪，铃音继续由音乐按钮独立控制；这里不做处理。
  }
}

function renderMarquee(content) {
  const text = content.closing?.marquee || '';
  els.marqueeTrack.textContent = Array.from({ length: 4 }, () => text).join(' ✦ ');
}

function renderContent(content) {
  if (!content || typeof content !== 'object') return;
  state.content = content;
  setBoundText(document, content);

  const title = content.meta?.pageTitle || content.meta?.brand || '雪夜来信';
  const description = content.meta?.pageDescription || '';
  els.pageTitle.textContent = title;
  document.title = title;
  els.metaDescription.setAttribute('content', description);
  els.ogTitle.setAttribute('content', title);
  els.ogDescription.setAttribute('content', description);

  renderLetterBody(content);
  renderMarquee(content);
  buildRitualList();
  buildWishOrbs();
  applySettings();
  tickCountdown();
  fitHeroTitle();
}

/* 标题长短由后台决定：空间不够时先优雅缩小，缩到约 62% 仍放不下才换行。 */
let titleFitFrame = 0;
function fitHeroTitle() {
  const title = $('.hero__title');
  if (!title) return;
  title.style.removeProperty('font-size');
  const lineOne = $('.hero__title-line:not(.hero__title-line--accent)', title);
  const lineTwo = $('.hero__title-line--accent > span', title);
  const spans = [lineOne, lineTwo].filter(Boolean);
  if (!spans.length) return;

  const baseSize = parseFloat(window.getComputedStyle(title).fontSize);
  if (!Number.isFinite(baseSize)) return;
  const minSize = Math.max(13, baseSize * 0.62);
  const fitsOneLine = () =>
    spans.every((span) => {
      const style = window.getComputedStyle(span);
      const lineHeight = parseFloat(style.lineHeight) || baseSize * 1.15;
      return span.getBoundingClientRect().height <= lineHeight * 1.45 + 1;
    });

  let size = baseSize;
  let guard = 0;
  while (!fitsOneLine() && size > minSize && guard < 150) {
    size = Math.max(minSize, size - 0.5);
    title.style.fontSize = `${size}px`;
    guard += 1;
  }
  title.dataset.titleFit = fitsOneLine() ? 'single-line' : 'wrapped';
}

/* ─────────────────────────── 倒计时 ─────────────────────────── */

let countdownTimer = 0;

function getChristmasInfo(now = new Date()) {
  const year = now.getFullYear();
  let start = new Date(year, 11, 25, 0, 0, 0, 0);
  let end = new Date(year, 11, 26, 0, 0, 0, 0);
  if (now >= end) {
    start = new Date(year + 1, 11, 25, 0, 0, 0, 0);
    end = new Date(year + 1, 11, 26, 0, 0, 0, 0);
  }
  return { isChristmas: now >= start && now < end, target: start, end };
}

function tickCountdown() {
  if (!state.content) return;
  const now = new Date();
  const info = getChristmasInfo(now);
  if (info.isChristmas) {
    els.countdown.classList.add('is-christmas');
    els.countdownClock.hidden = true;
    els.countdownToday.hidden = false;
    els.countdownToday.textContent = state.content.hero?.countdownToday || '圣诞快乐';
    return;
  }
  els.countdown.classList.remove('is-christmas');
  els.countdownClock.hidden = false;
  els.countdownToday.hidden = true;
  const difference = Math.max(0, info.target.getTime() - now.getTime());
  const totalSeconds = Math.floor(difference / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  els.cdDays.textContent = String(days).padStart(2, '0');
  els.cdHours.textContent = String(hours).padStart(2, '0');
  els.cdMinutes.textContent = String(minutes).padStart(2, '0');
  els.cdSeconds.textContent = String(seconds).padStart(2, '0');
}

/* ─────────────────────────── 拆信 ─────────────────────────── */

let letterFocusTimer = 0;

function setLetterOpen(open, { scroll = false, focus = false, animate = true } = {}) {
  state.letterOpen = Boolean(open);
  els.envelopeStage.hidden = state.letterOpen;
  els.letterPaper.hidden = !state.letterOpen;
  els.envelopeButton.setAttribute('aria-expanded', String(state.letterOpen));
  window.clearTimeout(letterFocusTimer);

  if (state.letterOpen) {
    safeStorageSet(window.sessionStorage, STORAGE.letter, '1');
    if (animate && !REDUCED_MOTION) {
      els.letterPaper.classList.remove('is-revealing');
      void els.letterPaper.offsetWidth;
      els.letterPaper.classList.add('is-revealing');
    }
    window.requestAnimationFrame(() => {
      if (scroll) {
        els.letterPaper.scrollIntoView({
          behavior: REDUCED_MOTION ? 'auto' : 'smooth',
          block: 'start',
        });
      }
      if (focus) {
        letterFocusTimer = window.setTimeout(
          () => els.letterPaper.focus({ preventScroll: true }),
          scroll && !REDUCED_MOTION ? 560 : 30,
        );
      }
    });
  } else {
    safeStorageRemove(window.sessionStorage, STORAGE.letter);
    els.letterPaper.classList.remove('is-revealing');
    window.requestAnimationFrame(() => {
      if (scroll) {
        els.envelopeButton.scrollIntoView({
          behavior: REDUCED_MOTION ? 'auto' : 'smooth',
          block: 'center',
        });
      }
      if (focus) {
        letterFocusTimer = window.setTimeout(
          () => els.envelopeButton.focus({ preventScroll: true }),
          scroll && !REDUCED_MOTION ? 420 : 30,
        );
      }
    });
  }
}

function restoreLetterState() {
  const saved = safeStorageGet(window.sessionStorage, STORAGE.letter) === '1';
  if (saved) setLetterOpen(true, { animate: false });
}

/* ─────────────────────────── 滚动入场 ─────────────────────────── */

function setupScrollReveal() {
  if (REDUCED_MOTION || !('IntersectionObserver' in window)) return;
  const targets = $$(
    '.letter .section-heading, .letter .envelope-stage, .rituals__heading, .ritual-list, .wishes__copy, .wishes__tree-wrap, .wish-card, .closing__inner',
  );
  for (const element of targets) element.classList.add('will-reveal');
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-revealed');
        observer.unobserve(entry.target);
      }
    },
    { threshold: 0.1, rootMargin: '0px 0px -36px 0px' },
  );
  for (const element of targets) observer.observe(element);
}

/* ─────────────────────────── 内容加载与同步 ─────────────────────────── */

async function fetchContentPayload() {
  const response = await fetch('/api/content', {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) throw new Error(`Content request failed: ${response.status}`);
  return response.json();
}

async function refreshContent({ notify = false, initial = false } = {}) {
  try {
    const payload = await fetchContentPayload();
    if (!payload || typeof payload.content !== 'object') throw new Error('Invalid content payload');
    if (!initial && payload.version === state.version && state.content) return;
    state.version = payload.version;
    renderContent(payload.content);
    if (notify) showToast('雪夜来信换了新的文字，已经为你更新。');
  } catch (error) {
    console.warn('内容加载失败:', error);
    if (initial) showToast('内容暂时没有加载出来，请检查网络后刷新页面。');
  }
}

function connectUpdates() {
  if (PREVIEW_MODE || !('EventSource' in window)) return;
  let source;
  try {
    source = new EventSource('/api/events');
  } catch {
    return;
  }
  source.onmessage = (event) => {
    try {
      const message = JSON.parse(event.data);
      if (message.type === 'update' && Number(message.version) !== state.version) {
        refreshContent({ notify: true });
      }
    } catch {
      /* 忽略心跳或无法识别的消息 */
    }
  };
  // EventSource 会在网络恢复后自动重连，不需要手动刷新页面。
}

function registerServiceWorker() {
  if (PREVIEW_MODE || !('serviceWorker' in navigator)) return;
  const localHost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  const secure = location.protocol === 'https:' || localHost;
  if (!secure) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((error) => {
      console.warn('Service Worker 注册失败:', error);
    });
  });
}

/* ─────────────────────────── 事件绑定 ─────────────────────────── */

function bindEvents() {
  // 全局按钮动作：拆信、摇雪、回到顶部
  document.addEventListener('click', (event) => {
    const trigger = event.target.closest('[data-action]');
    if (!trigger) return;
    const action = trigger.dataset.action;
    if (action === 'open-letter') {
      setLetterOpen(true, { scroll: true, focus: true });
    } else if (action === 'shake') {
      shakeSnow();
    } else if (action === 'back-to-top') {
      window.scrollTo({ top: 0, behavior: REDUCED_MOTION ? 'auto' : 'smooth' });
      if (state.content?.settings?.snowfall !== false) {
        window.setTimeout(shakeSnow, REDUCED_MOTION ? 0 : 720);
      }
    }
  });

  els.globeStage.addEventListener('click', shakeSnow);
  els.musicToggle.addEventListener('click', toggleMusic);

  els.envelopeButton.addEventListener('click', () => setLetterOpen(true, { scroll: true, focus: true }));
  els.letterClose.addEventListener('click', () => setLetterOpen(false, { scroll: true, focus: true }));
  els.letterPaper.addEventListener('animationend', (event) => {
    if (event.animationName === 'letterReveal') els.letterPaper.classList.remove('is-revealing');
  });

  els.ritualList.addEventListener('click', (event) => {
    const button = event.target.closest('.ritual');
    if (button) toggleRitual(Number(button.dataset.ritual));
  });

  els.wishOrbs.addEventListener('click', (event) => {
    const button = event.target.closest('.wish-orb');
    if (button) selectWish(Number(button.dataset.wish));
  });

  // 后台实时预览：接收尚未发布的草稿并即时渲染
  window.addEventListener('message', (event) => {
    if (!PREVIEW_MODE) return;
    if (event.origin !== window.location.origin) return;
    const data = event.data;
    if (!data || data.type !== 'snowletter:preview' || !data.content) return;
    renderContent(data.content);
    if (data.panel && data.panel !== state.previewPanel) {
      state.previewPanel = data.panel;
      focusPreviewPanel(data.panel);
    }
  });

  window.addEventListener('resize', () => {
    cancelAnimationFrame(titleFitFrame);
    titleFitFrame = requestAnimationFrame(fitHeroTitle);
  });

  if (PREVIEW_MODE) {
    // 告诉后台预览已经准备好接收草稿
    window.requestAnimationFrame(() => {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'snowletter:preview-ready' }, window.location.origin);
      }
    });
  }
}

function focusPreviewPanel(panel) {
  if (!PREVIEW_MODE) return;
  if (panel === 'letter') {
    setLetterOpen(true, { animate: false });
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        scrollPreviewTo('#letterPaper', 68);
      });
    });
    return;
  }
  if (panel === 'base') {
    window.scrollTo({ top: 0, behavior: 'auto' });
    return;
  }
  const selectorMap = { moments: '#rituals', wishes: '#wishes', closing: '#closing' };
  const selector = selectorMap[panel];
  if (!selector) return;
  window.requestAnimationFrame(() => scrollPreviewTo(selector, 76));
}

/**
 * 在预览 iframe 里直接滚动自己的文档。
 * 不使用 scrollIntoView，避免浏览器连同后台外层页面一起滚动。
 */
function scrollPreviewTo(selector, offset = 0) {
  const target = $(selector);
  if (!target) return;
  const top = target.getBoundingClientRect().top + window.scrollY - offset;
  window.scrollTo({ top: Math.max(0, top), behavior: 'auto' });
}

/* ─────────────────────────── 启动 ─────────────────────────── */

async function init() {
  loadRituals();
  buildGlobeSnow();
  bindEvents();
  setupTilt();
  setupScrollReveal();
  restoreLetterState();
  registerServiceWorker();

  await refreshContent({ initial: true });
  countdownTimer = window.setInterval(tickCountdown, 1000);
  if (!PREVIEW_MODE) connectUpdates();
}

init();
