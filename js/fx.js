// 반짝이 효과: 미리 그린 빛 스프라이트 + 파티클 + 별똥별
const spriteCache = new Map();

export function glowSprite(color, size = 128) {
  const key = 'g' + color + size;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = size / 2;
  const grd = g.createRadialGradient(r, r, 0, r, r, r);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.18, color);
  grd.addColorStop(0.45, hexA(color, 0.35));
  grd.addColorStop(1, hexA(color, 0));
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  spriteCache.set(key, c);
  return c;
}

export function sparkleSprite(color, size = 96) {
  const key = 's' + color + size;
  if (spriteCache.has(key)) return spriteCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = size / 2;
  g.globalCompositeOperation = 'lighter';
  const ray = (w, h) => {
    const grd = g.createLinearGradient(r - w, 0, r + w, 0);
    grd.addColorStop(0, hexA(color, 0));
    grd.addColorStop(0.5, 'rgba(255,255,255,1)');
    grd.addColorStop(1, hexA(color, 0));
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(r - w, r); g.quadraticCurveTo(r, r - h, r + w, r); g.quadraticCurveTo(r, r + h, r - w, r);
    g.fill();
  };
  ray(r, r * 0.12);
  g.translate(r, r); g.rotate(Math.PI / 2); g.translate(-r, -r);
  ray(r, r * 0.12);
  g.setTransform(1, 0, 0, 1, 0, 0);
  const grd = g.createRadialGradient(r, r, 0, r, r, r * 0.45);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.3, hexA(color, 0.8));
  grd.addColorStop(1, hexA(color, 0));
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  spriteCache.set(key, c);
  return c;
}

export function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

const STAR_COLORS = ['#ffffff', '#cfe9ff', '#ffe7c4', '#e7d4ff', '#bff6ff'];
export const GALAXY_COLORS = ['#ffe39a', '#ff9fe6', '#9ff3ff', '#ffffff', '#c7a8ff', '#ffc78a'];
const pick = (a) => a[(Math.random() * a.length) | 0];

export class FX {
  constructor() {
    this.parts = [];
    this.rings = [];
    this.meteors = [];
    this.stars = [];
    this.low = false;
    this.meteorTimer = 0;
  }

  resize(W, H) {
    this.W = W; this.H = H;
    const n = Math.round(Math.min(220, (W * H) / 7000));
    this.stars = [];
    for (let i = 0; i < n; i++) {
      this.stars.push({
        x: Math.random() * W, y: Math.random() * H,
        r: Math.random() < 0.08 ? 2.2 + Math.random() * 2 : 0.6 + Math.random() * 1.3,
        tw: Math.random() * Math.PI * 2, sp: 0.6 + Math.random() * 2.2,
        c: STAR_COLORS[(Math.random() * STAR_COLORS.length) | 0],
        z: 0.2 + Math.random() * 0.8,
      });
    }
  }

  burst(x, y, color, power = 1, scale = 1) {
    const multi = Array.isArray(color);
    const colors = multi ? color : [color];
    color = colors[0];
    const n = Math.round((this.low ? 6 : 14) * power * (multi ? 1.5 : 1));
    for (let i = 0; i < n; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5;
      const v = (180 + Math.random() * 520) * scale * (0.6 + power * 0.4);
      this.parts.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.9, life: 0, max: 0.35 + Math.random() * 0.4,
        size: (10 + Math.random() * 22) * scale, color: pick(colors), rot: Math.random() * 6, spin: (Math.random() - 0.5) * 8,
        kind: Math.random() < 0.55 ? 's' : 'g',
      });
    }
    this.rings.push({ x, y, life: 0, max: 0.38, r: 30 * scale, color, w: 6 * scale });
    if (power > 1.2) this.rings.push({ x, y, life: -0.05, max: 0.5, r: 50 * scale, color: '#ffffff', w: 3 * scale });
  }

  // 은하수 모드: 판정선에서 위로 솟구치는 별
  risingStar(x, y, scale = 1) {
    this.meteors.push({
      x: x + (Math.random() - 0.5) * 40 * scale, y, vx: (Math.random() - 0.5) * 500, vy: -(900 + Math.random() * 700),
      life: 0, max: 0.7 + Math.random() * 0.3, len: (70 + Math.random() * 90) * scale, color: pick(GALAXY_COLORS), up: true,
    });
  }

  // 하늘에서 터지는 별 불꽃
  firework(x, y, scale = 1) {
    const n = this.low ? 14 : 30;
    const c1 = pick(GALAXY_COLORS), c2 = pick(GALAXY_COLORS);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.1;
      const v = (260 + Math.random() * 120) * scale;
      this.parts.push({
        x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.8 + Math.random() * 0.5,
        size: (12 + Math.random() * 16) * scale, color: i % 2 ? c1 : c2, rot: Math.random() * 6, spin: 4, kind: 's', drag: 1.6,
      });
    }
    this.rings.push({ x, y, life: 0, max: 0.6, r: 40 * scale, color: c1, w: 4 * scale, round: true });
  }

  trail(x, y, color, scale = 1) {
    if (this.low && Math.random() < 0.6) return;
    this.parts.push({
      x: x + (Math.random() - 0.5) * 60 * scale, y, vx: (Math.random() - 0.5) * 60, vy: -200 - Math.random() * 300,
      life: 0, max: 0.4 + Math.random() * 0.3, size: (8 + Math.random() * 12) * scale, color, rot: 0, spin: 3, kind: 's',
    });
  }

  meteor(fever) {
    const W = this.W, H = this.H;
    const fromTop = Math.random() < 0.7;
    this.meteors.push({
      x: fromTop ? Math.random() * W * 1.2 : W + 40, y: fromTop ? -40 : Math.random() * H * 0.5,
      vx: -(500 + Math.random() * 700) * (fever ? 1.4 : 1), vy: (380 + Math.random() * 520) * (fever ? 1.4 : 1),
      life: 0, max: 1.6, len: 120 + Math.random() * 220,
      color: fever ? ['#ffe39a', '#ff9fe6', '#9ff3ff', '#ffffff'][(Math.random() * 4) | 0] : '#cfe9ff',
    });
  }

  // 은하수 띠를 따라 흐르는 별가루
  river(dt, fever) {
    if (!this.dust) this.dust = [];
    const W = this.W, H = this.H;
    const ang = (-24 * Math.PI) / 180;
    const ux = Math.cos(ang), uy = Math.sin(ang);
    if (fever) {
      const want = this.low ? 70 : 220;
      let n = Math.min(12, want - this.dust.length);
      while (n-- > 0) {
        const L = Math.hypot(W, H) * 0.65;
        const s = (Math.random() * 2 - 1) * L;
        const gauss = (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
        const off = gauss * H * 0.14;
        this.dust.push({
          x: W / 2 + ux * s - uy * off, y: H / 2 + uy * s + ux * off,
          v: -(40 + Math.random() * 160), life: 0, max: 1.5 + Math.random() * 2.5,
          r: Math.random() < 0.12 ? 3 + Math.random() * 3 : 0.8 + Math.random() * 1.6,
          c: ['#ffffff', '#ffe9c9', '#d9c8ff', '#bfeaff', '#ffc6ee'][(Math.random() * 5) | 0],
        });
      }
    }
    for (let i = this.dust.length - 1; i >= 0; i--) {
      const d = this.dust[i];
      d.life += dt * (fever ? 1 : 2.5);
      d.x += ux * d.v * dt; d.y += uy * d.v * dt;
      if (d.life > d.max) this.dust.splice(i, 1);
    }
  }

  // 은하수 모드: 화면 위에서 별이 쏟아짐
  starRain(dt, fever) {
    if (!this.rain) this.rain = [];
    if (fever) {
      this.rainAcc = (this.rainAcc || 0) + dt * (this.low ? 14 : 38);
      while (this.rainAcc >= 1) {
        this.rainAcc -= 1;
        const big = Math.random() < 0.18;
        this.rain.push({
          x: Math.random() * this.W, y: -30, vx: -60 - Math.random() * 80, vy: 260 + Math.random() * 420,
          size: big ? 26 + Math.random() * 22 : 9 + Math.random() * 12, color: pick(GALAXY_COLORS),
          rot: Math.random() * 6, spin: (Math.random() - 0.5) * 3, tw: Math.random() * 6,
        });
      }
    }
    for (let i = this.rain.length - 1; i >= 0; i--) {
      const r = this.rain[i];
      r.x += r.vx * dt; r.y += r.vy * dt; r.rot += r.spin * dt; r.tw += dt * 9;
      if (r.y > this.H + 40) this.rain.splice(i, 1);
    }
  }

  update(dt, fever) {
    this.river(dt, fever);
    this.starRain(dt, fever);
    for (const s of this.stars) s.tw += dt * s.sp;
    this.meteorTimer -= dt;
    if (this.meteorTimer <= 0) {
      if (fever) { this.meteor(true); this.meteorTimer = this.low ? 0.2 : 0.07 + Math.random() * 0.08; }
      else { if (Math.random() < 0.5) this.meteor(false); this.meteorTimer = 2.5 + Math.random() * 4; }
    }
    const g = 900;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life += dt;
      if (p.life >= p.max) { this.parts.splice(i, 1); continue; }
      p.vy += g * dt * 0.6;
      if (p.drag) { p.vx *= 1 - dt * p.drag; p.vy *= 1 - dt * p.drag; p.vy -= g * dt * 0.45; }
      else { p.vx *= 1 - dt * 2.5; p.vy *= 1 - dt * 1.5; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.spin * dt;
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life += dt;
      if (r.life >= r.max) this.rings.splice(i, 1);
    }
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.life += dt; m.x += m.vx * dt; m.y += m.vy * dt;
      if (m.up) m.vy *= 1 - dt * 1.2;
      if (m.life > m.max || m.y > this.H + 300 || m.x < -400) this.meteors.splice(i, 1);
    }
  }

  drawSky(g, t, fever, beatPulse) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const s of this.stars) {
      const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(s.tw));
      const r = s.r * (1 + beatPulse * 0.6 * s.z) * (fever ? 1.4 : 1);
      if (s.r > 2) {
        const sp = sparkleSprite(s.c, 64);
        const sz = r * 7;
        g.globalAlpha = a;
        g.drawImage(sp, s.x - sz / 2, s.y - sz / 2, sz, sz);
      } else {
        g.globalAlpha = a * 0.9;
        g.fillStyle = s.c;
        g.fillRect(s.x - r / 2, s.y - r / 2, r, r);
      }
    }
    if (this.dust) {
      for (const d of this.dust) {
        const k = d.life / d.max;
        const a = Math.sin(Math.PI * Math.min(1, k)) * 0.95;
        if (d.r > 2.5) {
          const sp = sparkleSprite(d.c, 64);
          const sz = d.r * 6;
          g.globalAlpha = a;
          g.drawImage(sp, d.x - sz / 2, d.y - sz / 2, sz, sz);
        } else {
          g.globalAlpha = a;
          g.fillStyle = d.c;
          g.fillRect(d.x - d.r / 2, d.y - d.r / 2, d.r, d.r);
        }
      }
    }
    if (this.rain) {
      for (const r of this.rain) {
        const sp = sparkleSprite(r.color, 64);
        const a = 0.55 + 0.45 * Math.sin(r.tw);
        const tl = r.size * 3;
        const grd = g.createLinearGradient(r.x, r.y, r.x - r.vx * 0.12, r.y - r.vy * 0.12);
        grd.addColorStop(0, hexA(r.color, 0.7 * a));
        grd.addColorStop(1, hexA(r.color, 0));
        g.globalAlpha = 1;
        g.strokeStyle = grd;
        g.lineWidth = Math.max(1.5, r.size * 0.12);
        g.beginPath(); g.moveTo(r.x, r.y); g.lineTo(r.x - r.vx * 0.12, r.y - r.vy * 0.12); g.stroke();
        g.globalAlpha = a;
        g.translate(r.x, r.y); g.rotate(r.rot);
        g.drawImage(sp, -r.size / 2, -r.size / 2, r.size, r.size);
        g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      }
    }
    for (const m of this.meteors) {
      const k = 1 - m.life / m.max;
      const sp = Math.hypot(m.vx, m.vy);
      const ux = m.vx / sp, uy = m.vy / sp;
      const tx = m.x - ux * m.len, ty = m.y - uy * m.len;
      const grd = g.createLinearGradient(m.x, m.y, tx, ty);
      grd.addColorStop(0, hexA(m.color, 0.95 * k));
      grd.addColorStop(1, hexA(m.color, 0));
      g.globalAlpha = 1;
      g.strokeStyle = grd;
      g.lineWidth = fever ? 3 : 2;
      g.beginPath(); g.moveTo(m.x, m.y); g.lineTo(tx, ty); g.stroke();
      const gl = glowSprite(m.color, 64);
      g.globalAlpha = k;
      g.drawImage(gl, m.x - 14, m.y - 14, 28, 28);
    }
    g.restore();
  }

  drawFront(g) {
    g.save();
    g.globalCompositeOperation = 'lighter';
    for (const r of this.rings) {
      if (r.life < 0) continue;
      const k = r.life / r.max;
      const rad = r.r + k * r.r * 2.6;
      g.globalAlpha = (1 - k) * 0.9;
      g.strokeStyle = r.color;
      g.lineWidth = r.w * (1 - k) + 1;
      g.beginPath();
      g.ellipse(r.x, r.y, rad, rad * (r.round ? 1 : 0.42), 0, 0, Math.PI * 2);
      g.stroke();
    }
    for (const p of this.parts) {
      const k = p.life / p.max;
      const a = 1 - k;
      const sz = p.size * (p.kind === 's' ? 1.6 - k * 0.8 : 1);
      const sp = p.kind === 's' ? sparkleSprite(p.color, 64) : glowSprite(p.color, 64);
      g.globalAlpha = a;
      if (p.kind === 's') {
        g.translate(p.x, p.y); g.rotate(p.rot);
        g.drawImage(sp, -sz / 2, -sz / 2, sz, sz);
        g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      } else {
        g.drawImage(sp, p.x - sz / 2, p.y - sz / 2, sz, sz);
      }
    }
    g.restore();
  }
}
