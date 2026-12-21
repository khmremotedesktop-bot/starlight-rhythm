// 화면 흐름: 타이틀 → 곡 선택 → 게임 → 결과
import { audio } from './audio.js';
import { FX } from './fx.js';
import { Game, KEYMAP, restartAnim } from './game.js';
import { ITEMS, ITEM_ORDER, RARITY, JACKPOT, GACHA_ONE, GACHA_TEN, wallet, count, useItem, buy, gacha, reward } from './economy.js';

const $ = (id) => document.getElementById(id);

const BACKGROUNDS = [
  { id: 'nebula-sea', name: '성운의 바다' },
  { id: 'blue-star', name: '푸른 별과 행성' },
  { id: 'violet-star', name: '보랏빛 별무리' },
  { id: 'golden-sun', name: '황금 태양' },
  { id: 'spiral-galaxy', name: '나선 은하' },
];
const ICONS = {
  'three-beats-for-the-reveal': '🎩',
  'the-illusionists-flourish': '🪄',
  'smoke-and-mirrors': '🪞',
  'seven-cards-down': '🃏',
  'the-final-vanishing': '✨',
};
const DIFF_KO = { easy: '쉬움', normal: '보통', hard: '어려움', vhard: '매우 어려움' };
const DIFFS = ['easy', 'normal', 'hard', 'vhard'];
const DEFAULTS = { speed: 5, offset: 0, bright: 45, hitSound: true, showKeys: true, low: false, bg: 'nebula-sea', song: 0, diff: 'normal', mode: 'short', visualLead: 30 };

const settings = Object.assign({}, DEFAULTS, safeJSON(localStorage.getItem('slr.settings')));
const qs = new URLSearchParams(location.search);
if (qs.has('auto')) settings.auto = Number(qs.get('auto')) || 1;
const best = safeJSON(localStorage.getItem('slr.best')) || {};
function saveSettings() { const { auto, ...keep } = settings; localStorage.setItem('slr.settings', JSON.stringify(keep)); }
function safeJSON(s) { try { return JSON.parse(s); } catch (e) { return null; } }

// ---------- 캔버스 ----------
const cv = $('cv');
const g = cv.getContext('2d');
const fx = new FX();
let W = 0, H = 0, dpr = 1;

const dom = {
  gauge: $('gauge'), gaugeFill: $('gaugeFill'), hudLives: $('hudLives'), hudScore: $('hudScore'), hudMul: $('hudMul'),
  hudSong: $('hudSong'), hudDiff: $('hudDiff'), prog: $('prog'), milky: $('milky'), flash: $('flash'),
  feverBanner: $('feverBanner'), countdown: $('countdown'),
};
const game = new Game({ canvas: cv, fx, dom, settings, onEnd: showResult });

function resize() {
  W = window.innerWidth; H = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, settings.low ? 1 : 1.75);
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
  fx.dpr = dpr;
  fx.low = settings.low;
  fx.resize(W, H);
  game.layout(W, H);
}
window.addEventListener('resize', resize);
resize();

// ---------- 화면 전환 ----------
let screen = 'title';
function show(name) {
  screen = name;
  for (const s of ['Title', 'Select', 'Game', 'Result']) $('scr' + s).classList.toggle('show', s.toLowerCase() === name);
  document.body.classList.toggle('in-game', name === 'game');
}

// ---------- 배경 ----------
function applyBg() {
  const b = BACKGROUNDS.find((x) => x.id === settings.bg) || BACKGROUNDS[0];
  $('bgImg').src = `assets/bg/${b.id}.jpg`;
  $('bgDim').style.opacity = String(1 - (settings.bright / 100) * 0.9);
  document.body.classList.toggle('lowfx', settings.low);
}
applyBg();

function renderBgGrid() {
  const grid = $('bgGrid');
  grid.innerHTML = '';
  for (const b of BACKGROUNDS) {
    const el = document.createElement('button');
    el.className = 'bg-item' + (b.id === settings.bg ? ' sel' : '');
    el.innerHTML = `<img src="assets/bg/${b.id}-thumb.jpg" alt=""><span>${b.name}</span>`;
    el.onclick = () => { settings.bg = b.id; saveSettings(); applyBg(); renderBgGrid(); audio.blip(990); };
    grid.appendChild(el);
  }
}

// ---------- 곡 목록 ----------
let songs = [];
const chartCache = new Map();
const preview = new Audio();
preview.preload = 'none';
let previewFade = null;

async function loadSongs() {
  const res = await fetch('assets/songs/index.json');
  songs = await res.json();
  renderSongList();
}

function rankOf(key) { const b = best[key]; return b ? b.rank : ''; }
// 기록은 숏/롱 따로 (롱은 예전 기록과 같은 이름)
function bestKey(id, diff, mode = settings.mode) { return id + '|' + diff + (mode === 'short' ? '|short' : ''); }
function lenOf(s, mode = settings.mode) { return mode === 'short' && s.shortEnd ? s.shortEnd + 3 : s.duration; }

function renderSongList() {
  const list = $('songList');
  list.innerHTML = '';
  songs.forEach((s, i) => {
    const el = document.createElement('button');
    el.className = 'song' + (i === settings.song ? ' sel' : '');
    const r = rankOf(bestKey(s.id, settings.diff));
    el.innerHTML = `<div class="ic">${ICONS[s.id] || '♪'}</div>
      <div class="tt"><div class="en">${s.title}</div><div class="ko">${s.titleKo} · ${fmtTime(lenOf(s))}</div></div>
      <div class="best">${r}</div>`;
    el.onclick = () => {
      if (settings.song === i) return startSelected();
      settings.song = i; saveSettings(); audio.blip(780); renderSongList(); renderPanel(); playPreview();
    };
    list.appendChild(el);
  });
}

function fmtTime(sec) { const t = Math.round(sec); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; }

function renderPanel() {
  const s = songs[settings.song];
  if (!s) return;
  $('spIcon').textContent = ICONS[s.id] || '♪';
  $('spTitle').textContent = s.title;
  $('spKo').textContent = s.titleKo;
  $('spMeta').textContent = `BPM ${Math.round(s.bpm)}  ·  ${fmtTime(lenOf(s))}`;
  const modes = $('modes');
  modes.innerHTML = '';
  for (const [m, label] of [['short', '숏 버전'], ['full', '롱 버전']]) {
    const el = document.createElement('button');
    el.className = 'mode' + (m === settings.mode ? ' sel' : '');
    el.innerHTML = `<b>${label}</b><small>${fmtTime(lenOf(s, m))}</small>`;
    el.onclick = () => { settings.mode = m; saveSettings(); audio.blip(m === 'short' ? 700 : 520); renderPanel(); renderSongList(); };
    modes.appendChild(el);
  }
  const diffs = $('diffs');
  diffs.innerHTML = '';
  if (!s.levels[settings.diff]) settings.diff = 'normal';
  for (const d of DIFFS) {
    if (!s.levels[d]) continue;
    const el = document.createElement('button');
    el.className = `diff ${d}` + (d === settings.diff ? ' sel' : '');
    el.innerHTML = `${DIFF_KO[d]}<b>LV.${s.levels[d]}</b>`;
    el.onclick = () => { settings.diff = d; saveSettings(); audio.blip(660 + DIFFS.indexOf(d) * 220); renderPanel(); renderSongList(); };
    diffs.appendChild(el);
  }
  const b = best[bestKey(s.id, settings.diff)];
  renderEquip();
  $('spBest').textContent = b ? `BEST  ${b.score.toLocaleString('en-US')}  ·  ${b.rank}  ·  ${b.acc.toFixed(1)}%${b.ap ? '  · ALL PERFECT' : b.fc ? '  · FULL COMBO' : ''}` : 'NO RECORD';
}

function playPreview() {
  const s = songs[settings.song];
  if (!s) return;
  clearInterval(previewFade);
  preview.src = `assets/songs/${s.id}.mp3`;
  preview.volume = 0;
  const go = () => {
    try { preview.currentTime = s.preview; } catch (e) { /* ignore */ }
    preview.play().catch(() => {});
    previewFade = setInterval(() => {
      preview.volume = Math.min(0.8, preview.volume + 0.05);
      if (preview.volume >= 0.8) clearInterval(previewFade);
    }, 60);
  };
  if (preview.readyState >= 1) go(); else preview.addEventListener('loadedmetadata', go, { once: true });
  preview.load();
}

function stopPreview() {
  clearInterval(previewFade);
  preview.pause();
}

// ---------- 게임 시작 ----------
let lastPlay = null;
async function startSelected() {
  const s = songs[settings.song];
  if (!s) return;
  // 고른 아이템을 이번 판에 사용 (하나씩 줄어요)
  const items = {};
  for (const id of equipped) if (useItem(id)) items[id] = true;
  equipped.clear();
  saveWalletAndRender();
  await startSong(s.id, settings.diff, settings.mode, items);
}

// ---------- 아이템 장착 ----------
const equipped = new Set();
function renderEquip() {
  const box = $('equip');
  box.innerHTML = '';
  const owned = ITEM_ORDER.filter((id) => count(id) > 0);
  for (const id of [...equipped]) if (!count(id)) equipped.delete(id);
  if (!owned.length) {
    box.innerHTML = '<div class="eq-empty">아이템이 없어요 · <button id="eqShop">상점에서 구하기</button></div>';
    $('eqShop').onclick = () => openShop('gacha');
    return;
  }
  const lbl = document.createElement('div');
  lbl.className = 'lbl';
  lbl.textContent = '이번 판에 쓸 아이템 고르기';
  box.appendChild(lbl);
  for (const id of owned) {
    const it = ITEMS[id];
    const el = document.createElement('button');
    el.className = 'eq' + (equipped.has(id) ? ' on' : '');
    el.title = it.desc;
    el.innerHTML = `${it.icon} ${it.name} <i>×${count(id)}</i>`;
    el.onclick = () => {
      if (equipped.has(id)) equipped.delete(id);
      else {
        equipped.add(id);
        if (id === 'card') equipped.delete('rainbow');
        if (id === 'rainbow') equipped.delete('card');
      }
      audio.blip(equipped.has(id) ? 1100 : 600);
      renderEquip();
    };
    box.appendChild(el);
  }
}

function renderWallet() {
  $('diaCount').textContent = wallet.dia.toLocaleString('en-US');
  $('shopDia').textContent = wallet.dia.toLocaleString('en-US');
}
function saveWalletAndRender() { renderWallet(); }
function bumpDia() { renderWallet(); restartAnim($('diaChip'), 'bump'); }
renderWallet();

async function startSong(id, diff, mode = 'full', items = {}) {
  stopPreview();
  audio.blip(1200, 0.12);
  $('loading').classList.add('show');
  $('loadTxt').textContent = '곡을 불러오는 중…';
  try {
    await audio.unlock();
    let chart = chartCache.get(id);
    if (!chart) {
      chart = await (await fetch(`assets/songs/${id}.json`)).json();
      chartCache.set(id, chart);
    }
    const buf = await audio.load(`assets/songs/${id}.mp3`);
    lastPlay = { id, diff, mode, items };
    $('loading').classList.remove('show');
    show('game');
    resize();
    game.start(chart, diff, buf, mode, items);
    const hi = $('hudItems');
    hi.innerHTML = Object.keys(items).filter((k) => k !== 'auto').map((k) => ITEMS[k].icon).join('') + (items.auto ? '<span class="auto">AUTO PLAY</span>' : '');
  } catch (e) {
    console.error(e);
    $('loadTxt').textContent = '불러오기에 실패했어요. 다시 시도해 주세요.';
    setTimeout(() => $('loading').classList.remove('show'), 1600);
  }
}

// ---------- 일시정지 ----------
function pauseGame() {
  if (!game.active || game.paused || game.finished) return;
  game.paused = true;
  game.releaseAll();
  audio.ctx.suspend();
  $('mPause').classList.add('show');
}

async function resumeGame() {
  $('mPause').classList.remove('show');
  for (const n of ['3', '2', '1']) {
    $('countdown').textContent = n;
    restartAnim($('countdown'), 'go');
    await wait(550);
    if (screen !== 'game') return;
  }
  audio.resetClock();
  await audio.ctx.resume();
  game.paused = false;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function quitGame() {
  $('mPause').classList.remove('show');
  game.stop();
  if (audio.ctx && audio.ctx.state !== 'running') audio.ctx.resume();
  document.body.classList.remove('failing');
  show('select');
  renderSongList(); renderPanel(); playPreview();
}

$('btnPause').onclick = pauseGame;
$('btnResume').onclick = resumeGame;
$('btnQuit').onclick = quitGame;
$('btnRestart').onclick = async () => {
  $('mPause').classList.remove('show');
  game.stop();
  await audio.ctx.resume();
  if (lastPlay) startSong(lastPlay.id, lastPlay.diff, lastPlay.mode, lastPlay.items);
};
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseGame(); });

// ---------- 결과 ----------
function rankFor(r) {
  if (r.failed) return 'F';
  const a = r.acc;
  if (a >= 98) return 'S+';
  if (a >= 95) return 'S';
  if (a >= 90) return 'A';
  if (a >= 80) return 'B';
  if (a >= 70) return 'C';
  return 'D';
}

function showResult(r) {
  const rank = rankFor(r);
  r.rank = rank;
  const items = (lastPlay && lastPlay.items) || {};
  const key = bestKey(r.song.id, r.diff, r.mode);
  const prev = best[key];
  // 오토 플레이 점수는 기록에 남기지 않아요
  const isNew = !r.failed && !items.auto && (!prev || r.score > prev.score);
  if (isNew) {
    best[key] = { score: r.score, rank, acc: r.acc, fc: r.fullCombo, ap: r.allPerfect };
    localStorage.setItem('slr.best', JSON.stringify(best));
  }
  show('result');
  const head = $('resHead');
  head.textContent = r.failed ? 'MISSION FAILED' : items.auto ? 'AUTO PLAY CLEAR' : 'STAGE CLEAR';
  head.classList.toggle('fail', r.failed);
  restartAnim(head, 'x');
  $('resRank').textContent = rank;
  restartAnim($('resRank'), 'x');
  $('resBadge').textContent = r.allPerfect ? 'ALL PERFECT' : r.fullCombo ? 'FULL COMBO' : '';
  $('resSong').textContent = `${r.song.title} · ${r.mode === 'short' ? '숏' : '롱'} · ${DIFF_KO[r.diff]} LV.${r.song.charts[r.diff].level}`;
  $('rP').textContent = r.stats.perfect;
  $('rG').textContent = r.stats.great;
  $('rD').textContent = r.stats.good;
  $('rM').textContent = r.stats.miss;
  $('rC').textContent = r.maxCombo;
  $('rA').textContent = r.acc.toFixed(1) + '%';
  $('resNew').classList.toggle('on', isNew);
  // 다이아 보상
  const rw = reward(r, items);
  const box = $('resDia');
  box.innerHTML = rw.lines.map(([t, n], i) => `<div class="ln" style="animation-delay:${0.5 + i * 0.25}s"><span>${t}</span><b>+${n} 💎</b></div>`).join('')
    + `<div class="tot" style="animation-delay:${0.6 + rw.lines.length * 0.25}s"><span>받은 다이아</span><b>+${rw.total} 💎</b></div>`;
  setTimeout(() => { audio.blip(1500, 0.2, 0.3); bumpDia(); }, (0.6 + rw.lines.length * 0.25) * 1000);
  const el = $('resScore');
  const t0 = performance.now();
  const step = () => {
    const k = Math.min(1, (performance.now() - t0) / 1200);
    el.textContent = Math.round(r.score * (1 - Math.pow(1 - k, 3))).toLocaleString('en-US');
    if (k < 1 && screen === 'result') requestAnimationFrame(step);
  };
  step();
  if (!r.failed) for (let i = 0; i < 10; i++) setTimeout(() => fx.burst(Math.random() * W, Math.random() * H * 0.7, ['#ffe39a', '#9ff3ff', '#ff9fe6'][i % 3], 1.4, 1.2), i * 140);
}
$('btnRetry').onclick = () => {
  if (!lastPlay) return;
  // 다시 하기: 같은 아이템이 남아 있으면 또 사용
  const items = {};
  for (const id of Object.keys(lastPlay.items || {})) if (useItem(id)) items[id] = true;
  renderWallet();
  startSong(lastPlay.id, lastPlay.diff, lastPlay.mode, items);
};
$('btnToSelect').onclick = () => { show('select'); renderSongList(); renderPanel(); playPreview(); };

// ---------- 타이틀 ----------
$('scrTitle').addEventListener('click', async () => {
  await audio.unlock();
  goFull();
  audio.blip(880, 0.15);
  show('select');
  await songsReady;
  renderSongList(); renderPanel(); playPreview();
});
function goFull() {
  const el = document.documentElement;
  if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
}
$('btnFull').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else goFull();
};
$('btnPlay').onclick = startSelected;

// ---------- 상점 · 뽑기 ----------
let shopTab = 'gacha';
function openShop(tab) { shopTab = tab || shopTab; renderShop(); $('mShop').classList.add('show'); }
$('btnShop').onclick = () => openShop('buy');
$('btnGacha').onclick = () => openShop('gacha');
$('diaChip').onclick = () => openShop('buy');
$('shopTabs').querySelectorAll('button').forEach((b) => (b.onclick = () => { shopTab = b.dataset.tab; audio.blip(800); renderShop(); }));

function itemCard(id, action) {
  const it = ITEMS[id];
  const rc = RARITY[it.rarity];
  return `<div class="item-card" style="--rc:${rc.color}"><div class="ic">${it.icon}</div>
    <div><div class="nm">${it.name}<small>${rc.name}</small></div><div class="ds">${it.desc}</div></div>
    <div class="act">${action}</div></div>`;
}

function renderShop() {
  renderWallet();
  $('shopTabs').querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.tab === shopTab));
  const body = $('shopBody');
  if (shopTab === 'gacha') {
    body.innerHTML = `<div class="gacha-box">
      <div class="gacha-art">🌠</div>
      <div>별빛 상자를 열면 아이템이 랜덤으로 나와요!</div>
      <div class="gacha-btns-row">
        <button class="gbtn" id="g1" ${wallet.dia < GACHA_ONE ? 'disabled' : ''}>1번 뽑기<small>💎 ${GACHA_ONE}</small></button>
        <button class="gbtn ten" id="g10" ${wallet.dia < GACHA_TEN ? 'disabled' : ''}>11번 뽑기 (1번 덤!)<small>💎 ${GACHA_TEN} · 레어 이상 1개 보장</small></button>
      </div>
      <div class="gacha-rates">일반 55% (생명의 별 · 별빛 방패 · 스타 부스터) · 레어 33% (점수 카드 · 깃털 판정 · 다이아 부스터)<br>
      에픽 9% (오토 플레이) · 전설 3% (무지개 카드 · 다이아 대박 100개)</div></div>`;
    $('g1').onclick = () => doGacha(1);
    $('g10').onclick = () => doGacha(10);
  } else if (shopTab === 'buy') {
    body.innerHTML = '<div class="item-grid">' + ITEM_ORDER.filter((id) => ITEMS[id].price).map((id) =>
      itemCard(id, `<button class="buy" data-buy="${id}" ${wallet.dia < ITEMS[id].price ? 'disabled' : ''}>💎 ${ITEMS[id].price}</button><div class="own">가진 개수 ${count(id)}</div>`)).join('') + '</div>';
    body.querySelectorAll('[data-buy]').forEach((b) => (b.onclick = () => {
      if (buy(b.dataset.buy)) { audio.blip(1300, 0.12); bumpDia(); renderShop(); renderEquip(); }
    }));
  } else {
    const owned = ITEM_ORDER.filter((id) => count(id) > 0);
    body.innerHTML = owned.length
      ? '<div class="item-grid">' + owned.map((id) => itemCard(id, `<div class="cnt">×${count(id)}</div>`)).join('') + '</div>'
        + '<p class="gacha-rates" style="text-align:center;margin-top:2vh">곡 선택 화면의 START 위에서 이번 판에 쓸 아이템을 골라요.</p>'
      : '<p style="text-align:center;opacity:.75;margin-top:8vh">아직 아이템이 없어요. 뽑기나 아이템 사기에서 구해 보세요!</p>';
  }
}

let lastGacha = 1;
async function doGacha(n) {
  const got = gacha(n);
  if (!got) return;
  lastGacha = n;
  renderWallet();
  const m = $('mGacha'), orb = $('gachaOrb'), cards = $('gachaCards'), btns = $('gachaBtns');
  cards.innerHTML = ''; btns.classList.remove('show');
  m.classList.add('show');
  restartAnim(orb, 'go');
  audio.swoosh();
  await wait(1050);
  orb.classList.remove('go');
  got.forEach((id, i) => {
    const it = id === 'jackpot' ? JACKPOT : ITEMS[id];
    const el = document.createElement('div');
    el.className = 'gcard' + (it.rarity === 'legend' ? ' legend' : '');
    el.style.setProperty('--rc', RARITY[it.rarity].color);
    el.style.animationDelay = i * 0.12 + 's';
    el.innerHTML = `<div class="ic">${it.icon}</div><div class="nm">${it.name}</div><div class="rr">${RARITY[it.rarity].name}</div>`;
    cards.appendChild(el);
    setTimeout(() => audio.blip(it.rarity === 'legend' ? 1800 : it.rarity === 'epic' ? 1500 : 1000, 0.1, 0.2), i * 120);
  });
  setTimeout(() => { btns.classList.add('show'); $('gachaAgain').disabled = wallet.dia < (lastGacha === 1 ? GACHA_ONE : GACHA_TEN); }, got.length * 120 + 400);
}
$('gachaOk').onclick = () => { $('mGacha').classList.remove('show'); bumpDia(); renderShop(); renderEquip(); };
$('gachaAgain').onclick = () => doGacha(lastGacha);

// ---------- 모달 ----------
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => b.closest('.modal').classList.remove('show')));
$('btnBg').onclick = () => { renderBgGrid(); $('mBg').classList.add('show'); };
$('btnSettings').onclick = () => { syncSettingsUI(); $('mSet').classList.add('show'); };

function syncSettingsUI() {
  $('sSpeed').value = settings.speed; $('vSpeed').textContent = Number(settings.speed).toFixed(1);
  $('sOffset').value = settings.offset; $('vOffset').textContent = (settings.offset > 0 ? '+' : '') + settings.offset + 'ms';
  $('sVis').value = settings.visualLead; $('vVis').textContent = (settings.visualLead > 0 ? '+' : '') + settings.visualLead + 'ms';
  $('sDim').value = settings.bright; $('vDim').textContent = settings.bright + '%';
  $('cHit').checked = settings.hitSound; $('cKeys').checked = settings.showKeys; $('cLow').checked = settings.low;
}
$('sSpeed').oninput = (e) => { settings.speed = Number(e.target.value); saveSettings(); syncSettingsUI(); };
$('sOffset').oninput = (e) => { settings.offset = Number(e.target.value); saveSettings(); syncSettingsUI(); };
$('sVis').oninput = (e) => { settings.visualLead = Number(e.target.value); saveSettings(); syncSettingsUI(); };
$('sDim').oninput = (e) => { settings.bright = Number(e.target.value); saveSettings(); syncSettingsUI(); applyBg(); };
$('cHit').onchange = (e) => { settings.hitSound = e.target.checked; saveSettings(); };
$('cKeys').onchange = (e) => { settings.showKeys = e.target.checked; saveSettings(); };
$('cLow').onchange = (e) => { settings.low = e.target.checked; saveSettings(); applyBg(); resize(); };

// ---------- 싱크 맞추기 ----------
const calib = { on: false, clicks: [], next: 0, lags: [], period: 0.5 };
$('btnCalib').onclick = async () => {
  await audio.unlock();
  stopPreview();
  calib.on = true; calib.clicks = []; calib.lags = [];
  calib.next = audio.ctx.currentTime + 0.6;
  audio.resetClock();
  $('calibCount').textContent = '0';
  $('calibRes').innerHTML = '&nbsp;';
  $('mCalib').classList.add('show');
};
function calibTick() {
  if (!calib.on) return;
  while (calib.next < audio.ctx.currentTime + 0.3) {
    audio.click(calib.next, calib.clicks.length % 4 === 0);
    calib.clicks.push(calib.next);
    calib.next += calib.period;
  }
  const heard = audio.heardAt(performance.now());
  const near = calib.clicks.some((c) => heard >= c && heard - c < 0.08);
  $('calibPad').classList.toggle('beat', near);
}
$('calibPad').addEventListener('pointerdown', (e) => {
  if (!calib.on) return;
  const heard = audio.heardAt(e.timeStamp || performance.now());
  let bestD = 9;
  for (const c of calib.clicks) { const d = heard - c; if (Math.abs(d) < Math.abs(bestD)) bestD = d; }
  if (Math.abs(bestD) < calib.period / 2) calib.lags.push(bestD);
  const n = calib.lags.length;
  $('calibCount').textContent = String(n);
  if (n >= 4) {
    const use = calib.lags.slice(2).sort((a, b) => a - b);
    const med = use[Math.floor(use.length / 2)];
    calib.result = Math.round((med * 1000) / 5) * 5;
    $('calibRes').textContent = `측정값: ${calib.result > 0 ? '+' : ''}${calib.result}ms` + (n < 8 ? ' (조금 더 두드려 주세요)' : '');
  }
});
function endCalib() { calib.on = false; $('mCalib').classList.remove('show'); }
$('calibCancel').onclick = endCalib;
$('calibOk').onclick = () => {
  if (calib.lags.length >= 6 && calib.result !== undefined) {
    settings.offset = Math.max(-250, Math.min(250, calib.result));
    saveSettings(); syncSettingsUI();
  }
  endCalib();
};

// ---------- 입력 ----------
function isUI(target) { return target.closest && target.closest('button, .modal.show, input, label'); }
window.addEventListener('pointerdown', (e) => {
  if (screen !== 'game' || !game.active || isUI(e.target) || game.autoItem) return;
  e.preventDefault();
  const lane = game.laneFromX(e.clientX);
  game.pointerLane.set(e.pointerId, lane);
  game.press(lane, e.timeStamp || performance.now());
}, { passive: false });
const up = (e) => {
  if (!game.pointerLane.has(e.pointerId)) return;
  const lane = game.pointerLane.get(e.pointerId);
  game.pointerLane.delete(e.pointerId);
  game.release(lane, e.timeStamp || performance.now());
};
window.addEventListener('pointerup', up);
window.addEventListener('pointercancel', up);
window.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('keydown', (e) => {
  if (screen === 'game') {
    if (e.code === 'Escape') { if (game.paused) resumeGame(); else pauseGame(); return; }
    const lane = KEYMAP[e.code];
    if (lane !== undefined && !e.repeat && !game.autoItem) { e.preventDefault(); game.press(lane, e.timeStamp || performance.now()); }
  } else if (screen === 'select') {
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') {
      settings.song = (settings.song + (e.code === 'ArrowDown' ? 1 : songs.length - 1)) % songs.length;
      saveSettings(); renderSongList(); renderPanel(); playPreview();
    } else if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      settings.diff = DIFFS[(DIFFS.indexOf(settings.diff) + (e.code === 'ArrowRight' ? 1 : 3)) % 4];
      saveSettings(); renderSongList(); renderPanel();
    } else if (e.code === 'Enter') startSelected();
  } else if (screen === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
    $('scrTitle').click();
  } else if (screen === 'result' && e.code === 'Enter') {
    $('btnToSelect').click();
  }
});
window.addEventListener('keyup', (e) => {
  if (screen !== 'game' || game.autoItem) return;
  const lane = KEYMAP[e.code];
  if (lane !== undefined) game.release(lane, e.timeStamp || performance.now());
});

// ---------- 매 프레임 ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (screen === 'game') game.update(now, dt);
  const pulse = screen === 'game' ? game.beatPulse() : 0;
  $('bg').style.transform = `scale(${1 + pulse * 0.012})`;
  fx.update(dt, screen === 'game' && game.fever);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  fx.drawSky(g, now / 1000, screen === 'game' && game.fever, pulse);
  if (screen === 'game') game.draw(now);
  fx.drawFront(g);
  if (screen === 'game') game.draw && game.drawOverlay(now);
  calibTick();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

const songsReady = loadSongs().catch((e) => console.error(e));
