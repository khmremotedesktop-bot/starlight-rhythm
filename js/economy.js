// 다이아몬드 · 아이템 · 뽑기
// 모든 값은 이 기기(localStorage)에만 저장돼요.

export const ITEMS = {
  auto:    { icon: '🤖', name: '오토 플레이', desc: '한 판을 자동으로 쳐 줘요. 다이아는 절반만, 기록은 남지 않아요.', price: 15, rarity: 'epic' },
  life:    { icon: '💖', name: '생명의 별', desc: '목숨이 10개에서 15개로 늘어나요.', price: 8, rarity: 'common' },
  shield:  { icon: '🛡️', name: '별빛 방패', desc: '처음 3번 놓친 건 목숨도 콤보도 안 깎여요.', price: 8, rarity: 'common' },
  star:    { icon: '⭐', name: '스타 부스터', desc: 'STAR 게이지가 2배 빨리 차서 GALAXY TIME이 자주 와요.', price: 8, rarity: 'common' },
  card:    { icon: '🃏', name: '점수 카드', desc: '이번 판 점수가 1.5배가 돼요.', price: 10, rarity: 'rare' },
  feather: { icon: '🪶', name: '깃털 판정', desc: '판정 범위가 1.5배 넓어져요. 매우 어려움도 할 만해져요!', price: 10, rarity: 'rare' },
  dia:     { icon: '💎', name: '다이아 부스터', desc: '이번 판 플레이 보상 다이아가 3배! (10개 내고 30개 받기)', price: 10, rarity: 'rare' },
  rainbow: { icon: '🌈', name: '무지개 카드', desc: '이번 판 점수가 2배가 돼요. 뽑기에서만 나와요.', price: 0, rarity: 'legend' },
};
export const ITEM_ORDER = ['auto', 'life', 'shield', 'star', 'card', 'rainbow', 'feather', 'dia'];
export const RARITY = {
  common: { name: '일반', color: '#7fdcff' },
  rare: { name: '레어', color: '#c58bff' },
  epic: { name: '에픽', color: '#ffd86b' },
  legend: { name: '전설', color: '#ff9fe6' },
};

export const GACHA_ONE = 10;
export const GACHA_TEN = 90; // 10번 값으로 11개

const DIFF_MUL = { easy: 1, normal: 1.25, hard: 1.5, vhard: 2 };
const FIRST_CLEAR = { easy: 20, normal: 30, hard: 40, vhard: 60 };
const RANK_BONUS = { 'S+': 6, S: 5, A: 4, B: 3, C: 2, D: 1, F: 0 };
const START_GIFT = 50;
const DAILY = 10;

const KEY = 'slr.wallet';
function load() {
  try { return JSON.parse(localStorage.getItem(KEY)); } catch (e) { return null; }
}

export const wallet = Object.assign({ dia: START_GIFT, items: {}, cleared: {}, fc: {}, ap: {}, daily: '', total: 0 }, load() || {});
export function saveWallet() { localStorage.setItem(KEY, JSON.stringify(wallet)); }
saveWallet();

export function count(id) { return wallet.items[id] || 0; }
export function addItem(id, n = 1) { wallet.items[id] = count(id) + n; }
export function useItem(id) { if (count(id) > 0) { wallet.items[id]--; return true; } return false; }

export function buy(id) {
  const it = ITEMS[id];
  if (!it || !it.price || wallet.dia < it.price) return false;
  wallet.dia -= it.price;
  addItem(id);
  saveWallet();
  return true;
}

// 뽑기 확률: 일반 55% · 레어 33% · 에픽 9% · 전설 3%
const POOL = [
  ['life', 18], ['shield', 18], ['star', 19],
  ['card', 11], ['feather', 11], ['dia', 11],
  ['auto', 9],
  ['rainbow', 2], ['jackpot', 1],
];
function rollOne() {
  const total = POOL.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [id, w] of POOL) { if ((r -= w) < 0) return id; }
  return 'life';
}
export const JACKPOT = { icon: '💰', name: '다이아 대박', desc: '다이아 100개!', rarity: 'legend' };

export function gacha(n) {
  const cost = n === 1 ? GACHA_ONE : GACHA_TEN;
  if (wallet.dia < cost) return null;
  wallet.dia -= cost;
  const pulls = n === 1 ? 1 : 11;
  const got = [];
  for (let i = 0; i < pulls; i++) {
    const id = rollOne();
    if (id === 'jackpot') wallet.dia += 100; else addItem(id);
    got.push(id);
  }
  // 11연속에는 레어 이상 하나는 꼭
  if (n !== 1 && got.every((id) => ITEMS[id] && ITEMS[id].rarity === 'common')) {
    const id = ['card', 'feather', 'dia'][(Math.random() * 3) | 0];
    wallet.items[got[10]]--; addItem(id); got[10] = id;
  }
  saveWallet();
  return got;
}

// 한 판이 끝나면 받는 다이아
export function reward(r, items) {
  const key = r.song.id + '|' + r.diff + '|' + r.mode;
  const lines = [];
  const rank = r.rank;
  let play = Math.round(((r.failed ? 3 : 8) + RANK_BONUS[rank]) * DIFF_MUL[r.diff] * (r.mode === 'full' ? 1.6 : 1));
  if (items.auto) play = Math.ceil(play / 2);
  lines.push([items.auto ? '오토 플레이 보상' : '플레이 보상', play]);
  if (items.dia) { lines.push(['💎 다이아 부스터 ×3', play * 2]); }
  const today = new Date().toISOString().slice(0, 10);
  if (wallet.daily !== today) { wallet.daily = today; lines.push(['오늘의 첫 플레이', DAILY]); }
  if (!r.failed && !items.auto) {
    if (!wallet.cleared[key]) {
      wallet.cleared[key] = true;
      lines.push(['첫 클리어!', Math.round(FIRST_CLEAR[r.diff] * (r.mode === 'full' ? 1.5 : 1))]);
    }
    if (r.fullCombo && !wallet.fc[key]) { wallet.fc[key] = true; lines.push(['첫 풀콤보!', 15]); }
    if (r.allPerfect && !wallet.ap[key]) { wallet.ap[key] = true; lines.push(['첫 올퍼펙트!', 30]); }
  }
  const total = lines.reduce((s, [, n]) => s + n, 0);
  wallet.dia += total;
  wallet.total += total;
  saveWallet();
  return { lines, total };
}
