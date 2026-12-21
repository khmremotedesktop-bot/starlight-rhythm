// 게임 본체: 시간 계산, 판정, 그리기
import { audio } from './audio.js';
import { glowSprite, sparkleSprite, hexA, GALAXY_COLORS } from './fx.js';

export const LANE_COLORS = ['#5fe6ff', '#ff7ad9', '#ff7ad9', '#5fe6ff'];
const CHORD_COLOR = '#ffd86b';
const FEVER_COLOR = '#ffe39a';
// 판정 범위 (초)
const WIN = { perfect: 0.07, great: 0.115, good: 0.155, early: 0.19 };
const BASE = { perfect: 1000, great: 700, good: 300, miss: 0 };
const ACC = { perfect: 1, great: 0.7, good: 0.3, miss: 0 };
const MAX_MISS = 10; // 기본 목숨 (생명의 별 아이템이면 15)
const FEVER_TIME = 15;
const LEAD = 2.4;
const KEY_LABEL = ['D', 'F', 'J', 'K'];
export const KEYMAP = { KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3, KeyS: 0, KeyL: 3 };

export class Game {
  constructor({ canvas, fx, dom, settings, onEnd }) {
    this.cv = canvas;
    this.g = canvas.getContext('2d');
    this.fx = fx;
    this.dom = dom;
    this.settings = settings;
    this.onEnd = onEnd;
    this.active = false;
    this.paused = false;
    this.laneDown = [0, 0, 0, 0];
    this.laneFlash = [0, 0, 0, 0];
    this.laneColor = ['#fff', '#fff', '#fff', '#fff'];
    this.pointerLane = new Map();
  }

  // ---------- 화면 배치 ----------
  layout(W, H) {
    this.W = W; this.H = H;
    const land = W > H * 1.05;
    this.land = land;
    this.judgeY = H * (land ? 0.82 : 0.84);
    this.bottomW = land ? Math.min(W * 0.62, H * 1.3) : W * 0.94;
    this.vy = -1.15 * H;
    this.topY = H * 0.035;
    this.cx = W / 2;
    this.D = (this.judgeY - this.vy) / (this.topY - this.vy) - 1;
    this.noteH = Math.max(24, Math.min(W, H) * 0.042);
    this.ND = this.noteH / (this.judgeY - this.vy);
    const gauge = this.dom.gauge;
    if (land) {
      const gx = this.cx - this.bottomW / 2 - Math.max(46, W * 0.045);
      Object.assign(gauge.style, { left: Math.max(14, gx) + 'px', top: H * 0.26 + 'px', height: H * 0.44 + 'px' });
    } else {
      Object.assign(gauge.style, { left: '14px', top: H * 0.12 + 'px', height: H * 0.26 + 'px' });
    }
  }

  yAt(d) { return this.vy + (this.judgeY - this.vy) / (1 + d); }
  wAt(y) { return this.bottomW * (y - this.vy) / (this.judgeY - this.vy); }
  xAt(edge, y) { return this.cx + (edge / 4 - 0.5) * this.wAt(y); }
  laneFromX(x) {
    const l = Math.floor((x - (this.cx - this.bottomW / 2)) / (this.bottomW / 4));
    return Math.max(0, Math.min(3, l));
  }

  // ---------- 시작 ----------
  start(song, diff, buffer, mode = 'full', items = {}) {
    // 아이템 효과
    this.items = items;
    this.autoItem = !!items.auto;
    this.maxMiss = MAX_MISS + (items.life ? 5 : 0);
    this.shieldLeft = items.shield ? 3 : 0;
    this.scoreMul = items.rainbow ? 2 : items.card ? 1.5 : 1;
    const jw = items.feather ? 1.5 : 1;
    this.win = { perfect: WIN.perfect * jw, great: WIN.great * jw, good: WIN.good * jw, early: WIN.early * jw };
    this.song = song;
    this.diff = diff;
    this.mode = mode;
    this.buffer = buffer;
    const chart = song.charts[diff];
    // 숏 버전: 곡 앞부분만 (한 구절이 끝나는 곳까지) 하고 소리를 줄이며 끝냄
    const cut = mode === 'short' && song.shortEnd ? song.shortEnd : Infinity;
    this.cut = cut;
    this.playLen = cut === Infinity ? song.duration : cut + 3;
    const raw = chart.notes.filter(([t, , dur]) => t + dur <= cut + 0.01);
    this.notes = raw.map(([t, lane, dur], i) => ({
      i, t, lane, dur, end: t + dur, state: 0, chord: false, missAt: 0, holding: false,
    }));
    const byTime = new Map();
    for (const n of this.notes) {
      const k = Math.round(n.t * 1000);
      if (!byTime.has(k)) byTime.set(k, []);
      byTime.get(k).push(n);
    }
    this.chordPairs = [];
    for (const arr of byTime.values()) if (arr.length > 1) { arr.forEach((n) => (n.chord = true)); this.chordPairs.push(arr); }
    this.lanes = [[], [], [], []];
    for (const n of this.notes) this.lanes[n.lane].push(n);
    this.laneIdx = [0, 0, 0, 0];
    this.hold = [null, null, null, null];
    this.totalJudge = this.notes.reduce((s, n) => s + (n.dur > 0 ? 2 : 1), 0);
    this.lastEnd = this.notes.reduce((m, n) => Math.max(m, n.end), 0);
    this.period = 60 / song.bpm;
    this.offsetBeat = song.offset;
    const nps = this.notes.length / Math.min(song.duration, this.playLen);
    this.gaugeGain = (100 / Math.max(20, nps * 28)) * (items.star ? 2 : 1);

    this.stats = { perfect: 0, great: 0, good: 0, miss: 0 };
    this.score = 0; this.shownScore = 0;
    this.combo = 0; this.maxCombo = 0; this.comboBump = 0;
    this.accSum = 0; this.judged = 0;
    this.misses = 0;
    this.gauge = 0; this.fever = false; this.feverLeft = 0; this.warp = 0; this.feverCount = 0;
    this.popup = null;
    this.failed = false; this.finished = false;
    this.laneDown = [0, 0, 0, 0];
    this.pointerLane.clear();
    this.laneFlash = [0, 0, 0, 0];

    audio.resetClock();
    this.startAt = audio.ctx.currentTime + LEAD;
    this.src = audio.playMusic(buffer, this.startAt, 0);
    if (cut !== Infinity) audio.scheduleFade(this.src, this.startAt + cut + 0.4, 2.6);
    this.active = true;
    this.paused = false;
    this.readyShown = false;
    this.dom.hudSong.textContent = song.title;
    this.dom.hudDiff.textContent = (diff === 'vhard' ? 'VERY HARD' : diff.toUpperCase()) + '  LV.' + chart.level + (mode === 'short' ? '  ·  SHORT' : '  ·  FULL');
    this.renderLives();
    this.setGauge(0);
    this.endFeverDom();
    this.dom.hudScore.textContent = '0';
    this.showCount('READY');
  }

  stop() {
    this.active = false;
    if (this.src) { try { this.src.stop(); } catch (e) { /* ignore */ } this.src = null; }
    this.endFeverDom();
  }

  songTime(perfMs) {
    return audio.heardAt(perfMs) - this.startAt - this.settings.offset / 1000;
  }

  // ---------- 입력 ----------
  press(lane, perfMs) {
    if (!this.active || this.paused || this.finished) return;
    this.laneDown[lane]++;
    this.laneFlash[lane] = Math.max(this.laneFlash[lane], 0.6);
    if (this.laneDown[lane] > 1) return;
    const t = this.songTime(perfMs);
    const q = this.lanes[lane];
    let cand = null;
    for (let k = this.laneIdx[lane]; k < q.length; k++) {
      const n = q[k];
      if (n.t > t + this.win.early) break;
      if (n.state !== 0) continue;
      if (n.t < t - this.win.good) continue;
      cand = n; break;
    }
    if (!cand) { this.laneColor[lane] = '#ffffff'; return; }
    const diff = t - cand.t;
    const ad = Math.abs(diff);
    let kind;
    if (ad <= this.win.perfect) kind = 'perfect';
    else if (ad <= this.win.great) kind = 'great';
    else if (ad <= this.win.good) kind = 'good';
    else kind = 'miss';
    if (kind === 'miss') {
      cand.state = 3; cand.missAt = t;
      if (cand.dur > 0) this.addAcc(0);
      this.judge('miss', lane, diff);
      return;
    }
    if (cand.dur > 0) {
      cand.state = 1; cand.holding = true;
      this.hold[lane] = cand;
    } else {
      cand.state = 2;
    }
    this.judge(kind, lane, diff, cand);
  }

  release(lane, perfMs) {
    if (!this.active) return;
    this.laneDown[lane] = Math.max(0, this.laneDown[lane] - 1);
    if (this.laneDown[lane] > 0 || this.paused) return;
    const n = this.hold[lane];
    if (!n) return;
    const t = this.songTime(perfMs);
    this.hold[lane] = null;
    n.holding = false;
    if (t >= n.end - 0.16) {
      n.state = 2;
      this.judge('perfect', lane, 0, n, true);
    } else {
      n.state = 3; n.missAt = t;
      this.judge('miss', lane, 0, n, true);
    }
  }

  releaseAll() {
    this.laneDown = [0, 0, 0, 0];
    this.pointerLane.clear();
  }

  // ---------- 판정 ----------
  addAcc(v) { this.accSum += v; this.judged++; }

  judge(kind, lane, diff, note, isTail = false) {
    const now = performance.now();
    this.stats[kind]++;
    this.addAcc(ACC[kind]);
    if (kind === 'miss' && this.shieldLeft > 0) {
      // 별빛 방패: 목숨과 콤보를 지켜 줌
      this.shieldLeft--;
      this.popup = { kind: 'guard', at: now, fs: '' };
      this.renderLives();
      return;
    }
    if (kind === 'miss') {
      this.combo = 0;
      this.misses++;
      if (!this.fever) this.setGauge(this.gauge - 8);
      this.renderLives();
      if (this.misses >= this.maxMiss) this.fail();
    } else {
      this.combo++;
      this.comboBump = 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      const mul = (this.fever ? 2 : 1) * this.scoreMul;
      this.score += Math.round(BASE[kind] * (1 + Math.min(this.combo, 200) / 400) * mul);
      if (!this.fever) {
        const gain = { perfect: 1, great: 0.7, good: 0.25 }[kind] * this.gaugeGain;
        this.setGauge(this.gauge + gain);
        if (this.gauge >= 100) this.startFever();
      }
      const x = (this.xAt(lane, this.judgeY) + this.xAt(lane + 1, this.judgeY)) / 2;
      const color = this.fever ? FEVER_COLOR : note && note.chord ? CHORD_COLOR : LANE_COLORS[lane];
      const power = kind === 'perfect' ? 1.5 : kind === 'great' ? 1 : 0.6;
      const sc = this.bottomW / 800;
      if (this.fever) {
        this.fx.burst(x, this.judgeY, GALAXY_COLORS, power, sc * 1.15);
        const n = kind === 'perfect' ? 2 : 1;
        for (let i = 0; i < n; i++) this.fx.risingStar(x, this.judgeY, sc);
      } else {
        this.fx.burst(x, this.judgeY, color, power, sc);
      }
      this.laneFlash[lane] = 1;
      this.laneColor[lane] = color;
      if (this.settings.hitSound && !isTail) audio.hit(lane, kind !== 'good');
    }
    this.popup = { kind, at: now, fs: kind === 'great' || kind === 'good' ? (diff < 0 ? 'FAST' : 'SLOW') : '' };
  }

  setGauge(v) {
    this.gauge = Math.max(0, Math.min(100, v));
    this.dom.gaugeFill.style.height = this.gauge + '%';
    this.dom.gauge.classList.toggle('full', this.gauge >= 100 && !this.fever);
  }

  startFever() {
    this.fever = true;
    this.feverLeft = FEVER_TIME;
    this.feverCount++;
    this.warp = 1;
    this.setGauge(100);
    const d = this.dom;
    d.milky.classList.add('on');
    d.hudMul.classList.add('on');
    d.gauge.classList.add('fever');
    restartAnim(d.flash, 'go');
    restartAnim(d.feverBanner, 'go');
    audio.swoosh();
    for (let i = 0; i < 16; i++) this.fx.meteor(true);
    for (let i = 0; i < 4; i++) setTimeout(() => this.fx.firework(this.W * (0.15 + Math.random() * 0.7), this.H * (0.1 + Math.random() * 0.3), Math.min(this.W, this.H) / 700), 250 + i * 180);
    this.lastBeat = null;
  }

  endFeverDom() {
    const d = this.dom;
    d.milky.classList.remove('on');
    d.hudMul.classList.remove('on');
    d.gauge.classList.remove('fever');
  }

  renderLives() {
    const max = this.maxMiss || MAX_MISS;
    const left = max - this.misses;
    const el = this.dom.hudLives;
    if (el.children.length !== max) {
      el.innerHTML = '';
      for (let i = 0; i < max; i++) { const s = document.createElement('span'); s.textContent = '★'; el.appendChild(s); }
    }
    el.dataset.shield = this.shieldLeft ? '🛡️'.repeat(this.shieldLeft) : '';
    [...el.children].forEach((s, i) => s.classList.toggle('off', i >= left));
    el.classList.toggle('danger', left <= 3);
  }

  showCount(text) {
    const c = this.dom.countdown;
    c.textContent = text;
    restartAnim(c, 'go');
  }

  fail() {
    if (this.failed || this.finished) return;
    this.failed = true;
    this.finished = true;
    document.body.classList.add('failing');
    audio.tapeStop(this.src);
    this.src = null;
    this.showCount('FAILED');
    setTimeout(() => this.finish(), 1900);
  }

  finish() {
    if (!this.active) return;
    this.active = false;
    this.fever = false;
    this.endFeverDom();
    document.body.classList.remove('failing');
    const acc = this.judged ? (this.accSum / this.totalJudge) * 100 : 0;
    const full = !this.failed && this.stats.miss === 0;
    const allP = full && this.stats.great === 0 && this.stats.good === 0;
    this.onEnd({
      song: this.song, diff: this.diff, mode: this.mode, score: this.score, stats: { ...this.stats }, maxCombo: this.maxCombo,
      acc, failed: this.failed, fullCombo: full, allPerfect: allP,
    });
  }

  // ---------- 매 프레임 ----------
  update(now, dt) {
    if (!this.active || this.paused) return;
    const t = this.songTime(now);
    this.t = t;
    if (!this.readyShown && t > -0.55) { this.readyShown = true; this.showCount('GO!'); }

    if (!this.finished && (this.settings.auto || this.autoItem)) this.autoPlay(t, now);
    if (!this.finished) {
      for (let lane = 0; lane < 4; lane++) {
        const q = this.lanes[lane];
        let k = this.laneIdx[lane];
        while (k < q.length) {
          const n = q[k];
          if (n.state === 0 && t > n.t + this.win.good) {
            n.state = 3; n.missAt = t;
            if (n.dur > 0) this.addAcc(0);
            this.judge('miss', lane, 0, n);
            if (this.failed) break;
          }
          if (n.state === 1) {
            if (t >= n.end) { n.state = 2; n.holding = false; this.hold[lane] = null; this.judge('perfect', lane, 0, n, true); }
            else if (Math.random() < 0.5) {
              const x = (this.xAt(lane, this.judgeY) + this.xAt(lane + 1, this.judgeY)) / 2;
              this.fx.trail(x, this.judgeY, this.fever ? FEVER_COLOR : LANE_COLORS[lane], this.bottomW / 800);
              this.laneFlash[lane] = Math.max(this.laneFlash[lane], 0.7);
            }
          }
          if ((n.state === 2 || n.state === 3) && k === this.laneIdx[lane]) { this.laneIdx[lane]++; k++; continue; }
          if (n.t > t + 1) break;
          k++;
        }
      }
      if (this.fever) {
        this.feverLeft -= dt;
        this.setGauge((this.feverLeft / FEVER_TIME) * 100);
        // 마디마다 하늘에서 별 불꽃
        const beat = Math.floor((t - this.offsetBeat) / this.period);
        if (this.lastBeat !== null && beat !== this.lastBeat && ((beat % 4) + 4) % 4 === 0) {
          const sc = Math.min(this.W, this.H) / 700;
          this.fx.firework(this.W * (0.1 + Math.random() * 0.8), this.H * (0.08 + Math.random() * 0.3), sc);
          if (!this.settings.low) this.fx.firework(this.W * (0.1 + Math.random() * 0.8), this.H * (0.08 + Math.random() * 0.3), sc * 0.8);
        }
        this.lastBeat = beat;
        if (this.feverLeft <= 0) {
          this.fever = false; this.endFeverDom(); this.setGauge(0);
          const sc = this.bottomW / 800;
          for (let l = 0; l < 4; l++) this.fx.burst((this.xAt(l, this.judgeY) + this.xAt(l + 1, this.judgeY)) / 2, this.judgeY, GALAXY_COLORS, 1.6, sc);
        }
      }
      if (!this.failed && t > this.lastEnd + 1.6 && this.laneIdx.every((k, l) => k >= this.lanes[l].length)) {
        this.finished = true;
        const s = this.stats;
        if (s.miss === 0) this.showCount(s.great + s.good === 0 ? 'ALL PERFECT' : 'FULL COMBO');
        else this.showCount('CLEAR!');
        audio.fadeOut(this.src, 2.2);
        setTimeout(() => this.finish(), 2400);
      }
    }
    for (let l = 0; l < 4; l++) this.laneFlash[l] = Math.max(this.laneDown[l] ? 0.35 : 0, this.laneFlash[l] - dt * 3.2);
    this.comboBump = Math.max(0, this.comboBump - dt * 7);
    this.warp = Math.max(0, this.warp - dt * 1.2);
    if (this.shownScore !== this.score) {
      this.shownScore += Math.ceil((this.score - this.shownScore) * Math.min(1, dt * 14));
      if (Math.abs(this.score - this.shownScore) < 3) this.shownScore = this.score;
      this.dom.hudScore.textContent = this.shownScore.toLocaleString('en-US');
    }
    const prog = Math.max(0, Math.min(1, t / this.playLen));
    this.dom.prog.style.width = (prog * 100).toFixed(2) + '%';
  }

  // 테스트용 자동 연주 (?auto=1)
  autoPlay(t, now) {
    for (let lane = 0; lane < 4; lane++) {
      const h = this.hold[lane];
      if (h && t >= h.end - 0.02) this.release(lane, now);
      const q = this.lanes[lane];
      for (let k = this.laneIdx[lane]; k < q.length && q[k].t <= t; k++) {
        const n = q[k];
        if (n.state === 0) {
          if (this.settings.auto === 2) { if (n.skip === undefined) n.skip = Math.random() < 0.3; if (n.skip) continue; }
          this.press(lane, now);
          if (n.dur === 0) this.release(lane, now);
        }
      }
    }
  }

  beatPulse() {
    if (!this.active || this.t === undefined) return 0;
    const ph = (this.t - this.offsetBeat) / this.period;
    if (ph < 0) return 0;
    const f = ph - Math.floor(ph);
    return Math.pow(1 - f, 4);
  }

  // ---------- 그리기 ----------
  draw(now) {
    if (!this.active && !this.finished) return;
    const g = this.g;
    // 화면 싱크: 그린 화면이 실제로 보이기까지 걸리는 시간만큼 앞당겨 그림
    const t = (this.t ?? -LEAD) + (this.settings.visualLead || 0) / 1000;
    const { judgeY, topY, cx, W, H } = this;
    const speed = this.settings.speed;
    const T = 6.5 / speed;
    const v = this.D / T;
    const fever = this.fever;
    const pulse = this.beatPulse();

    // 워프 (은하수 진입 순간)
    if (this.warp > 0) this.drawWarp(g, this.warp);
    if (fever) this.drawFeverAura(g, t, v, pulse);

    // 길 바탕
    const xl0 = this.xAt(0, topY), xr0 = this.xAt(4, topY);
    const xl1 = this.xAt(0, H), xr1 = this.xAt(4, H);
    g.save();
    g.beginPath();
    g.moveTo(xl0, topY); g.lineTo(xr0, topY); g.lineTo(xr1, H); g.lineTo(xl1, H); g.closePath();
    const bg = g.createLinearGradient(0, topY, 0, H);
    bg.addColorStop(0, 'rgba(8,6,28,0)');
    bg.addColorStop(0.45, fever ? 'rgba(40,20,50,0.55)' : 'rgba(8,6,28,0.55)');
    bg.addColorStop(1, fever ? 'rgba(50,25,40,0.82)' : 'rgba(6,5,22,0.85)');
    g.fillStyle = bg;
    g.fill();
    g.clip();

    // 누르는 줄 빛기둥
    g.globalCompositeOperation = 'lighter';
    const beamTop = this.yAt(this.D * 0.45);
    for (let l = 0; l < 4; l++) {
      const a = this.laneFlash[l];
      if (a <= 0.01) continue;
      const col = this.laneDown[l] && a < 0.4 ? LANE_COLORS[l] : this.laneColor[l] === '#ffffff' ? LANE_COLORS[l] : this.laneColor[l];
      const grd = g.createLinearGradient(0, judgeY, 0, beamTop);
      grd.addColorStop(0, hexA(col, 0.55 * a));
      grd.addColorStop(1, hexA(col, 0));
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(this.xAt(l, beamTop), beamTop); g.lineTo(this.xAt(l + 1, beamTop), beamTop);
      g.lineTo(this.xAt(l + 1, H), H); g.lineTo(this.xAt(l, H), H); g.closePath();
      g.fill();
    }

    // 박자 줄
    const firstBeat = Math.ceil((t - 0.3 - this.offsetBeat) / this.period);
    for (let k = firstBeat; ; k++) {
      const tb = this.offsetBeat + k * this.period;
      const d = (tb - t) * v;
      if (d > this.D) break;
      if (d < -0.1) continue;
      const y = this.yAt(d);
      const bar = ((k % 4) + 4) % 4 === 0;
      const depthA = Math.min(1, (1 - d / this.D) * 1.4);
      g.strokeStyle = fever ? `rgba(255,220,150,${(bar ? 0.4 : 0.14) * depthA})` : `rgba(170,190,255,${(bar ? 0.32 : 0.1) * depthA})`;
      g.lineWidth = bar ? 2 : 1;
      g.beginPath(); g.moveTo(this.xAt(0, y), y); g.lineTo(this.xAt(4, y), y); g.stroke();
    }
    g.globalCompositeOperation = 'source-over';
    g.restore();

    // 줄 경계선
    g.save();
    for (let e = 0; e <= 4; e++) {
      const outer = e === 0 || e === 4;
      const grd = g.createLinearGradient(0, topY, 0, H);
      const col = outer ? (fever ? FEVER_COLOR : '#7fdcff') : '#b8c4ff';
      grd.addColorStop(0, hexA(col, 0));
      grd.addColorStop(0.6, hexA(col, outer ? 0.75 : 0.18));
      grd.addColorStop(1, hexA(col, outer ? 0.9 : 0.25));
      g.strokeStyle = grd;
      g.lineWidth = outer ? 3 + pulse * 2 : 1;
      g.beginPath(); g.moveTo(this.xAt(e, topY), topY); g.lineTo(this.xAt(e, H), H); g.stroke();
      if (outer) {
        g.globalCompositeOperation = 'lighter';
        g.lineWidth = 12;
        g.strokeStyle = grd;
        g.globalAlpha = 0.18 + pulse * 0.2;
        g.beginPath(); g.moveTo(this.xAt(e, topY), topY); g.lineTo(this.xAt(e, H), H); g.stroke();
        g.globalAlpha = 1;
        g.globalCompositeOperation = 'source-over';
      }
    }
    g.restore();

    // 판정선 + 받침
    this.drawJudgeLine(g, pulse);

    // 콤보 (노트 뒤에)
    this.drawCombo(g);

    // 노트
    this.drawNotes(g, t, v);

    // 키 글자
    if (this.settings.showKeys) {
      g.save();
      g.font = `700 ${Math.round(H * 0.03)}px Orbitron, sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const ky = judgeY + (H - judgeY) * 0.55;
      for (let l = 0; l < 4; l++) {
        const x = (this.xAt(l, ky) + this.xAt(l + 1, ky)) / 2;
        g.fillStyle = this.laneDown[l] ? '#ffffff' : 'rgba(255,255,255,0.28)';
        g.fillText(KEY_LABEL[l], x, ky);
      }
      g.restore();
    }
  }

  // 은하수 모드: 화면 가장자리 빛 + 레일을 타고 내려오는 별빛
  drawFeverAura(g, t, v, pulse) {
    const { W, H, D } = this;
    const beat = Math.floor((t - this.offsetBeat) / this.period);
    const col = GALAXY_COLORS[((beat % 3) + 3) % 3];
    const fadeIn = Math.min(1, (FEVER_TIME - this.feverLeft) * 2);
    const fadeOut = Math.min(1, this.feverLeft * 1.5);
    const k = fadeIn * fadeOut;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const gl = glowSprite(col, 128);
    g.globalAlpha = (0.22 + pulse * 0.4) * k;
    g.drawImage(gl, -W * 0.22, -H * 0.2, W * 0.44, H * 1.4);
    g.drawImage(gl, W - W * 0.22, -H * 0.2, W * 0.44, H * 1.4);
    const top = glowSprite('#ffe39a', 128);
    g.globalAlpha = (0.12 + pulse * 0.2) * k;
    g.drawImage(top, W * 0.1, -H * 0.35, W * 0.8, H * 0.6);
    // 레일 별빛
    const sp = sparkleSprite('#fff4c8', 64);
    const N = this.settings.low ? 6 : 12;
    for (const edge of [0, 4]) {
      for (let i = 0; i < N; i++) {
        const f = (i / N + t * 0.9) % 1;
        const d = D * (1 - f);
        const y = this.yAt(d);
        const x = this.xAt(edge, y);
        const s = 10 + 26 * f;
        g.globalAlpha = Math.min(1, f * 2) * k;
        g.drawImage(sp, x - s / 2, y - s / 2, s, s);
      }
    }
    g.restore();
  }

  drawWarp(g, k) {
    const { cx, W, H } = this;
    const oy = H * 0.3;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const n = 70;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (i % 3) * 0.13;
      const r0 = (1 - k) * Math.max(W, H) * 0.9 + 40 + (i * 37) % 120;
      const len = 120 + k * 380 + ((i * 53) % 160);
      const x0 = cx + Math.cos(a) * r0, y0 = oy + Math.sin(a) * r0;
      const x1 = cx + Math.cos(a) * (r0 + len), y1 = oy + Math.sin(a) * (r0 + len);
      const grd = g.createLinearGradient(x0, y0, x1, y1);
      const col = ['#9ff3ff', '#ffffff', '#ffb8ef', '#ffe39a'][i % 4];
      grd.addColorStop(0, hexA(col, 0));
      grd.addColorStop(1, hexA(col, 0.8 * k));
      g.strokeStyle = grd;
      g.lineWidth = 2 + (i % 3);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
    g.restore();
  }

  drawJudgeLine(g, pulse) {
    const { judgeY: y, bottomW, cx, H } = this;
    const fever = this.fever;
    g.save();
    g.globalCompositeOperation = 'lighter';
    const col = fever ? FEVER_COLOR : '#9fe9ff';
    const gl = glowSprite(col, 128);
    g.globalAlpha = 0.5 + pulse * 0.35;
    g.drawImage(gl, cx - bottomW * 0.62, y - H * 0.05, bottomW * 1.24, H * 0.1);
    g.globalAlpha = 1;
    g.fillStyle = '#ffffff';
    g.fillRect(cx - bottomW / 2, y - 1.5, bottomW, 3);
    // 받침칸
    const nh = this.noteH;
    for (let l = 0; l < 4; l++) {
      const x0 = this.xAt(l, y) + 6, x1 = this.xAt(l + 1, y) - 6;
      const down = this.laneDown[l] > 0;
      g.strokeStyle = down ? '#ffffff' : hexA(LANE_COLORS[l], 0.55);
      g.lineWidth = down ? 3 : 2;
      roundRect(g, x0, y - nh / 2, x1 - x0, nh, nh * 0.3);
      g.stroke();
      if (down) {
        g.fillStyle = hexA(LANE_COLORS[l], 0.35);
        g.fill();
      }
    }
    g.restore();
  }

  noteQuad(lane, d, inset) {
    // 노트 가운데가 박자 시각에 판정선 한가운데 오도록
    const y1 = this.yAt(d - this.ND / 2);
    const y0 = this.yAt(d + this.ND / 2);
    const w1 = this.wAt(y1) / 4, w0 = this.wAt(y0) / 4;
    return {
      y0, y1,
      a: this.xAt(lane, y0) + w0 * inset, b: this.xAt(lane + 1, y0) - w0 * inset,
      c: this.xAt(lane + 1, y1) - w1 * inset, e: this.xAt(lane, y1) + w1 * inset,
    };
  }

  drawNotes(g, t, v) {
    const D = this.D;
    const fever = this.fever;
    const tMax = t + D / v + 0.05;
    const tMin = t - 0.35;
    g.save();
    // 동시치기 연결선
    for (const arr of this.chordPairs) {
      const n0 = arr[0];
      if (n0.t > tMax || n0.t < t - 0.05) continue;
      if (arr.every((n) => n.state !== 0)) continue;
      const d = (n0.t - t) * v;
      if (d > D || d < 0) continue;
      const y = this.yAt(d);
      const lanes = arr.map((n) => n.lane).sort();
      const xa = (this.xAt(lanes[0], y) + this.xAt(lanes[0] + 1, y)) / 2;
      const xb = (this.xAt(lanes[lanes.length - 1], y) + this.xAt(lanes[lanes.length - 1] + 1, y)) / 2;
      const fade = Math.min(1, (1 - d / D) * 2);
      g.strokeStyle = hexA(CHORD_COLOR, 0.55 * fade);
      g.lineWidth = Math.max(2, this.noteH * 0.18 * (y - this.vy) / (this.judgeY - this.vy));
      g.beginPath(); g.moveTo(xa, y); g.lineTo(xb, y); g.stroke();
    }

    for (let lane = 0; lane < 4; lane++) {
      const q = this.lanes[lane];
      // 지나간 노트도 잠깐 보이도록 조금 앞에서부터
      let k = this.laneIdx[lane];
      while (k > 0 && q[k - 1].end > tMin) k--;
      for (; k < q.length; k++) {
        const n = q[k];
        if (n.t > tMax) break;
        if (n.state === 2 && n.dur === 0) continue;
        if (n.state === 2 && n.end < t) continue;
        if (n.end < tMin) continue;
        const missed = n.state === 3;
        const color = missed ? '#6a6f88' : fever ? FEVER_COLOR : n.chord ? CHORD_COLOR : LANE_COLORS[lane];
        const fade = Math.min(1, (1 - ((n.t - t) * v) / D) * 2.2);
        // 롱노트 몸통
        if (n.dur > 0) {
          const dh = n.state === 1 ? 0 : (n.t - t) * v;
          const de = Math.min(D, (n.end - t) * v);
          if (de > dh && de > -0.3) {
            const yh = this.yAt(Math.max(-0.25, dh)), ye = this.yAt(de);
            const ins = 0.2;
            const wh = this.wAt(yh) / 4, we = this.wAt(ye) / 4;
            const holding = n.state === 1;
            const grd = g.createLinearGradient(0, ye, 0, yh);
            grd.addColorStop(0, hexA(color, missed ? 0.12 : 0.2));
            grd.addColorStop(1, hexA(color, missed ? 0.18 : holding ? 0.75 : 0.45));
            g.fillStyle = grd;
            g.beginPath();
            g.moveTo(this.xAt(lane, ye) + we * ins, ye); g.lineTo(this.xAt(lane + 1, ye) - we * ins, ye);
            g.lineTo(this.xAt(lane + 1, yh) - wh * ins, yh); g.lineTo(this.xAt(lane, yh) + wh * ins, yh);
            g.closePath(); g.fill();
            g.strokeStyle = hexA(color, missed ? 0.3 : 0.9);
            g.lineWidth = 2;
            g.beginPath();
            g.moveTo(this.xAt(lane, ye) + we * ins, ye); g.lineTo(this.xAt(lane, yh) + wh * ins, yh);
            g.moveTo(this.xAt(lane + 1, ye) - we * ins, ye); g.lineTo(this.xAt(lane + 1, yh) - wh * ins, yh);
            g.stroke();
            if (holding) {
              g.globalCompositeOperation = 'lighter';
              const gl = glowSprite(color, 64);
              const xm = (this.xAt(lane, yh) + this.xAt(lane + 1, yh)) / 2;
              g.globalAlpha = 0.5 + Math.random() * 0.3;
              g.drawImage(gl, xm - wh * 0.9, ye, wh * 1.8, yh - ye);
              g.globalAlpha = 1;
              g.globalCompositeOperation = 'source-over';
            }
            // 끝 뚜껑
            if (de < D) this.drawTile(g, lane, de, color, 0.7 * fade, true);
          }
        }
        if (n.state === 1) { this.drawTile(g, lane, 0, color, 1, false, true); continue; }
        const d = (n.t - t) * v;
        if (d > D || d < -0.35) continue;
        this.drawTile(g, lane, d, color, missed ? Math.max(0, 0.6 - (t - n.missAt) * 2) : fade, false);
      }
    }
    g.restore();
  }

  drawTile(g, lane, d, color, alpha, small = false, glowHard = false) {
    if (alpha <= 0) return;
    const q = this.noteQuad(lane, d, small ? 0.16 : 0.05);
    const h = q.y1 - q.y0;
    g.globalAlpha = alpha;
    // 빛 번짐
    g.globalCompositeOperation = 'lighter';
    const gl = glowSprite(color, 64);
    const xm = (q.e + q.c) / 2, wm = q.c - q.e;
    g.globalAlpha = alpha * (glowHard ? 0.9 : 0.5);
    g.drawImage(gl, xm - wm * 0.75, q.y0 - h * 1.4, wm * 1.5, h * 3.8);
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = alpha;
    // 몸체 (사다리꼴 타일)
    const grd = g.createLinearGradient(0, q.y0, 0, q.y1);
    grd.addColorStop(0, '#ffffff');
    grd.addColorStop(0.35, color);
    grd.addColorStop(1, hexA(color, 0.75));
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(q.a, q.y0); g.lineTo(q.b, q.y0); g.lineTo(q.c, q.y1); g.lineTo(q.e, q.y1); g.closePath();
    g.fill();
    // 앞쪽 하이라이트
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = Math.max(1.5, h * 0.14);
    g.beginPath(); g.moveTo(q.e + 2, q.y1 - h * 0.12); g.lineTo(q.c - 2, q.y1 - h * 0.12); g.stroke();
    if (this.fever && !small) {
      g.globalCompositeOperation = 'lighter';
      const sp = sparkleSprite('#fff4c8', 64);
      const s = h * 2.4;
      g.drawImage(sp, xm - s / 2 + Math.sin(d * 40 + lane) * wm * 0.3, q.y0 + h / 2 - s / 2, s, s);
      g.globalCompositeOperation = 'source-over';
    }
    g.globalAlpha = 1;
  }

  drawCombo(g) {
    const { cx, H, W } = this;
    const base = Math.min(W, H);
    if (this.combo >= 3) {
      const s = 1 + this.comboBump * 0.18;
      const y = H * (this.land ? 0.36 : 0.38);
      g.save();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.globalCompositeOperation = 'lighter';
      const gl = glowSprite(this.fever ? FEVER_COLOR : '#7fb8ff', 64);
      g.globalAlpha = 0.35;
      g.drawImage(gl, cx - base * 0.22, y - base * 0.1, base * 0.44, base * 0.2);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 0.85;
      g.font = `700 ${Math.round(base * 0.026)}px Orbitron, sans-serif`;
      g.fillStyle = this.fever ? FEVER_COLOR : '#cfe3ff';
      g.fillText('COMBO', cx, y - base * 0.07);
      g.globalAlpha = 1;
      g.font = `900 ${Math.round(base * 0.1 * s)}px Orbitron, sans-serif`;
      if (this.fever) {
        const tw = g.measureText(String(this.combo)).width;
        const grd = g.createLinearGradient(cx - tw / 2, 0, cx + tw / 2, 0);
        const sh = (performance.now() / 900) % 1;
        grd.addColorStop(0, '#9ff3ff');
        grd.addColorStop(Math.min(0.9, 0.1 + sh * 0.8), '#ffffff');
        grd.addColorStop(1, '#ffb8ef');
        g.fillStyle = grd;
      } else g.fillStyle = '#ffffff';
      g.fillText(String(this.combo), cx, y);
      g.restore();
    }
  }

  drawOverlay(now) {
    if (!this.active && !this.finished) return;
    const g = this.g;
    const { cx, H, W } = this;
    const base = Math.min(W, H);
    // 판정 글자
    const p = this.popup;
    if (p) {
      const age = (now - p.at) / 1000;
      if (age < 0.6) {
        const s = age < 0.08 ? 1.4 - (age / 0.08) * 0.4 : 1;
        const a = age < 0.35 ? 1 : 1 - (age - 0.35) / 0.25;
        const y = H * (this.land ? 0.55 : 0.58);
        g.save();
        g.globalAlpha = a;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        const fs = Math.round(base * 0.072 * s);
        g.font = `900 italic ${fs}px Orbitron, sans-serif`;
        const label = p.kind.toUpperCase();
        const tw = g.measureText(label).width;
        let fill;
        if (p.kind === 'perfect') {
          fill = g.createLinearGradient(cx - tw / 2, 0, cx + tw / 2, 0);
          const sh = (now / 600) % 1;
          fill.addColorStop(0, '#8ff1ff');
          fill.addColorStop(Math.min(0.95, 0.2 + sh * 0.6), '#ffffff');
          fill.addColorStop(1, '#ff9fe6');
        } else fill = { great: '#7fdcff', good: '#8dffbf', miss: '#ff7290', guard: '#ffd86b' }[p.kind];
        g.lineWidth = Math.max(3, fs * 0.08);
        g.strokeStyle = 'rgba(10,6,30,0.85)';
        g.strokeText(label, cx, y);
        g.fillStyle = fill;
        g.fillText(label, cx, y);
        if (p.fs) {
          g.font = `700 ${Math.round(base * 0.024)}px Orbitron, sans-serif`;
          g.fillStyle = p.fs === 'FAST' ? '#7fb6ff' : '#ffb27f';
          g.fillText(p.fs, cx, y + fs * 0.75);
        }
        g.restore();
      }
    }
  }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r);
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r);
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}

export function restartAnim(el, cls) {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}
