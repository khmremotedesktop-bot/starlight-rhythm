// 오디오: 곡 재생, 정확한 박자 시계, 효과음 합성
const AC = window.AudioContext || window.webkitAudioContext;

export const audio = {
  ctx: null,
  master: null,
  music: null,
  sfx: null,
  buffers: new Map(),
  clockOffset: null, // 화면 시계(performance.now) ↔ 실제로 들리는 오디오 시간 차이

  init() {
    if (this.ctx) return;
    this.ctx = new AC({ latencyHint: 'interactive' });
    this.master = this.ctx.createGain();
    this.master.connect(this.ctx.destination);
    this.music = this.ctx.createGain();
    this.music.connect(this.master);
    this.sfx = this.ctx.createGain();
    this.sfx.gain.value = 0.55;
    this.sfx.connect(this.master);
    this.noise = this.makeNoise();
  },

  async unlock() {
    this.init();
    if (this.ctx.state !== 'running') {
      try { await this.ctx.resume(); } catch (e) { /* ignore */ }
    }
    const b = this.ctx.createBuffer(1, 1, 22050);
    const s = this.ctx.createBufferSource();
    s.buffer = b; s.connect(this.ctx.destination); s.start();
  },

  async load(url) {
    this.init();
    if (this.buffers.has(url)) return this.buffers.get(url);
    const res = await fetch(url);
    if (!res.ok) throw new Error('load failed ' + url);
    const data = await res.arrayBuffer();
    const buf = await new Promise((ok, bad) => {
      const p = this.ctx.decodeAudioData(data, ok, bad);
      if (p && p.then) p.then(ok, bad);
    });
    this.buffers.set(url, buf);
    return buf;
  },

  // 지금 이 순간(perf ms) 스피커로 나오고 있는 오디오 시간 (초)
  heardAt(perfMs) {
    const ctx = this.ctx;
    let est;
    if (ctx.getOutputTimestamp) {
      const ts = ctx.getOutputTimestamp();
      if (ts && ts.performanceTime > 0 && ts.contextTime > 0) {
        est = ts.contextTime - ts.performanceTime / 1000;
      }
    }
    if (est === undefined) {
      const lat = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
      est = ctx.currentTime - lat - performance.now() / 1000;
    }
    // 흔들림을 줄이기 위해 천천히 따라감
    if (this.clockOffset === null || Math.abs(est - this.clockOffset) > 0.05 || ctx.state !== 'running') {
      this.clockOffset = est;
    } else {
      this.clockOffset += (est - this.clockOffset) * 0.04;
    }
    return perfMs / 1000 + this.clockOffset;
  },

  resetClock() { this.clockOffset = null; },

  playMusic(buffer, when, offset = 0) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.music);
    this.music.gain.cancelScheduledValues(0);
    this.music.gain.value = 1;
    src.start(when, offset);
    return src;
  },

  makeNoise() {
    const len = this.ctx.sampleRate * 1;
    const b = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  },

  // ---------- 효과음 (직접 합성) ----------
  hit(lane, good = true) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'triangle';
    const base = [1568, 1760, 1976, 2093][lane] || 1760;
    o.frequency.setValueAtTime(good ? base : base * 0.5, t);
    o.frequency.exponentialRampToValueAtTime(base * 0.5, t + 0.06);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    o.connect(g); g.connect(this.sfx);
    o.start(t); o.stop(t + 0.1);
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 5000;
    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.25, t);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
    n.connect(f); f.connect(ng); ng.connect(this.sfx);
    n.start(t, Math.random() * 0.5, 0.04);
  },

  blip(freq = 880, dur = 0.08, vol = 0.25) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 1.5, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.sfx);
    o.start(t); o.stop(t + dur + 0.02);
  },

  click(when, accent) {
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.value = accent ? 1760 : 1320;
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(0.6, when + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.06);
    o.connect(g); g.connect(this.sfx);
    o.start(when); o.stop(when + 0.08);
  },

  // 은하수 등장 "샥~" 소리
  swoosh() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noise; n.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 1.6;
    f.frequency.setValueAtTime(400, t);
    f.frequency.exponentialRampToValueAtTime(7000, t + 0.45);
    f.frequency.exponentialRampToValueAtTime(2500, t + 0.9);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.0);
    n.connect(f); f.connect(g); g.connect(this.sfx);
    n.start(t); n.stop(t + 1.05);
    // 반짝이는 아르페지오
    [1318.5, 1568, 1975.5, 2637, 3136].forEach((fr, i) => {
      const o = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      const st = t + 0.18 + i * 0.06;
      o.type = 'sine'; o.frequency.value = fr;
      og.gain.setValueAtTime(0.0001, st);
      og.gain.exponentialRampToValueAtTime(0.16, st + 0.01);
      og.gain.exponentialRampToValueAtTime(0.0001, st + 0.5);
      o.connect(og); og.connect(this.sfx);
      o.start(st); o.stop(st + 0.55);
    });
  },

  // 실패: 테이프가 멈추듯 느려짐
  tapeStop(src) {
    if (!src || !this.ctx) return;
    const t = this.ctx.currentTime;
    try {
      src.playbackRate.cancelScheduledValues(t);
      src.playbackRate.setValueAtTime(1, t);
      src.playbackRate.exponentialRampToValueAtTime(0.25, t + 1.4);
      this.music.gain.setValueAtTime(this.music.gain.value, t);
      this.music.gain.linearRampToValueAtTime(0, t + 1.5);
      src.stop(t + 1.6);
    } catch (e) { /* ignore */ }
  },

  // 정해진 시각부터 소리를 줄이고 멈춤 (숏 버전 끝)
  scheduleFade(src, when, sec) {
    const gn = this.music.gain;
    gn.setValueAtTime(1, when);
    gn.linearRampToValueAtTime(0, when + sec);
    try { src.stop(when + sec + 0.05); } catch (e) { /* ignore */ }
  },

  fadeOut(src, sec = 0.6) {
    if (!src || !this.ctx) return;
    const t = this.ctx.currentTime;
    try {
      this.music.gain.setValueAtTime(this.music.gain.value, t);
      this.music.gain.linearRampToValueAtTime(0, t + sec);
      src.stop(t + sec + 0.05);
    } catch (e) { /* ignore */ }
  },
};
