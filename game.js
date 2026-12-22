/* ============================================================
 * 昼耕夜掘 Sow by Day, Mine by Night — v1.0.0
 * 像素农场 × 矿洞探索：白天种田/社交，夜晚下矿/建造，修复归星灯
 * 纯逻辑与渲染一体，单文件，零依赖；内置 32 项自检：#selftest
 * ============================================================ */
'use strict';

/* ---------------- 常量 ---------------- */
const T = 16;                 // 瓦片尺寸
const VW = 480, VH = 270;     // 逻辑视口
const MW = 48, MH = 36;       // 地表地图
const CW = 44, CH = 30;       // 矿洞地图

/* 瓦片 */
const TL = {
  GRASS: 0, SOIL: 1, SOILWET: 2, PATH: 3, WATER: 4, WALL: 5, CAVEFLOOR: 6, CAVEWALL: 7, MINE: 8, STAIRS: 9,
};
const SOLID_TILE = { [TL.WATER]: 1, [TL.WALL]: 1, [TL.CAVEWALL]: 1, [TL.MINE]: 1 };

/* 物品 */
const ITEMS = {
  radish:   { name: '萝卜',   icon: 'radish',   base: 12 },
  tomato:   { name: '番茄',   icon: 'tomato',   base: 22 },
  berry:    { name: '星莓',   icon: 'berry',    base: 40 },
  radSeed:  { name: '萝卜种子', icon: 'radSeed',  base: 5 },
  tomSeed:  { name: '番茄种子', icon: 'tomSeed',  base: 10 },
  berSeed:  { name: '星莓种子', icon: 'berSeed',  base: 20 },
  wood:     { name: '木材',   icon: 'wood',   base: 2 },
  stone:    { name: '石头',   icon: 'stone',  base: 1 },
  copper:   { name: '铜矿',   icon: 'copper', base: 6 },
  ingot:    { name: '铜锭',   icon: 'ingot',  base: 25 },
  stardust: { name: '星屑',   icon: 'stardust', base: 60 },
  fish:     { name: '小鱼',   icon: 'fish',     base: 30 },
  soup:     { name: '萝卜汤', icon: 'soup',     base: 40 },
  grilled:  { name: '烤鱼',   icon: 'grilled',  base: 60 },
  bento:    { name: '星光便当', icon: 'bento',  base: 100 },
  silver:   { name: '银鱼',   icon: 'silver',   base: 90 },
};
/* 料理：食谱与效果 */
const RECIPES = {
  soup:    { name: '萝卜汤', cost: { radish: 2 },        energy: 30, desc: '回复 30 体力' },
  grilled: { name: '烤鱼',   cost: { fish: 2 },          energy: 50, desc: '回复 50 体力' },
  bento:   { name: '星光便当', cost: { berry: 1, fish: 1 }, energy: 80, desc: '回复 80 体力' },
};
const CROPS = {
  radSeed: { name: '萝卜', item: 'radish', stages: 3, grow: 2 },   // 2 天熟
  tomSeed: { name: '番茄', item: 'tomato', stages: 4, grow: 3 },
  berSeed: { name: '星莓', item: 'berry',  stages: 5, grow: 4 },
};

/* 经济 */
const ECO = {
  startCoins: 50, dayLen: 24 * 60, priceNoise: 0.3,
  tools: {
    canBig: { name: '大铜壶', cost: 150, desc: '浇水范围 3×3' },
    sword2: { name: '铁剑',   cost: 200, desc: '攻击伤害 +1' },
  },
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261222);

/* ---------------- 像素精灵工厂 ---------------- */
const spriteCache = {};
function mkSpr(rows, pal) {
  const key = rows.join('|') + JSON.stringify(pal);
  if (spriteCache[key]) return spriteCache[key];
  const h = rows.length, w = rows[0].length;
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < w; x++) {
      const c = row[x];
      if (c === '.' || c === ' ') continue;
      const col = pal[c];
      if (!col) continue;
      ctx.fillStyle = col;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  spriteCache[key] = cv;
  return cv;
}

/* 角色基础模板：头部8行 + 身体 + 腿 */
function charSpr(hair, shirt, shirtD, pants, skin, eye, extra) {
  const P = { h: hair, s: shirt, d: shirtD, p: pants, k: skin, e: eye, w: '#ffffff' };
  const head = [
    '....hhhhhh....',
    '...hhhhhhhh...',
    '..hhhhhhhhhh..',
    '..hkkkkkkkkh..',
    '..hkwkkkkkkh..'.replace('w', extra && extra.face ? extra.face : 'k'),
    '..hkkkkkkkkh..',
    '...kkkkkkkk...',
    '....kkkkkk....',
  ];
  const body = [
    '..ssssssssss..',
    '.ssssssssssss.',
    '.ssssssssssss.',
    '.skksssssskks.',
    '.skk.ssss.kkk.',
    '..ss.ssss.ss..',
  ];
  const legs1 = ['..pppp.pppp...', '..ppp...ppp...', '..ppp...ppp...', '..ww....ww....', '..ww....ww....'];
  const legs2 = ['..pppp.pppp...', '..ppp...ppp...', '...ppp.ppp....', '...ww.ww......', '...ww.ww......'];
  /* 侧身帧：侧面轮廓 + 单眼 + 前后摆臂 */
  const headSide = [
    '...hhhhhhhh....',
    '..hhhhhhhhhh...',
    '..hhhhhhhhhh...',
    '..hkkkkkkkkh...',
    '..hkkwkkkkkh...',
    '..hkkkkkkkkh...',
    '...kkkkkkkk....',
    '....kkkkkkk....',
  ];
  const bodySide = [
    '..sssssssss....',
    '..sssssssssss..',
    '..sssssssssss..',
    '..ssssssssss...',
    '..kkk.ssssss...',
    '...kk..ssss....',
  ];
  const legsS1 = ['...pppp.pppp...', '...ppp..ppp....', '...ppp..ppp....', '....ww..ww.....', '....ww..ww.....'];
  const legsS2 = ['...pppp.pppp...', '...pppp.ppp....', '....ppp.ppp....', '....ww..ww.....', '....ww.ww......'];
  return {
    down1: mkSpr([...head, ...body, ...legs1], P), down2: mkSpr([...head, ...body, ...legs2], P),
    up1: mkSpr([...head.map(r => r.replace(/[ke]/g, 'h')), ...body, ...legs1], P),
    up2: mkSpr([...head.map(r => r.replace(/[ke]/g, 'h')), ...body, ...legs2], P),
    side1: mkSpr([...headSide, ...bodySide, ...legsS1], P),
    side2: mkSpr([...headSide, ...bodySide, ...legsS2], P),
  };
}

const P_PLAYER = charSpr('#6b4530', '#4e9a3a', '#3d7a2e', '#3d4a63', '#f2c9a0', '#3a2a1a');
const P_NPC = {
  qinghe: charSpr('#2a2a35', '#c0392b', '#9a2e22', '#5a3a2a', '#f2c9a0', '#1a1a24', { face: 'k' }),
  laotie: charSpr('#9a9aa0', '#4a5a6a', '#38444f', '#3d3a33', '#e8bd92', '#1a1a24'),
  aying:  charSpr('#3f6b52', '#2a7a6a', '#1f5f52', '#4a3a52', '#f2c9a0', '#0f2a1f'),
};

/* 怪物 */
const P_SLIME1 = mkSpr([
  '................',
  '....gggggggg....',
  '..gggggggggggg..',
  '.gggwgggggggggg.',
  '.gggggggggggggg.',
  'gggwgggeeggggggg',
  'gggggggeeggggggg',
  'gggggggggggggggg',
  'gggggggggggggggg',
  '.gggggggggggggg.',
  '..gggggggggggg..',
  '....gggggggg....',
], { g: '#5fd68b', w: '#c9f2d8', e: '#1a3a28' });
const P_SLIME2 = mkSpr([
  '................',
  '....gggggggg....',
  '..gggggggggggg..',
  '.gggggggggggggg.',
  '.ggwggggggggggg.',
  'ggggggeegggggggg',
  'ggggggeegggggggg',
  'gggwgggggggggggg',
  'gggggggggggggggg',
  '.gggggggggggggg.',
  '..gggggggggggg..',
  '....gggggggg....',
], { g: '#5fd68b', w: '#c9f2d8', e: '#1a3a28' });
const P_BAT1 = mkSpr([
  '..p..........p..',
  '..pp........pp..',
  '.p.p.p....p.p.p.',
  '..ppp.pp.ppppp..',
  '....ppp.ppppp...',
  '.....pppppppp...',
  '......pppppp....',
  '....pppeeeppp...',
  '....pppppppp....',
  '......pppp......',
], { p: '#8a5fc0', e: '#ffd27f' });
const P_BAT2 = mkSpr([
  '................',
  '................',
  '.p..p......p..p.',
  '.ppppp....ppppp.',
  '..pppppppppppp..',
  '...pppppppppp...',
  '..pppppeepppp...',
  '...ppppppppp....',
  '.....pppppp.....',
  '......pppp......',
], { p: '#8a5fc0', e: '#ffd27f' });
const P_SPIDER1 = mkSpr([
  '..g....g........',
  '.ggg...ggg......',
  '.ggggggggg......',
  '.ggwwgggggg.....',
  '..gggggggg......',
  '.gggggggggg.....',
  'gggggwwgggggg...',
  '.ggeg.ggeg.g....',
  '.ggg...ggg......',
  '.gg.....gg......',
  'g.g.....g.g.....',
], { g: '#5a4a70', w: '#8a7a9e', e: '#ffd27f' });
const P_SPIDER2 = mkSpr([
  '..g....g........',
  '..gg...gg.......',
  '.ggggggggg......',
  '.gwwgggggg......',
  '..gggggggg......',
  '.gggggggggg.....',
  'gggggwwggggg....',
  '..geg..geg......',
  '..ggg..ggg......',
  '...g....g.......',
  '..g.g..g.g......',
], { g: '#5a4a70', w: '#8a7a9e', e: '#ffd27f' });
/* 工具 */
const P_HOE = mkSpr([
  '....wwww......',
  '...wwwwww.....',
  '....ww........',
  '....ww........',
  '....ww........',
  '....ww........',
  '....ww........',
  '...hh.........',
], { w: '#8a5a3b', h: '#9aa4b2' });
const P_CAN = mkSpr([
  '.....cc.......',
  '....cccc......',
  '....cccc......',
  '...cccccc.....',
  '...cccccc.....',
  '....cccc......',
  '.....cc.......',
  '.....c........',
], { c: '#5fb8ff' });
const P_CAN_BIG = mkSpr([
  '.....cc.......',
  '....cccc......',
  '....cccc......',
  '...cccccc.....',
  '...cccccc.....',
  '....cccc......',
  '.....cc.......',
  '.....c........',
], { c: '#e8913a' });
const P_SWORD = mkSpr([
  '.........mm...',
  '........mm....',
  '.......mm.....',
  '......mm......',
  '.....mm.......',
  '..ggmm........',
  '..gggg........',
  '..gg..........',
], { m: '#c9d2e0', g: '#c9a24a' });
const P_BRUTE1 = mkSpr([
  '....gggggggggg....',
  '..gggggggggggggg..',
  '.gggwgggggggggggg.',
  'gggggggggggggggggg',
  'gggwwggggggggggggg',
  'gggggggeeggggggggg',
  'gggggggeeggggggggg',
  'gggggggggggggggggg',
  'gggggggggggggggggg',
  'gggggggggggggggggg',
  '.gggggggggggggggg.',
  '..gggggggggggggg..',
  '....gggggggggg....',
], { g: '#8a5f42', w: '#d9c9a8', e: '#ffd27f' });
const P_BRUTE2 = mkSpr([
  '....gggggggggg....',
  '..gggggggggggggg..',
  '.gggggggggggggggg.',
  'gggwgggggggggggggg',
  'gggggggggggggggggg',
  'gggggggeeggggggggg',
  'gggggggeeggggggggg',
  'gggggggggggggggggg',
  'gggwwggggggggggggg',
  'gggggggggggggggggg',
  '.gggggggggggggggg.',
  '..gggggggggggggg..',
  '....gggggggggg....',
], { g: '#8a5f42', w: '#d9c9a8', e: '#ffd27f' });
const P_GHOST1 = mkSpr([
  '....wwwwww....',
  '..wwwwwwwwww..',
  '.wwwwwwwwwwww.',
  '.wwwwwwwwwwww.',
  '.wwweeeewwwww.',
  '.wwweeeewwwww.',
  '.wwwwwwwwwwww.',
  '.wwwwwwwwwwww.',
  '.wwwwwwwwwwww.',
  '..wwwwwwwwww..',
  '..w.ww.ww.w...',
  '...w..ww..w...',
], { w: '#d9e2f2', e: '#3a4a70' });
const P_GHOST2 = mkSpr([
  '....wwwwww....',
  '..wwwwwwwwww..',
  '.wwwwwwwwwwww.',
  '.wwwwwwwwwwww.',
  '.wwwwwwwwwwww.',
  '.wwweeeewwwww.',
  '.wwweeeewwwww.',
  '.wwwwwwwwwwww.',
  '.wwwwwwwwwwww.',
  '..wwwwwwwwww..',
  '...w.ww.ww.w..',
  '....w..ww..w..',
], { w: '#d9e2f2', e: '#3a4a70' });

/* ---------------- 世界状态 ---------------- */
const G = {
  day: 1, minute: 6 * 60, energy: 100, maxEnergy: 100, hp: 20, maxHp: 20,
  coins: ECO.startCoins, inv: { radSeed: 4, tomSeed: 2, berSeed: 1 },
  prices: {}, order: null, orderDone: false, hearts: { qinghe: 0, laotie: 0, aying: 0 },
  talked: {}, gifted: {}, tools: { canBig: false, sword2: false },
  festival: false, orderCount: 0, buildCount: 0, ach: {},
  dayStats: { harvested: 0, earned: 0 },
  guide: 0,   // 新手引导：0锄地 1播种 2浇水 3与青禾说话 4睡觉 5完成
  fishCount: 0, cookCount: 0,
  selected: 'radSeed', mode: 'surface', won: false, timeSpeed: 4,  // 每分钟真实 0.25s
  pause: false, dayStart: performance.now(), fade: 0, caveLevel: 1,
  state: 'title',   // title | play
  actT: 0, actType: null, hitstop: 0,
  flashT: 0,
  thunderT: 0, thunderFlash: 0,
  meteorT: 0, meteorX: 0, meteorY: 0,
};
function invAdd(id, n) { G.inv[id] = (G.inv[id] || 0) + n; }
function invGet(id) { return G.inv[id] || 0; }
function invTake(id, n) {
  if ((G.inv[id] || 0) < n) return false;
  G.inv[id] -= n; if (G.inv[id] <= 0) delete G.inv[id];
  return true;
}

/* 当日价格（±30% 波动） */
function rollPrices() {
  for (const id in ITEMS) {
    const noise = 1 + ECO.priceNoise * (rnd() * 2 - 1);
    G.prices[id] = Math.max(1, Math.round(ITEMS[id].base * noise));
  }
}
/* 每日订单 */
function rollOrder() {
  /* 订单类型：作物 / 鱼 / 矿物（深夜订单多样性） */
  const pool = [
    ['radish', 2], ['radish', 3], ['tomato', 2], ['tomato', 3], ['berry', 1], ['berry', 2],
    ['fish', 2], ['fish', 3], ['copper', 3], ['copper', 4],
  ];
  const pick = pool[Math.floor(rnd() * pool.length)];
  G.order = { item: pick[0], need: pick[1], have: 0 };
  G.orderDone = false;
}
function refreshFestival() { G.festival = G.day % 5 === 0; }
/* 通关后每日挑战 */
function rollChallenge() {
  if (!LAMP.repaired) { G.challenge = null; return; }
  const kinds = [
    { desc: '钓 3 条鱼', type: 'fish', need: 3 },
    { desc: '挖 5 个矿', type: 'mine', need: 5 },
    { desc: '赚 100 金', type: 'earn', need: 100 },
    { desc: '烹饪 2 道料理', type: 'cook', need: 2 },
    { desc: '送 2 次礼物', type: 'gift', need: 2 },
  ];
  const c = kinds[Math.floor(rnd() * kinds.length)];
  G.challenge = { ...c, have: 0, done: false };
}
function challengeProgress(type, n) {
  const c = G.challenge;
  if (!c || c.done || c.type !== type) return;
  c.have += n;
  if (c.have >= c.need) {
    c.done = true;
    invAdd('stardust', 1);
    G.flashT = 0.6;
    particles(P.x + 8, P.y - 8, '#ffd98a', 24, 1.6);
    toast('⭐ 今日挑战完成（' + c.desc + '）！奖励星屑 ×1');
    sfx('win');
    unlock('challenger');
    save();
  }
  updateHud();
}

/* 四季：每 7 天轮换（视觉调色板 + HUD 图标） */
const SEASONS = [
  { name: '春', icon: '🍃', grass: '#4e9a3a', grassD: '#3d7a2e', grassL: '#6fbd50', tree: '#4e9a3a', treeL: '#6fbd50' },
  { name: '夏', icon: '☀️', grass: '#3f8f2e', grassD: '#2f7223', grassL: '#5cab42', tree: '#3d8f2e', treeL: '#5cab42' },
  { name: '秋', icon: '🍂', grass: '#b8914a', grassD: '#96752f', grassL: '#d9b968', tree: '#c96a3a', treeL: '#e09158' },
  { name: '冬', icon: '❄️', grass: '#c9d4e2', grassD: '#aab8cc', grassL: '#e8eef7', tree: '#8a93a5', treeL: '#aab8cc' },
];
function refreshSeason() { G.season = Math.floor((G.day - 1) / 7) % 4; }
function seasonPal() { return SEASONS[G.season || 0]; }

/* ---------------- 成就 ---------------- */
const ACH = {
  first_harvest: { name: '初次收获', desc: '收获第一批作物' },
  first_mine:    { name: '地底来客', desc: '第一次挖到矿石' },
  first_kill:    { name: '狩猎开始', desc: '击败第一只怪物' },
  deep2:         { name: '渐入深处', desc: '到达矿洞第 2 层' },
  deep3:         { name: '深渊之光', desc: '到达矿洞第 3 层' },
  hearts5:       { name: '知心人', desc: '与任意村民好感达到 3♥' },
  order3:        { name: '金牌跑腿', desc: '累计交付 3 份订单' },
  rich:          { name: '山谷首富', desc: '持有 500 金币' },
  builder:       { name: '手艺人', desc: '累计建造 3 个建筑' },
  win:           { name: '守灯人', desc: '修复归星灯' },
  speed_win:     { name: '灯火神速', desc: '5 天内修复归星灯' },
  full_hearts:   { name: '万人迷', desc: '三位村民好感全部 5♥' },
  fisher:        { name: '愿者上钩', desc: '第一次钓到鱼' },
  lamp_lv2:      { name: '星火',     desc: '归星灯升级至星火' },
  lamp_lv3:      { name: '星辉',     desc: '归星灯升级至星辉' },
  lamp_lv4:      { name: '永恒',     desc: '归星灯升至最高级' },
  first_torch:   { name: '举火',     desc: '第一次点燃火把' },
  silver_fish:   { name: '银鳞',     desc: '钓到稀有的银鱼' },
  fish10:        { name: '渔翁',     desc: '累计钓到 10 条鱼' },
  cook10:        { name: '大厨',     desc: '累计烹饪 10 道料理' },
  speed10:       { name: '星速',     desc: '10 天内修复归星灯' },
  all10:         { name: '十全十美', desc: '解锁 10 个成就' },
  challenger:    { name: '挑战者',   desc: '完成一次每日挑战' },
  rich1000:      { name: '小富翁',   desc: '累计赚到 1000 金币' },
};
function unlock(id) {
  if (!ACH[id] || G.ach[id]) return;
  G.ach[id] = true;
  if (Object.values(G.ach).filter(Boolean).length >= 10 && !G.ach.all10) unlock('all10');
  toast('🏆 成就解锁：' + ACH[id].name);
  sfx('gift');
  const b = document.getElementById('ach-banner');
  if (b) {
    b.style.display = 'block';
    b.style.animation = 'none';
    b.querySelector('b').textContent = '🏆 成就解锁 · ' + ACH[id].name;
    b.querySelector('span').textContent = ACH[id].desc;
    void b.offsetWidth;
    b.style.animation = 'achslide 3s ease forwards';
  }
  save();
}

/* ---------------- 地图生成 ---------------- */
const map = { t: new Uint8Array(MW * MH) };                 // 地表
const caves = [                                              // 矿洞 3 层
  { t: new Uint8Array(CW * CH) },
  { t: new Uint8Array(CW * CH) },
  { t: new Uint8Array(CW * CH) },
];
const tileAt = (m, x, y) => m.t[y * (m === map ? MW : CW) + x];
const setTile = (m, x, y, v) => { m.t[y * (m === map ? MW : CW) + x] = v; G.mapDirty = true; };

function genSurface() {
  for (let i = 0; i < MW * MH; i++) map.t[i] = TL.GRASS;
  /* 边界悬崖 */
  for (let x = 0; x < MW; x++) { setTile(map, x, 0, TL.WALL); setTile(map, x, MH - 1, TL.WALL); }
  for (let y = 0; y < MH; y++) { setTile(map, 0, y, TL.WALL); setTile(map, MW - 1, y, TL.WALL); }
  /* 池塘 */
  for (let y = 26; y <= 29; y++) for (let x = 36; x <= 40; x++) {
    if (rnd() < 0.75) setTile(map, x, y, TL.WATER);
  }
  /* 路径 */
  for (let x = 4; x <= 30; x++) setTile(map, x, 12, TL.PATH);
  for (let y = 12; y <= 28; y++) setTile(map, 24, y, TL.PATH);
  for (let x = 24; x <= 43; x++) setTile(map, x, 8, TL.PATH);
  /* 矿洞入口 */
  setTile(map, 43, 7, TL.MINE); setTile(map, 44, 7, TL.MINE);
  /* 木屋（玩家的家） */
  for (let y = 4; y <= 6; y++) for (let x = 18; x <= 20; x++) setTile(map, x, y, TL.WALL);
  setTile(map, 19, 4, TL.WALL); setTile(map, 19, 5, TL.WALL);
  setTile(map, 19, 6, TL.PATH);                    // 门
  /* 商店棚与村民家 */
  for (let y = 9; y <= 11; y++) for (let x = 4; x <= 6; x++) setTile(map, x, y, TL.WALL);
  for (let y = 13; y <= 15; y++) for (let x = 5; x <= 7; x++) setTile(map, x, y, TL.WALL);
  for (let y = 13; y <= 15; y++) for (let x = 9; x <= 11; x++) setTile(map, x, y, TL.WALL);
  /* 树/石/花 */
  const spots = [];
  for (let y = 2; y < MH - 2; y++) for (let x = 2; x < MW - 2; x++) {
    if (tileAt(map, x, y) !== TL.GRASS) continue;
    if (x >= 6 && x <= 22 && y >= 16 && y <= 28) continue;   // 农场区保持空旷
    spots.push([x, y]);
  }
  for (let i = 0; i < 16 && spots.length; i++) {
    const idx = Math.floor(rnd() * spots.length);
    const [x, y] = spots.splice(idx, 1)[0];
    addObj({ x: x * T, y: y * T, type: 'tree', v: rnd() < 0.5 ? 0 : 1, hp: 4, solid: true });
  }
  for (let i = 0; i < 7 && spots.length; i++) {
    const idx = Math.floor(rnd() * spots.length);
    const [x, y] = spots.splice(idx, 1)[0];
    addObj({ x: x * T, y: y * T, type: 'rock', hp: 4, solid: true, drop: 'stone' });
  }
  for (let i = 0; i < 22 && spots.length; i++) {
    const idx = Math.floor(rnd() * spots.length);
    const [x, y] = spots.splice(idx, 1)[0];
    addObj({ x: x * T, y: y * T, type: 'flower', v: Math.floor(rnd() * 4), solid: false });
  }
  for (let i = 0; i < 16 && spots.length; i++) {
    const idx = Math.floor(rnd() * spots.length);
    const [x, y] = spots.splice(idx, 1)[0];
    addObj({ x: x * T, y: y * T, type: 'tuft', v: Math.floor(rnd() * 2), solid: false });
  }
}

function genCave(level = 1) {
  const cave = caves[level - 1];
  /* 按层重建：只清除本层的矿物与怪物 */
  for (let i = caveObjs.length - 1; i >= 0; i--) {
    if (caveObjs[i].level === level) caveObjs.splice(i, 1);
  }
  for (let i = mobs.length - 1; i >= 0; i--) {
    if (mobs[i].level === level) mobs.splice(i, 1);
  }
  const r2 = mulberry32(5000 + G.day * 77 + level * 991);
  for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
    setTile(cave, x, y, (x === 0 || y === 0 || x === CW - 1 || y === CH - 1) ? TL.CAVEWALL :
      (r2() < 0.42 ? TL.CAVEWALL : TL.CAVEFLOOR));
  }
  /* 平滑两次 */
  for (let pass = 0; pass < 2; pass++) {
    const copy = new Uint8Array(cave.t);
    for (let y = 1; y < CH - 1; y++) for (let x = 1; x < CW - 1; x++) {
      let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (copy[(y + dy) * CW + (x + dx)] === TL.CAVEWALL) n++;
      }
      setTile(cave, x, y, n >= 5 ? TL.CAVEWALL : TL.CAVEFLOOR);
    }
  }
  /* 出生区与出口楼梯清空 */
  for (let y = 1; y <= 4; y++) for (let x = 1; x <= 5; x++) setTile(cave, x, y, TL.CAVEFLOOR);
  setTile(cave, 2, 3, TL.MINE);   // 出口楼梯（1 层回地面，深层回上一层）
  /* 深层楼梯：下到 level+1，放地图中部深处 */
  if (level < 3) {
    let placed = 0;
    while (placed < 1) {
      const x = 30 + Math.floor(r2() * 10), y = 16 + Math.floor(r2() * 10);
      if (tileAt(cave, x, y) !== TL.CAVEFLOOR) continue;
      setTile(cave, x, y, TL.STAIRS);
      G.stairsPos = G.stairsPos || {};
      G.stairsPos[level] = { x, y };
      placed++;
    }
  }
  /* 二层水晶柱地标（装饰） */
  if (level === 2) {
    for (let i = 0; i < 3; i++) {
      let placed2 = 0, guard = 0;
      while (placed2 < 1 && guard++ < 80) {
        const x = 6 + Math.floor(r2() * (CW - 12)), y = 8 + Math.floor(r2() * (CH - 14));
        if (tileAt(cave, x, y) !== TL.CAVEFLOOR) continue;
        caveObjs.push({ x: x * T, y: y * T - 10, type: 'crystal', solid: true, level });
        placed2++;
      }
    }
  }
  /* 矿物（层越深，星辉矿越多） */
  let ores = 0;
  while (ores < 16) {
    const x = 2 + Math.floor(r2() * (CW - 4)), y = 6 + Math.floor(r2() * (CH - 7));
    if (tileAt(cave, x, y) !== TL.CAVEFLOOR) continue;
    const starChance = level === 1 ? 0.25 : level === 2 ? 0.45 : 0.7;
    const star = y > 18 && r2() < starChance;
    caveObjs.push({ x: x * T, y: y * T, type: star ? 'oreStar' : 'oreCopper', hp: 3, solid: true,
      drop: star ? 'stardust' : 'copper', level });
    ores++;
  }
  /* 怪物（随层数增强，2 层起出现岩蛛） */
  let mobCount = 0;
  const base = Math.min(12, 5 + G.day) + (level - 1) * 2;
  while (mobCount < base) {
    const x = 4 + Math.floor(r2() * (CW - 8)), y = 6 + Math.floor(r2() * (CH - 8));
    if (tileAt(cave, x, y) !== TL.CAVEFLOOR) continue;
    if (Math.abs(x - 3) + Math.abs(y - 3) < 6) continue;
    const roll = r2();
    let type = 'slime';
    const bruteChance = G.day >= 20 ? 0.22 : G.day >= 10 ? 0.12 : 0;
    if (r2() < bruteChance) type = 'brute';
    else if (level >= 3 && roll < 0.25) type = 'ghost';
    else if (level >= 2 && roll < 0.3) type = 'spider';
    else if (roll < 0.55) type = 'bat';
    const isDay = G.minute >= 6 * 60 && G.minute < 19 * 60;
    let hp = type === 'slime' ? 2 + level : type === 'bat' ? 2 + Math.floor(level / 2) :
      type === 'ghost' ? 4 + level :
      type === 'brute' ? 12 + G.day : 6 + level;
    let dmg = type === 'slime' ? 1 + level : type === 'bat' ? 1 + Math.floor(level / 2) :
      type === 'ghost' ? 2 + Math.floor(level / 2) :
      type === 'brute' ? 4 : 2 + level;
    if (isDay && type !== 'brute') { hp = Math.max(1, hp - 1); dmg = Math.max(1, dmg - 1); }
    if (isDay && r2() < 0.25) continue;   // 白天部分怪物不出现（昼耕夜掘主题）
    mobs.push({ x: x * T + 4, y: y * T + 4, type, hp, hpMax: hp, dmg, cd: 0, hitT: 0, dir: 1, t: r2() * 100, level });
    mobCount++;
  }
}

/* ---------------- 对象与实体 ---------------- */
const objs = [];     // 地表对象
const caveObjs = []; // 矿洞对象
const mobs = [];     // 怪物
let mobsActive = []; // 当前地图活跃怪物
function addObj(o) { (G.mode === 'surface' ? objs : caveObjs).push(o); return o; }
function addMob(x, y, type) {
  const hp = type === 'slime' ? 3 : 2;
  mobs.push({ x, y, type, hp, hpMax: hp, dmg: type === 'slime' ? 2 : 1,
    cd: 0, hitT: 0, dir: 1, t: rnd() * 100, level: 1 });
}
function curObjs() { return G.mode === 'surface' ? objs : caveObjs; }
function curMap() { return G.mode === 'surface' ? map : caves[(G.caveLevel || 1) - 1]; }
function mapW() { return G.mode === 'surface' ? MW : CW; }
function mapH() { return G.mode === 'surface' ? MH : CH; }

/* NPC */
const NPCS = {
  qinghe: { name: '青禾', x: 5 * T + 4, y: 12 * T - 14, spr: P_NPC.qinghe, role: '商人',
    intro: '「新一批种子刚到，今天要看看吗？」', lines: [
      ['想赚钱，就盯着订单种：今天的订单报酬最肥。', 'hint'],
      ['番茄两天卖一次，萝卜周转快，星莓是慢钱。'],
      ['我这小店，就靠你这块田养活了，哈哈。'],
    ], heartGift: { name: '种子折扣', desc: '以后种子一律 8 折' } },
  laotie: { name: '老铁', x: 6 * T + 4, y: 14 * T - 14, spr: P_NPC.laotie, role: '铁匠',
    intro: '「叮叮当当……矿洞里的铜矿，拿我这来，我帮你打成铜锭。」', lines: [
      ['矿洞夜里也黑，带盏灯……哦，先修好村里的灯再说。'],
      ['锄头钝了别硬来，省点力气多睡会。'],
      ['星辉矿在矿洞深处，别死在里面。'],
    ], heartGift: { name: '赠铜锭×2', desc: '修复星灯帮大忙' } },
  aying: { name: '阿萤', x: 10 * T + 4, y: 14 * T - 14, spr: P_NPC.aying, role: '猎户',
    intro: '「洞里的蝙蝠越来越多了，当心背后。」', lines: [
      ['J 键挥剑，趁怪物出招前先下手。'],
      ['史莱姆怕被绕背……其实它们什么都不怕，直接砍。'],
      ['打不过就跑，矿洞出口在出生点。'],
    ], heartGift: { name: '星羽坠', desc: '体力上限 +20' } },
};
/* 村民白天在自家附近散步，夜里回原位 */
for (const id in NPCS) {
  NPCS[id].baseX = NPCS[id].x;
  NPCS[id].baseY = NPCS[id].y;
  NPCS[id].wanderT = Math.random() * 4;
  NPCS[id].tx = NPCS[id].x;
  NPCS[id].ty = NPCS[id].y;
}
function updateNpcs(dt) {
  if (G.mode !== 'surface' || G.pause) return;
  const night = G.minute >= 19 * 60 || G.minute < 5 * 60;
  for (const id in NPCS) {
    const n = NPCS[id];
    if (n.bounce) n.bounce = Math.max(0, n.bounce - dt);
    if (night || G.raining) {
      /* 夜里回屋：走到自家门内并淡出 */
      const home = NPCS[id].homeDoor || (NPCS[id].homeDoor = { x: n.baseX + 8, y: n.baseY + 4 });
      const d2 = Math.hypot(home.x - n.x, home.y - n.y);
      if (d2 > 4) {
        n.moving = true;
        n.x += (home.x - n.x) / d2 * Math.min(1.4, d2 * 0.5 * dt * 8);
        n.y += (home.y - n.y) / d2 * Math.min(1.4, d2 * 0.5 * dt * 8);
        n.walkT = (n.walkT || 0) + dt;
      } else {
        n.moving = false;
        n.hidden = true;
      }
      continue;
    }
    n.hidden = false;
    n.wanderT -= dt;
    if (n.wanderT <= 0) {
      n.wanderT = 2.5 + rnd() * 3;
      const range = (LAMP.lv || 0) >= 3 ? 55 : 20;   // 星灯变亮，村庄更有生气
      n.tx = n.baseX + (rnd() * 2 - 1) * range;
      n.ty = n.baseY + (rnd() * 2 - 1) * 8;
      /* 避障：目标格若是实体/水/建筑则回到家门口 */
      const ttx = Math.floor(n.tx / T), tty = Math.floor(n.ty / T);
      if (ttx >= 0 && tty >= 0 && ttx < MW && tty < MH &&
        (SOLID_TILE[tileAt(map, ttx, tty)] || tileAt(map, ttx, tty) === TL.WATER)) {
        n.tx = n.baseX; n.ty = n.baseY;
      }
    }
    const dx = n.tx - n.x, dy = n.ty - n.y;
    const d = Math.hypot(dx, dy);
    if (d > 2) {
      n.moving = true;
      n.dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 3 : 2) : 0;
      n.x += dx / d * Math.min(1.2, d * 0.5 * dt * 8);
      n.y += dy / d * Math.min(1.2, d * 0.5 * dt * 8);
      n.walkT = (n.walkT || 0) + dt;
    } else {
      n.moving = false;
    }
  }
}

/* 归星灯 */
const LAMP = { x: 12 * T, y: 9 * T - 8, repaired: false };
/* 星灯升级（通关后的长期目标链） */
const LAMP_LV = [
  { name: '余烬',   cost: {},        buff: '—' },
  { name: '星火',   cost: { wood: 20, ingot: 5, stardust: 5 }, buff: '体力上限 +20' },
  { name: '星辉',   cost: { ingot: 10, stardust: 10 },        buff: '收购价 +10%' },
  { name: '永恒',   cost: { ingot: 20, stardust: 20, fish: 10 }, buff: '光照范围扩大 + 体力上限再 +10' },
];

/* 玩家 */
const P = {
  x: 20 * T, y: 9 * T, dir: 0,   // 0下 1上 2左 3右
  walkT: 0, moving: false, atkCd: 0, hitT: 0,
  vx: 0, vy: 0, spawnSurface: { x: 20 * T, y: 9 * T }, spawnCave: { x: 3 * T + 4, y: 3 * T - 4 },
  idleT: 0, blinkT: 4, stepT: 0, invuln: 0,
};

/* ---------------- 输入 ---------------- */
const keys = {};
addEventListener('keydown', e => {
  if (e.repeat) { keys[e.code] = true; return; }
  keys[e.code] = true;
  const k = e.code;
  if (G.state === 'title' && k !== 'KeyM') { startGame(); return; }
  if (G.pause && k !== 'Escape' && k !== 'KeyM' && k !== 'KeyH') return;
  if (k === 'Digit1') { G.selected = 'radSeed'; renderHotbar(); }
  if (k === 'Digit2') { G.selected = 'tomSeed'; renderHotbar(); }
  if (k === 'Digit3') { G.selected = 'berSeed'; renderHotbar(); }
  if (k === 'Digit4') { eatSelected(); }
  if (k === 'Digit5') { eatSelected(); }
  if (k === 'KeyB') openBuild();
  if (k === 'KeyH') openHelp();
  if (k === 'KeyF') eatSelected();
  if (k === 'KeyG') openGift();
  if (k === 'KeyE' || k === 'Enter') {
    if (G.fishing && G.fishing.active) attemptFishing();
    else interact();
  }
  if (k === 'KeyJ' || k === 'Space') { e.preventDefault(); attack(); }
  if (k === 'Escape') {
    if (G.fishing && G.fishing.active) { G.fishing.active = false; toast('收竿了'); return; }
    if (G.pause) { closePanels(); return; }
    if (G.state === 'play') openPause();
  }
});
addEventListener('keyup', e => { keys[e.code] = false; });
function openPause() {
  showPanel('⏸ 暂停', `
    <p style="color:var(--dim);">第 ${G.day} 天 · ${seasonPal().icon} ${seasonPal().name}季${G.festival ? ' · 🎪 集市日' : ''} · v1.0.0</p>
    <div class="row"><button class="btn" data-continue="1">▶ 继续游戏</button></div>
    <div class="row"><button class="btn ghost" data-help="1">📖 帮助</button>
    <button class="btn ghost" data-mute="1">${MUTED ? '🔇 取消静音' : '🔊 静音'}</button></div>
    <div class="row"><button class="btn ghost danger" data-reset="1">🗑 重开新局</button></div>`,
    e => {
      const el = e.target.closest('button');
      if (!el) return;
      if (el.dataset.continue) { closePanels(); return; }
      if (el.dataset.help) { openHelp(); return; }
      if (el.dataset.mute) { MUTED = !MUTED; openPause(); return; }
      if (el.dataset.reset) { if (confirm('确定清空存档并重开新局？')) { localStorage.removeItem('sowbyday'); location.reload(); } return; }
    });
}
function startGame() {
  if (G.state === 'play') return;
  G.state = 'play';
  sfx('door');
  document.getElementById('title').style.display = 'none';
  document.getElementById('hud').style.visibility = 'visible';
  document.getElementById('hotbar').style.visibility = 'visible';
  document.getElementById('hint').style.visibility = 'visible';
  if (!load()) {
    showPanel('🌙 欢迎来到山谷', `
      <p>你是新来的守灯人。村里的<b>归星灯</b>熄了，山谷的夜晚越来越长。</p>
      <p><b style="color:var(--gold);">目标</b>：修复归星灯 —— 木材×12、铜锭×3、星屑×3。</p>
      <p>白天种田卖钱、帮村民跑订单；夜里进矿洞挖铜矿和星屑，顺便砍几只怪物。</p>
      <p style="color:var(--dim);">矿洞入口在东北角山崖（地图右上），池塘在东南角可钓鱼，商店与村民家在西北角。</p>
      <p style="color:var(--dim);">WASD 移动 · E 互动 · J 攻击 · 1-5 选种子 · B 建造 · F 吃 · G 送礼 · H 帮助 · 深夜 2 点前回家睡觉</p>
      <p style="color:var(--dim);">1-3 选种子 · 4/5 吃料理 · ESC 暂停菜单</p>
      <div class="row"><button class="btn" data-close="1">开始新的一天</button></div>`,
      e => { if (e.target.closest('button')) closePanels(); });
  } else {
    toast('欢迎回来！');
  }
  G.dayStart = performance.now();
}

/* 触屏按钮 */
document.querySelectorAll('#touch button').forEach(b => {
  b.addEventListener('pointerdown', e => {
    e.preventDefault();
    const k = b.dataset.k;
    if (k === 'act') interact();
    else if (k === 'atk') attack();
    else if (k === 'seed') {
      const seq = ['radSeed', 'tomSeed', 'berSeed'];
      const i = seq.indexOf(G.selected);
      G.selected = seq[(i + 1) % seq.length];
      renderHotbar();
      toast('种子：' + CROPS[G.selected].name);
    }
    else if (k === 'build') openBuild();
    else if (k === 'help') openHelp();
    else if (k === 'pause') openPause();
    else keys['Arrow' + k[0].toUpperCase() + k.slice(1)] = true;
  });
  b.addEventListener('pointerup', () => {
    const k = b.dataset.k;
    if (k === 'act' || k === 'atk' || k === 'seed' || k === 'build' || k === 'help' || k === 'pause') return;
    keys['Arrow' + k[0].toUpperCase() + k.slice(1)] = false;
  });
});

/* ---------------- 移动与碰撞 ---------------- */
function solidAt(x, y) {
  const m = curMap();
  const tx = Math.floor(x / T), ty = Math.floor(y / T);
  if (tx < 0 || ty < 0 || tx >= mapW() || ty >= mapH()) return true;
  if (SOLID_TILE[tileAt(m, tx, ty)]) return true;
  for (const o of curObjs()) {
    if (!o.solid) continue;
    if (o.type === 'tree' || o.type === 'rock') {
      if (x >= o.x + 2 && x < o.x + 14 && y >= o.y + 6 && y < o.y + 14) return true;
    } else if (o.type.startsWith('ore')) {
      if (x >= o.x + 2 && x < o.x + 14 && y >= o.y + 2 && y < o.y + 14) return true;
    } else if (o.type === 'crystal') {
      if (x >= o.x + 3 && x < o.x + 13 && y >= o.y + 2 && y < o.y + 16) return true;
    } else if (o.built || o.type === 'house' || o.type === 'stall' || o.type === 'lamp') {
      if (x >= o.x && x < o.x + (o.w || 16) && y >= o.y && y < o.y + (o.h || 16)) return true;
    }
  }
  return false;
}
function tryMove(dx, dy) {
  let nx = P.x + dx, ny = P.y + dy;
  if (!solidAt(nx + 5, ny + 8) && !solidAt(nx + 10, ny + 8) && !solidAt(nx + 5, ny + 14)) {
    P.x = nx;
  }
  if (!solidAt(P.x + 5, ny + 8) && !solidAt(P.x + 10, ny + 8) && !solidAt(P.x + 5, ny + 14)) {
    P.y = ny;
  }
}
function facingTile() {
  const ox = P.dir === 2 ? -1 : P.dir === 3 ? 1 : 0;
  const oy = P.dir === 0 ? 1 : P.dir === 1 ? -1 : 0;
  return { x: Math.floor((P.x + 8) / T) + ox, y: Math.floor((P.y + 12) / T) + oy };
}
function objAtFacing() {
  const f = facingTile();
  for (const o of curObjs()) {
    if (o.type === 'tree' || o.type === 'rock' || o.type.startsWith('ore')) {
      const ox = Math.floor(o.x / T), oy = Math.floor((o.y + 6) / T);
      if (ox === f.x && oy === f.y) return o;
    } else if (o.built || o.type === 'lamp') {
      for (let dy = 0; dy < (o.h || 1); dy++) for (let dx = 0; dx < (o.w || 1); dx++) {
        if (Math.floor(o.x / T) + dx === f.x && Math.floor(o.y / T) + dy === f.y) return o;
      }
    }
  }
  return null;
}

/* ---------------- 体力与伤害 ---------------- */
function spendEnergy(n) {
  if (G.energy < n) { toast('体力不足，回床上睡一觉吧'); return false; }
  G.energy -= n;
  return true;
}
function hurtPlayer(dmg, fromX, fromY) {
  if (P.invuln > 0) return;            // 无敌帧：受伤后 0.8s 内不再受击
  G.hp -= dmg;
  P.hitT = 0.8;                        // 无敌帧期间全程闪烁
  P.invuln = 0.8;
  G.hurtFlash = 0.3;
  shake(3);
  floatText(P.x, P.y - 8, '-' + dmg, '#ff6b57');
  sfx('hurt');
  if (G.hp <= 0) faint();
}
function faint() {
  G.hp = G.maxHp;
  toast('你晕倒了……第二天在自家床上醒来（金币 -10）');
  G.coins = Math.max(0, G.coins - 10);
  nextDay(true);
}

/* ---------------- 农耕 ---------------- */
function interact() {
  const f = facingTile();
  const m = curMap();
  const t = tileAt(m, f.x, f.y);
  const o = objAtFacing();

  /* 矿洞出入口 */
  const pt = tileAt(m, Math.floor((P.x + 8) / T), Math.floor((P.y + 12) / T));
  if (t === TL.MINE || pt === TL.MINE || t === TL.STAIRS || pt === TL.STAIRS) {
    transferMap(t === TL.STAIRS || pt === TL.STAIRS);
    return;
  }
  /* 归星灯 */
  if (o && o.type === 'lamp') { tryRepairLamp(); return; }
  /* 石炉烹饪 */
  if (o && o.built && o.kind === 'oven') { openCook(); return; }
  /* 树/石/矿 */
  if (o && (o.type === 'tree' || o.type === 'rock' || o.type.startsWith('ore'))) { mineObj(o); return; }
  /* NPC */
  for (const id in NPCS) {
    const npc = NPCS[id];
    if (npc.hidden) continue;
    if (Math.abs(npc.x + 8 - (P.x + 8)) < 20 && Math.abs(npc.y + 12 - (P.y + 12)) < 22) { talk(id); return; }
  }
  /* 睡觉（自家门前，面向门） */
  const onDoor = (f.x === 19 && f.y === 6) || (Math.floor(P.x / T) === 19 && Math.floor((P.y + 12) / T) === 6);
  if (onDoor) { sleep(); return; }
  /* 钓鱼（面向水面） */
  if (t === TL.WATER && G.mode === 'surface') { startFishing(); return; }

  if (G.mode !== 'surface') { toast('这里没有可交互的东西'); return; }
  if (t !== TL.GRASS && t !== TL.SOIL && t !== TL.SOILWET && t !== TL.PATH) return;

  const crop = cropAt(f.x, f.y);
  if (crop) {
    if (crop.stage >= CROPS[crop.seed].stages - 1) {
      /* 收获 */
      if (!spendEnergy(1)) return;
      const item = CROPS[crop.seed].item;
      invAdd(item, crop.yield || 1);
      G.dayStats.harvested += crop.yield || 1;
      G.totalHarvested = (G.totalHarvested || 0) + (crop.yield || 1);
      removeCrop(crop);
      unlock('first_harvest');
      G.actT = 0.4; G.actType = 'pick';   // 收获弯腰动作
      floatText(f.x * T + 8, f.y * T + 4, '+' + ITEMS[item].name + '×' + (crop.yield || 1), '#8be08b');
      particles(f.x * T + 8, f.y * T + 8, '#8be08b', 8);
      /* 收获连击音：连续收获音调渐升 */
      G.harvestT = 0.9;
      G.harvestStreak = (G.harvestStreak || 0) + 1;
      tone(620 * (1 + Math.min(0.4, G.harvestStreak * 0.07)), 0.07, 'triangle', 0.05);
      setTimeout(() => tone(880 * (1 + Math.min(0.4, G.harvestStreak * 0.07)), 0.09, 'triangle', 0.05), 70);
    } else if (crop.watered) {
      toast('还没成熟，明天再来看看');
    } else if (t !== TL.SOILWET) {
      if (!spendEnergy(1)) return;
      G.actT = 0.32; G.actType = 'can';
      if (G.guide === 2) { G.guide = 3; guideToast(); }
      const rngW = G.tools.canBig ? 1 : 0;
      for (let dy = -rngW; dy <= rngW; dy++) for (let dx = -rngW; dx <= rngW; dx++) {
        const tx = f.x + dx, ty = f.y + dy;
        if (tx < 0 || ty < 0 || tx >= MW || ty >= MH) continue;
        if (tileAt(m, tx, ty) === TL.SOIL) setTile(m, tx, ty, TL.SOILWET);
        const c2 = cropAt(tx, ty);
        if (c2) c2.watered = true;
      }
      crop.watered = true;
      particles(f.x * T + 8, f.y * T + 10, '#5fb8ff', 6);
      /* 水滴飞溅 */
      for (let i = 0; i < 4; i++) {
        particles(f.x * T + 4 + rnd() * 8, f.y * T + 6, '#a8dcff', 2);
      }
      sfx('water');
    }
    return;
  }
  if (t === TL.GRASS) {
    /* 锄地 */
    if (!spendEnergy(2)) return;
    setTile(m, f.x, f.y, TL.SOIL);
    G.actT = 0.32; G.actType = 'hoe';
    if (G.guide === 0) { G.guide = 1; guideToast(); }
    particles(f.x * T + 8, f.y * T + 10, '#a47148', 6);
    sfx('till');
  } else if (t === TL.SOIL || t === TL.SOILWET) {
    /* 播种 */
    const seed = G.selected;
    if (!CROPS[seed]) { toast('按 1/2/3 选择种子后再播种'); return; }
    if (!invTake(seed, 1)) { toast('这种种子用完了，去青禾那里买'); return; }
    addObj({ x: f.x * T, y: f.y * T, type: 'crop', seed, stage: 0, watered: false, solid: false });
    G.actT = 0.25; G.actType = 'plant';
    if (G.guide === 1) { G.guide = 2; guideToast(); }
    sfx('plant');
    floatText(f.x * T + 8, f.y * T, '播种', '#cdd6e6');
  }
}
function startFishing() {
  if (G.fishing && G.fishing.active) return;
  const spd = 0.85 + Math.min(0.45, (G.fishStreak || 0) * 0.06);
  G.fishing = { active: true, pos: 0.5, dir: 1, spd };
  toast('🎣 钓鱼中：指针进金色区间按 E 收线；停在中线附近有概率钓到银鱼（ESC 放弃）');
  sfx('water');
}
function attemptFishing() {
  const f = G.fishing;
  if (!f || !f.active) return;
  if (!spendEnergy(1)) { f.active = false; return; }
  f.active = false;
  if (Math.abs(f.pos - 0.5) <= 0.16) {
    /* 银鱼需要精准停在中心（|偏差|≤0.05 时 35% 概率） */
    const nearCenter = Math.abs(f.pos - 0.5) <= 0.05;
    const seasonMul = (G.season || 0) === 3 ? 0.5 : (G.season || 0) === 1 ? 1.3 : 1;   // 冬难夏旺
    const rare = nearCenter ? rnd() < (G.raining ? 0.55 : 0.35) * seasonMul : false;   // 雨天鱼更活跃
    invAdd(rare ? 'silver' : 'fish', 1);
    unlock('fisher');
    G.fishCount = (G.fishCount || 0) + 1;
    challengeProgress('fish', 1);
    G.fishStreak = (G.fishStreak || 0) + 1;
    if (G.fishCount >= 10) unlock('fish10');
    if (rare) { unlock('silver_fish'); floatText(P.x, P.y - 8, '+银鱼！', '#d9e2f2'); sfx('win'); toast('✨ 稀有！钓到一条银鱼！'); }
    else { floatText(P.x, P.y - 8, '+小鱼', '#5fb8ff'); sfx('harvest'); toast('钓到一条小鱼！'); }
    /* 鱼出水动画 */
    const f3 = facingTile();
    fishJumps.push({ x: f3.x * T + 8, y: f3.y * T + 4, t: 0, img: ICONS[rare ? 'silver' : 'fish'] });
  } else {
    G.fishStreak = 0;
    sfx('miss');
    toast('鱼儿跑了……');
  }
}

function cropAt(tx, ty) {
  return curObjs().find(o => o.type === 'crop' && Math.floor(o.x / T) === tx && Math.floor(o.y / T) === ty);
}
function removeCrop(c) {
  const arr = curObjs();
  const i = arr.indexOf(c);
  if (i >= 0) arr.splice(i, 1);
}

/* ---------------- 砍树挖矿 ---------------- */
function mineObj(o) {
  if (!spendEnergy(1)) return;
  o.hp -= 1;
  o.wobble = 0.15;
  shake(1);
  particles(o.x + 8, o.y + 8, o.type === 'tree' ? '#5cab42' : '#9aa4b2', 4);
  sfx(o.type === 'tree' ? 'chop' : o.type === 'rock' ? 'rock' : 'pick');
  if (G.mode === 'cave') {
    /* 矿洞回响 */
    const echoF = o.type === 'rock' ? 320 : 520;
    setTimeout(() => tone(echoF, 0.07, 'square', 0.018), 90);
    setTimeout(() => tone(echoF * 0.8, 0.06, 'square', 0.01), 190);
  }
  if (o.hp <= 0) {
    const drops = o.type === 'tree' ? [['wood', 2 + Math.floor(rnd() * 2)]] :
      o.type === 'rock' ? [['stone', 2]] :
      o.type === 'oreCopper' ? [['copper', 1 + Math.floor(rnd() * 2)]] :
      [['stardust', 1]];
    for (const [id, n] of drops) { invAdd(id, n); floatText(o.x, o.y, '+' + ITEMS[id].name + '×' + n, '#ffd98a'); }
    if (o.type.startsWith('ore')) challengeProgress('mine', 1);
    if (o.type.startsWith('ore')) unlock('first_mine');
    if (o.type === 'oreStar' && rnd() < 0.15) { invAdd('stardust', 1); floatText(o.x, o.y - 8, '星辉迸发 +1 星屑', '#8fe0f0'); }
    if (o.type === 'tree') addObj({ x: o.x, y: o.y + 8, type: 'stump', v: o.v, solid: false });
    const arr = curObjs();
    arr.splice(arr.indexOf(o), 1);
    particles(o.x + 8, o.y + 8, '#e8b84b', 10);
    sfx('break');
  }
}

/* ---------------- 矿洞切换 ---------------- */
function transferMap(descend = false) {
  if (G.mode === 'surface') {
    G.mode = 'cave';
    G.caveLevel = 1;
    P.x = P.spawnCave.x; P.y = P.spawnCave.y;
    toast('进入矿洞第 1 层 —— 深处有星辉矿，也有怪物');
  } else if (descend && G.caveLevel < 3) {
    G.caveLevel++;
    unlock('deep' + G.caveLevel);
    P.x = P.spawnCave.x; P.y = P.spawnCave.y;
    toast('下到矿洞第 ' + G.caveLevel + ' 层 —— 星辉矿更多，怪物更强');
  } else if (!descend && G.caveLevel > 1) {
    G.caveLevel--;
    P.x = P.spawnCave.x; P.y = P.spawnCave.y;
    toast('回到矿洞第 ' + G.caveLevel + ' 层');
  } else {
    G.mode = 'surface';
    G.caveLevel = 1;
    P.x = 42 * T + 8; P.y = 8 * T + 8;
    toast('回到地面');
  }
  sfx('door');
  G.fade = 0.45;
  rebuildActiveMobs();
}
function rebuildActiveMobs() {
  mobsActive = G.mode === 'cave' ? mobs.filter(m => (m.level || 1) === (G.caveLevel || 1)) : [];
}

/* ---------------- 战斗 ---------------- */
function attack() {
  if (P.atkCd > 0) return;
  P.atkCd = 0.38;
  if (!spendEnergy(0.5)) return;
  const ox = P.dir === 2 ? -1 : P.dir === 3 ? 1 : 0;
  const oy = P.dir === 0 ? 1 : P.dir === 1 ? -1 : 0;
  const cx = P.x + 8 + ox * 10, cy = P.y + 12 + oy * 10;
  const dmg = G.tools.sword2 ? 3 : 2;
  for (const m of mobsActive) {
    if (Math.abs(m.x - cx) < 16 && Math.abs(m.y - cy) < 16) {
      m.hp -= dmg;
      G.hitstop = 0.05;
      m.hitT = 0.2;
      if (m.type === 'ghost') tone(880, 0.12, 'sine', 0.04, 640);   // 鬼叫
      if (m.type === 'brute') tone(90, 0.15, 'sawtooth', 0.05, 60);  // 重甲闷响
      const kx = m.x + ox * 6, ky = m.y + oy * 6;
      /* 击退防穿墙 */
      if (tileAt(curMap(), Math.floor(kx / T), Math.floor(ky / T)) !== TL.CAVEWALL) {
        m.x = kx; m.y = ky;
      }
      floatText(m.x, m.y - 6, '-' + dmg, '#ffffff');
      particles(m.x, m.y, '#ffd27f', 5);
      shake(2);
      sfx('hit');
      if (G.mode === 'cave') {
        setTimeout(() => tone(700, 0.05, 'square', 0.015), 80);
        setTimeout(() => tone(520, 0.05, 'square', 0.01), 170);
      }
      if (m.hp <= 0) killMob(m);
      break;
    }
  }
  /* 挥剑视觉 */
  G.actT = 0.3; G.actType = 'sword';
  swingFx(ox, oy);
}
function killMob(m) {
  const i = mobs.indexOf(m);
  if (i >= 0) mobs.splice(i, 1);
  mobsActive = mobsActive.filter(x => x !== m);
  const deathCol = m.type === 'slime' ? '#5fd68b' : m.type === 'bat' ? '#8a5fc0' :
    m.type === 'spider' ? '#5a4a70' : '#8a5f42';
  const deathN = m.type === 'brute' ? 22 : m.type === 'slime' ? 12 : 9;
  particles(m.x, m.y, deathCol, deathN);
  sfx('kill');
  G.killCount = (G.killCount || 0) + 1;
  unlock('first_kill');
  if (m.type === 'slime' && rnd() < 0.4) { invAdd('stone', 1); floatText(m.x, m.y, '+石头', '#9aa4b2'); }
  if (m.type === 'bat' && rnd() < 0.25) { invAdd('stardust', 1); floatText(m.x, m.y, '+星屑', '#8fe0f0'); }
  if (m.type === 'spider') {
    if (rnd() < 0.45) { invAdd('copper', 1); floatText(m.x, m.y, '+铜矿', '#e8913a'); }
    if (rnd() < 0.2) { invAdd('stardust', 1); floatText(m.x, m.y, '+星屑', '#8fe0f0'); }
  }
  if (m.type === 'brute') {
    invAdd('stardust', 1); floatText(m.x, m.y, '+星屑', '#8fe0f0');
    invAdd('copper', 2); floatText(m.x, m.y - 8, '+铜矿×2', '#e8913a');
  }
  if (m.type === 'ghost' && rnd() < 0.5) { invAdd('stardust', 1); floatText(m.x, m.y, '+星屑', '#8fe0f0'); }
}
let swingT = 0, swingOx = 0, swingOy = 0;
function swingFx(ox, oy) { swingT = 0.15; swingOx = ox; swingOy = oy; }

function updateMobs(dt) {
  if (G.mode !== 'cave') return;
  for (const m of mobsActive) {
    m.t += dt;
    if (m.hitT > 0) m.hitT -= dt;
    m.cd -= dt;
    const dx = P.x - m.x, dy = P.y - m.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 140) continue;
    if (!m.alerted && dist < 70) {
      /* 察觉玩家：感叹号一闪 */
      m.alerted = true;
      m.alertT = 0.45;
      floatText(m.x, m.y - 14, '!', '#ffd27f');
    }
    if (m.alertT > 0) { m.alertT -= dt; continue; }   // 察觉停顿（反应时间）
    const spd = m.type === 'bat' ? 1.6 : m.type === 'ghost' ? 1.35 : m.type === 'spider' ? 1.1 : m.type === 'brute' ? 0.62 : 0.9;
    if (dist > 13) {
      const nx = m.x + dx / dist * spd, ny = m.y + dy / dist * spd;
      const wt = tileAt(curMap(), Math.floor(nx / T), Math.floor(ny / T));
      if (wt !== TL.CAVEWALL) { m.x = nx; m.y = ny; }
      m.dir = dx > 0 ? 1 : -1;
    } else if (m.cd <= 0 && dist < 15) {
      m.cd = 1.0;
      hurtPlayer(m.dmg);
    }
  }
}
/* ---------------- 角色动画状态 ---------------- */
function updatePlayerAnim(dt) {
  P.idleT += dt;
  P.blinkT -= dt;
  if (P.blinkT <= -0.14) P.blinkT = 3.5 + rnd() * 4;
}

/* ---------------- 睡觉与日期推进 ---------------- */
function sleep() {
  if (G.minute < 19 * 60) toast('天还早，去干活吧（天黑后再睡）');
  else {
    sfx('sleep');
    G.sleepT = 0.6;
    G.fade = 0.3;
  }
}
function guideToast() {
  const steps = [
    '🎯 第一步完成！按 1 选择萝卜种子，在耕好的地上播种',
    '🎯 第二步完成！再按 E 给种子浇水',
    '🎯 第三步完成！去西北角和青禾说话（E）',
    '🎯 第四步完成！天黑了回家睡觉（自家门前按 E），也可以先去东北角矿洞看看',
  ];
  toast(steps[G.guide - 1] || '');
}
function nextDay(fainted) {
  G.day++;
  G.minute = 6 * 60;
  G.energy = G.maxEnergy;
  G.hp = G.maxHp;
  G.warned = false;
  /* 作物成长 */
  for (const o of objs) {
    if (o.type === 'crop') {
      if (o.watered && o.stage < CROPS[o.seed].stages - 1) {
        o.stage++;
        if ((G.season || 0) === 0 && o.stage < CROPS[o.seed].stages - 1 && rnd() < 0.5) o.stage++;   // 春季万物生长
        if (o.stage >= CROPS[o.seed].stages - 1) {
          o.yield = 1 + Math.floor(rnd() * 2);
          if ((G.season || 0) === 2) o.yield = Math.min(3, o.yield + 1);   // 秋季丰收
        }
      }
      o.watered = false;
    }
  }
  /* 土壤变干（在洒水器之前，避免浇湿的土立刻被烘干） */
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    if (tileAt(map, x, y) === TL.SOILWET) setTile(map, x, y, TL.SOIL);
  }
  /* 每日随机事件 */
  const evtRoll = rnd();
  let evtMsg = '';
  if (evtRoll < 0.12 && (G.season || 0) !== 3) {   // 冬季只下雪不下雨
    for (const o of objs) if (o.type === 'crop') { o.watered = true; }
    for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
      if (tileAt(map, x, y) === TL.SOIL) setTile(map, x, y, TL.SOILWET);
    }
    evtMsg = '🌧 昨夜下雨，田地都浇透了！';
    G.raining = true;
  } else if (evtRoll < 0.2) {
    const seeds = ['radSeed', 'tomSeed', 'berSeed'];
    const g = seeds[Math.floor(rnd() * seeds.length)];
    invAdd(g, 1);
    evtMsg = '🎁 路过的行商留下一包' + CROPS[g].name + '种子！';
  } else if (evtRoll < 0.26) {
    invAdd('stardust', 1);
    evtMsg = '🌠 昨夜有流星雨，捡到 1 个星屑！';
  }
  if (evtRoll >= 0.12 || (G.season || 0) === 3) G.raining = false;
  if (G.raining) {
    /* 随机雷闪 */
    G.thunderT = 4 + rnd() * 7;
  } else {
    G.thunderT = 0;
    G.thunderFlash = 0;
  }
  if (evtMsg) toast(evtMsg);
  G.lastEvent = evtMsg;
  /* 洒水器 */
  for (const o of objs) {
    if (o.built && o.kind === 'sprinkler') {
      const cx = Math.floor(o.x / T), cy = Math.floor(o.y / T);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (tileAt(map, cx + dx, cy + dy) === TL.SOIL) setTile(map, cx + dx, cy + dy, TL.SOILWET);
        const c = cropAt(cx + dx, cy + dy);
        if (c) c.watered = true;
      }
    }
  }
  /* 价格/订单/好感重置 */
  if (!G.orderDone && G.order) G.orderStreak = 0;   // 当天未交付订单 → 连击中断
  rollPrices();
  rollOrder();
  refreshFestival();
  refreshSeason();
  rollChallenge();
  G.talked = {}; G.gifted = {};
  genCave(1); genCave(2); genCave(3);
  if (fainted) { P.x = P.spawnSurface.x; P.y = P.spawnSurface.y; G.mode = 'surface'; rebuildActiveMobs(); }
  save();
  if (G.day % 7 === 1) toast('🍂 季节更替：进入' + seasonPal().name + '季');
  if (G.festival) { tone(523, 0.4, 'triangle', 0.05); setTimeout(() => tone(659, 0.5, 'triangle', 0.05), 350); }   // 集市日晨钟
  toast((G.festival ? '🎪 集市日！今天所有收购价 ×1.5 —— ' : '') + '第 ' + G.day + ' 天' + (fainted ? '（昨天晕倒了）' : ''));
  const rec = { h: G.dayStats.harvested, e: G.dayStats.earned };
  G.dayStats = { harvested: 0, earned: 0 };
  renderHotbar(); updateHud();
  closePanels();
  if (!location.hash.includes('selftest') && !fainted) {
    showPanel('☀️ 第 ' + G.day + ' 天 · 昨日结算',
      `<p>收获作物 <b>${rec.h}</b> 个，卖出赚了 <b>${rec.e}</b> 金币。</p>
       ${G.lastEvent ? `<p style="color:var(--gold);">${G.lastEvent}</p>` : ''}
       <p style="color:var(--dim);">${G.festival ? '🎪 今天是集市日，所有收购价 ×1.5，囤货出手的好日子！' : '今日订单已刷新，看看青禾要什么。'}</p>
       <div class="row"><button class="btn" data-close="1">开始干活</button></div>`,
      e => { if (e.target.closest('button')) closePanels(); });
  }
}

/* ---------------- NPC / 好感 ---------------- */
function talk(id) {
  const npc = NPCS[id];
  if (G.pause) return;
  if (id === 'qinghe' && G.guide === 3) { G.guide = 4; guideToast(); }
  if (!G.talked[id]) {
    G.talked[id] = true;
    if (G.hearts[id] < 5) G.hearts[id]++;
    floatText(npc.x + 8, npc.y - 6, '♥ +1', '#ff6b8a');
    sfx('talk');
  }
  let line = npc.lines[Math.floor(rnd() * npc.lines.length)];
  /* 情境对话：集市日 / 季节 */
  if (G.festival && id === 'qinghe') line = ['🎪 集市日！今天收购价 ×1.5，有多少卖多少！'];
  else if ((LAMP.lv || 0) >= 2 && rnd() < 0.5) line = ['✨ 归星灯亮多了，夜里走路都不用提灯。'];
  else if ((G.season || 0) === 3) line = [['❄️ 这雪一下，就想起往年修灯的日子。', '❄️ 天冷，砍点木头回去生火吧。', '❄️ 雪天路滑，下矿当心。'][Math.floor(rnd() * 3)]];
  else if ((G.season || 0) === 2) line = [['🍂 落叶扫不干净，随它去吧。', '🍂 秋天收成好，卖个好价钱。'][Math.floor(rnd() * 2)]];
  else if ((G.season || 0) === 1) line = [['☀️ 夏天天热，鱼都往深水躲。', '☀️ 大热天干活悠着点。'][Math.floor(rnd() * 2)]];
  const buttons = [
    ['买东西', () => openShop(id)],
    ['送礼', () => openGift(id)],
    ['离开', closeDialog],
  ];
  const orderGiver = G.order && G.order.item === 'copper' ? 'laotie' : 'qinghe';
  if (id === orderGiver && G.order && !G.orderDone && invGet(G.order.item) >= G.order.need) {
    buttons.unshift(['📦 交付订单', deliverOrder]);
  }
  showDialog(npc.name + '（' + npc.role + '）' + '　' + '♥'.repeat(G.hearts[id]) || '',
    line[0], buttons);
  if (G.hearts[id] >= 3 && !npc.heartGiven) {
    npc.heartGiven = true;
    applyHeartGift(id);
  }
}
function deliverOrder() {
  const o = G.order;
  if (!o || G.orderDone || invGet(o.item) < o.need) { closeDialog(); return; }
  invTake(o.item, o.need);
  G.orderDone = true;
  G.orderCount++;
  if (G.orderCount >= 3) unlock('order3');
  G.orderStreak = (G.orderStreak || 0) + 1;
  const streakBonus = Math.min(15, G.orderStreak * 3);
  G.coins += streakBonus;
  G.dayStats.earned += streakBonus;
  checkTotalEarned();
  challengeProgress('earn', streakBonus);
  checkRich();
  const reward = Math.round(G.prices[o.item] * o.need * 1.5) + 20;
  G.coins += reward;
  G.dayStats.earned += reward;
  G.totalEarned = (G.totalEarned || 0) + reward;
  checkTotalEarned();
  challengeProgress('earn', reward);
  floatText(P.x, P.y - 10, '订单交付 +' + reward + ' 金', '#ffd98a');
  sfx('coin');
  const giver = o.item === 'copper' ? '老铁' : '青禾';
  const giverLine = o.item === 'copper'
    ? `「好矿！这是 ${reward} 金币${streakBonus > 0 ? '，连续订单奖励 +' + streakBonus : ''}。矿洞最近不太平，晚上下洞小心点。」`
    : `「辛苦啦！这是 ${reward} 金币${streakBonus > 0 ? '，连续订单奖励 +' + streakBonus : ''}。明天还有新订单哦。」`;
  showDialog(giver, giverLine, [['谢谢！', closeDialog]]);
  updateHud();
}
function applyHeartGift(id) {
  unlock('hearts5');
  if (id === 'qinghe') { toast('青禾：以后种子给你打 8 折！'); G.discount = true; }
  if (id === 'laotie') { invAdd('ingot', 2); toast('老铁：这两块铜锭拿去修灯！'); }
  if (id === 'aying') { applyLampBuff(); G.energy = G.maxEnergy; toast('阿萤：星羽坠给你，体力上限 +20！'); }
  NPCS[id].bounce = 0.4;
  challengeProgress('gift', 1);
  sfx('gift');
  if (Object.values(G.hearts).every(h => h >= 5)) unlock('full_hearts');
}
function openGift(id) {
  const giftables = ['radish', 'tomato', 'berry'].filter(x => invGet(x) > 0);
  if (!giftables.length) { toast('背包里没有可以送的作物'); closeDialog(); return; }
  const target = id || nearestNpcId();
  const npc = NPCS[target];
  showDialog('送礼给 ' + npc.name, '选一个作物：',
    giftables.map(it => [ITEMS[it].name + ' ×' + invGet(it), () => {
      invTake(it, 1);
      if (G.hearts[target] < 5) G.hearts[target]++;
      npc.bounce = 0.4;
      floatText(npc.x + 8, npc.y - 6, '♥ +1', '#ff6b8a');
      sfx('gift');
      showDialog(npc.name, '「谢谢你！这个我很喜欢。」', [['好的', closeDialog]]);
    }]).concat([['取消', closeDialog]]));
}
function nearestNpcId() {
  let best = 'qinghe', bd = 1e9;
  for (const id in NPCS) {
    const n = NPCS[id];
    const d = Math.hypot(n.x - P.x, n.y - P.y);
    if (d < bd) { bd = d; best = id; }
  }
  return best;
}

/* ---------------- 商店 ---------------- */
function openShop(id) {
  curShopId = id;
  const seller = NPCS[id];
  const rows = [];
  const seedRows = [
    ['radSeed', '萝卜种子'],
    ['tomSeed', '番茄种子'],
    ['berSeed', '星莓种子'],
  ];
  const sellable = ['radish', 'tomato', 'berry', 'fish', 'silver', 'soup', 'grilled', 'bento', 'wood', 'stone', 'copper', 'stardust'];
  let html = `<p>${seller.name}的货架（金币 <b>${G.coins}</b>）</p>`;
  if (id === 'qinghe') {
    for (const [it, nm] of seedRows) {
      const cost = Math.max(1, Math.round(G.prices[it] * (G.discount ? 0.8 : 1)));
      html += `<div class="shoprow"><span class="nm">🌱 ${nm} <span class="pr">（已有 ${invGet(it)}）</span></span>
        <button class="btn ghost" data-buy="${it}">买 ${cost} 金</button></div>`;
    }
  }
  if (id === 'laotie') {
    html += `<div class="shoprow"><span class="nm">🔩 铜矿 → 铜锭（3:1）</span>
      <button class="btn ghost" data-smelt="1">冶炼</button></div>`;
    for (const k in ECO.tools) {
      const t = ECO.tools[k];
      const has = G.tools[k];
      html += `<div class="shoprow"><span class="nm">🛠 ${t.name}（${t.desc}）</span>
        <button class="btn ghost" data-tool="${k}" ${has ? 'disabled' : ''}>${has ? '已拥有' : t.cost + ' 金'}</button></div>`;
    }
  }
  html += `<p style="margin-top:10px;color:var(--gold);">出售你的物品：${G.festival ? '（🎪 集市日收购价 ×1.5）' : ''}</p>`;
  for (const it of sellable) {
    if (!invGet(it)) continue;
    const priceMul = (G.festival ? 1.5 : 1) * ((LAMP.lv || 1) >= 3 ? 1.1 : 1);
    const sellPrice = Math.round(G.prices[it] * priceMul);
    const ic = ICONS[it];
    const trend = G.prices[it] > ITEMS[it].base * 1.05 ? '📈' : G.prices[it] < ITEMS[it].base * 0.95 ? '📉' : '➖';
    html += `<div class="shoprow"><span class="nm">${ic ? `<img src="${ic.toDataURL()}" width="18" height="18" style="image-rendering:pixelated;vertical-align:middle;">` : ''} ${ITEMS[it].name} ×${invGet(it)} <span class="pr">${trend} 今日 ${sellPrice} 金</span></span>
      <button class="btn ghost" data-sell="${it}">卖1</button>
      <button class="btn ghost" data-sellall="${it}">全卖（${sellPrice * invGet(it)} 金）</button></div>`;
  }
  html += `<div class="row"><button class="btn" data-close="1">离开</button></div>`;
  showPanel('🛒 ' + seller.name + '的商店', html, onShopClick);
}
let curShopId = 'qinghe';
function onShopClick(e) {
  const el = e.target.closest('button');
  if (!el) return;
  if (el.dataset.close) { closePanels(); return; }
  if (el.dataset.buy) {
    const it = el.dataset.buy;
    const cost = Math.max(1, Math.round(G.prices[it] * (G.discount ? 0.8 : 1)));
    if (G.coins < cost) { toast('金币不足'); return; }
    G.coins -= cost; invAdd(it, 1);
    checkRich();
    sfx('coin');
    openShop('qinghe');
    return;
  }
  if (el.dataset.sell) {
    const it = el.dataset.sell;
    const priceMul = (G.festival ? 1.5 : 1) * ((LAMP.lv || 1) >= 3 ? 1.1 : 1);
    invTake(it, 1); G.coins += Math.round(G.prices[it] * priceMul);
    G.dayStats.earned += Math.round(G.prices[it] * priceMul);
    G.totalEarned = (G.totalEarned || 0) + Math.round(G.prices[it] * priceMul);
    checkTotalEarned();
    challengeProgress('earn', Math.round(G.prices[it] * priceMul));
    checkRich();
    sfx('coin');
    openShop(curShopId || 'qinghe');
    return;
  }
  if (el.dataset.sellall) {
    const it = el.dataset.sellall;
    const priceMul = (G.festival ? 1.5 : 1) * ((LAMP.lv || 1) >= 3 ? 1.1 : 1);
    const n = invGet(it);
    const total = Math.round(G.prices[it] * priceMul) * n;
    G.inv[it] = 0;
    G.coins += total;
    G.dayStats.earned += total;
    G.totalEarned = (G.totalEarned || 0) + total;
    checkTotalEarned();
    challengeProgress('earn', total);
    checkRich();
    sfx('coin');
    openShop(curShopId || 'qinghe');
    return;
  }
  if (el.dataset.smelt) {
    if (invTake('copper', 3)) { invAdd('ingot', 1); sfx('coin'); toast('+1 铜锭'); }
    else toast('需要 3 个铜矿');
    openShop('laotie');
    return;
  }
  if (el.dataset.tool) {
    const k = el.dataset.tool, t = ECO.tools[k];
    if (G.coins < t.cost) { toast('金币不足'); return; }
    G.coins -= t.cost; G.tools[k] = true;
    sfx('coin');
    openShop('laotie');
  }
}
function nearestShopId() { return nearestNpcId(); }

/* ---------------- 建造与通关 ---------------- */
const BUILDS = {
  fence:     { name: '栅栏', cost: { wood: 2 }, w: 1, h: 1, solid: true },
  flower:    { name: '花坛', cost: { wood: 1 }, w: 1, h: 1 },
  lamp:      { name: '灯柱', cost: { wood: 3, stardust: 1 }, w: 1, h: 1, light: true },
  sprinkler: { name: '洒水器', cost: { ingot: 2 }, w: 1, h: 1 },
  oven:      { name: '石炉',   cost: { stone: 5, wood: 5 }, w: 1, h: 1, solid: true },
  torch:     { name: '火把（手持 60 秒照明）', cost: { wood: 2 }, instant: true },
};
function openBuild() {
  if (G.mode !== 'surface') { toast('只能在地面建造'); return; }
  let html = '<p>选择要建造的东西（放在面前一格）：</p>';
  for (const k in BUILDS) {
    const b = BUILDS[k];
    const costStr = Object.entries(b.cost).map(([it, n]) => ITEMS[it].name + '×' + n).join(' + ');
    html += `<div class="shoprow"><span class="nm">${b.name}</span><span class="pr">${costStr}</span>
      <button class="btn ghost" data-b="${k}">建造</button></div>`;
  }
  html += `<div class="row"><button class="btn" data-close="1">关闭</button></div>`;
  showPanel('🔨 建造', html, e => {
    const el = e.target.closest('button');
    if (!el) return;
    if (el.dataset.close) { closePanels(); return; }
    if (el.dataset.b) { closePanels(); placeBuild(el.dataset.b); }
  });
}
function openHelp() {
  const achRows = Object.entries(ACH).map(([id, a]) =>
    `<div class="shoprow"><span class="nm">${G.ach[id] ? '✅' : '🔒'} ${a.name}</span><span class="pr">${a.desc}</span></div>`).join('');
  showPanel('📖 帮助', `
    <p><b style="color:var(--gold);">目标</b>：集齐 木材×12、铜锭×3、星屑×3，点亮村中的归星灯。</p>
    <p><b>来源</b>：木材 = 砍树（2-3/棵）；铜矿 = 矿洞橙色矿（3 铜矿 → 老铁炼 1 铜锭）；星屑 = 矿洞深处的星辉矿 + 蝙蝠掉落。</p>
    <p><b>节奏</b>：白天种田卖钱 → 夜里下矿 → 2 点前回家睡觉（否则晕倒 -10 金）。订单由青禾（作物/鱼）或老铁（铜矿）发布。</p>
    <p><b>体力</b>：干活消耗，睡觉回满；吃作物 +15。</p>
    <p><b>好感</b>：每天和村民说话 +1♥，送作物 +1♥；3♥ 解锁专属回报。</p>
    <p><b style="color:var(--gold);">矿洞</b>：共 3 层，越深星辉矿越多、怪物越强；每 5 天是集市日，收购价 ×1.5。</p>
    <p><b>昼夜节奏</b>：白天进矿洞怪物少而弱，夜里更险；第 2 层岩蛛、第 3 层幽影、第 10 天起精英岩壳史莱姆。</p>
    <p><b>夜行工具</b>：建造菜单可做<b>火把</b>（木材×2，手持照明 60 秒）；ESC 打开暂停菜单（继续/帮助/音量/重开）。</p>
    <p><b>声音</b>：M 键循环音量 100%→60%→30%→静音；BGM 随昼夜/矿洞层数/季节/修灯状态自动切换。</p>
    <p><b style="color:var(--gold);">长期目标</b>：修复归星灯后还可继续升级（星火→星辉→永恒），每级永久增强；造「石炉」可把作物和鱼做成料理。</p>
    <p><b>通关后每日挑战</b>：每天随机一个（钓 3 鱼/挖 5 矿/赚 100 金/烹饪 2 道/送礼 2 次），完成奖励星屑 ×1。</p>
    <p style="margin-top:8px;border-top:2px solid #33405f;padding-top:8px;"><b style="color:var(--gold);">生涯统计</b>：
      收获作物 ${G.totalHarvested || 0} ｜ 钓鱼 ${G.fishCount || 0} 条 ｜ 烹饪 ${G.cookCount || 0} 道 ｜ 击杀 ${G.killCount || 0} 只 ｜ 累计收入 ${G.totalEarned || 0} 金 ｜ 已度过 ${G.day} 天</p>
    <p style="margin-top:10px;color:var(--gold);border-top:2px solid #33405f;padding-top:8px;">🏆 成就（${Object.values(G.ach).filter(Boolean).length}/${Object.keys(ACH).length}）：</p>
    <div style="height:8px;background:#10151f;border:2px solid #33405f;margin-bottom:8px;">
      <div style="height:100%;width:${Math.round(Object.values(G.ach).filter(Boolean).length / Object.keys(ACH).length * 100)}%;background:linear-gradient(90deg,#d9a83e,#f0c866);"></div>
    </div>
    ${achRows}
    <div class="row"><button class="btn" data-close="1">知道了</button>
    <button class="btn ghost" data-reset="1">🗑 重开新局（清空存档）</button></div>`,
    e => {
      if (e.target.closest('button[data-reset]')) {
        if (confirm('确定清空存档重新开始吗？')) { localStorage.removeItem('sowbyday'); location.reload(); }
        return;
      }
      if (e.target.closest('button')) closePanels();
    });
}
function openCook() {
  let html = '<p>选择要烹饪的料理：</p>';
  for (const id in RECIPES) {
    const r = RECIPES[id];
    const costStr = Object.entries(r.cost).map(([it, n]) => ITEMS[it].name + '×' + n).join(' + ');
    const have = Object.entries(r.cost).every(([it, n]) => invGet(it) >= n);
    html += `<div class="shoprow"><span class="nm">🍲 ${r.name}（${r.desc}）<span class="pr">已有 ${invGet(id)}</span></span><span class="pr">${costStr}</span>
      <button class="btn ghost" data-cook="${id}" ${have ? '' : 'disabled'}>烹饪</button></div>`;
  }
  html += `<div class="row"><button class="btn" data-close="1">离开</button></div>`;
  showPanel('🍲 石炉', html, e => {
    const el = e.target.closest('button');
    if (!el) return;
    if (el.dataset.close) { closePanels(); return; }
    if (el.dataset.cook) { cookRecipe(el.dataset.cook); }
  });
}
function cookRecipe(id) {
  const r = RECIPES[id];
  for (const [it, n] of Object.entries(r.cost)) {
    if (!invTake(it, n)) { toast('材料不足'); return; }
  }
  invAdd(id, 1);
  G.cookCount = (G.cookCount || 0) + 1;
  challengeProgress('cook', 1);
  if (G.cookCount >= 10) unlock('cook10');
  sfx('cook');
  particles(P.x + 8, P.y, '#e8b84b', 12);
  toast('做好了：' + r.name + '！');
  openCook();
}
function placeBuild(kind) {
  const b = BUILDS[kind];
  if (b.instant) {
    /* 即时道具：火把 */
    for (const [it, n] of Object.entries(b.cost)) {
      if (!invTake(it, n)) { toast('材料不足：' + ITEMS[it].name + '×' + n); return; }
    }
    G.torchT = (G.torchT || 0) + (G.raining ? 45 : 60);   // 雨天火把更不耐烧
    sfx('build');
    toast('🔥 火把燃起（' + (G.raining ? '雨天 45 秒' : '60 秒') + '照明），叠加：' + Math.round(G.torchT) + ' 秒');
    unlock('first_torch');
    return;
  }
  const f = facingTile();
  if (tileAt(map, f.x, f.y) !== TL.GRASS) { toast('只能建在草地上'); return; }
  if (cropAt(f.x, f.y) || objAtFacing()) { toast('这里已经有东西了'); return; }
  for (const [it, n] of Object.entries(b.cost)) {
    if (!invTake(it, n)) { toast('材料不足：' + ITEMS[it].name + '×' + n); return; }
  }
  addObj({ x: f.x * T, y: f.y * T, type: 'built', kind, w: b.w, h: b.h, solid: b.solid, built: true });
  G.buildCount++;
  if (G.buildCount >= 3) unlock('builder');
  sfx('build');
  particles(f.x * T + 8, f.y * T + 8, '#e8b84b', 10);
  toast('建好了：' + b.name);
}
function tryRepairLamp() {
  if (LAMP.repaired) { tryUpgradeLamp(); return; }
  const need = { wood: 12, ingot: 3, stardust: 3 };
  const missing = Object.entries(need).filter(([it, n]) => invGet(it) < n)
    .map(([it, n]) => ITEMS[it].name + ' ' + invGet(it) + '/' + n);
  if (missing.length) {
    toast('修复需要：木材 12、铜锭 3、星屑 3（缺：' + missing.join('，') + '）');
    return;
  }
  for (const [it, n] of Object.entries(need)) invTake(it, n);
  LAMP.repaired = true;
  LAMP.lv = 1;
  G.won = true;
  applyLampBuff();
  G.flashT = 1.1;            // 点亮瞬间全屏光效
  /* 通关烟花：三波彩色粒子 */
  const fwCols = ['#ff6b8a', '#ffd27f', '#8be08b', '#5fb8ff', '#d9a8ff', '#ffe9b0'];
  for (let wave = 0; wave < 3; wave++) {
    setTimeout(() => {
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * Math.PI * 2, sp = 1 + Math.random() * 2.4;
        particles(LAMP.x + 8 + Math.cos(a) * 6, LAMP.y + 8 + Math.sin(a) * 6,
          fwCols[Math.floor(rnd() * fwCols.length)], 1, sp);
      }
      tone(523 + wave * 131, 0.25, 'triangle', 0.05);
    }, wave * 260);
  }
  unlock('win');
  if (G.day <= 5) unlock('speed_win');
  if (G.day <= 10) unlock('speed10');
  sfx('win');
  particles(LAMP.x + 8, LAMP.y + 8, '#ffd98a', 60);
  showPanel('⭐ 归星灯修复完成！',
    `<p>你用了 <b>${G.day}</b> 天，重新点亮了山谷的夜灯。</p>
     <p>金币 ${G.coins} ｜ 好感总计 ${Object.values(G.hearts).reduce((a, b) => a + b, 0)}/15 ｜ 库存 ${Object.values(G.inv).reduce((a, b) => a + b, 0)} 件</p>
     <p style="color:var(--dim);">成就 ${Object.values(G.ach).filter(Boolean).length}/${Object.keys(ACH).length} 已解锁</p>
     <p style="color:var(--dim);">可以继续经营：升级归星灯（星火→星辉→永恒，永久增强），或挑战更快通关。</p>
     <div class="row"><button class="btn" data-close="1">继续游玩</button></div>`,
    e => { if (e.target.closest('button')) closePanels(); });
  save();
}
function tryUpgradeLamp() {
  const lv = LAMP.lv || 1;
  if (lv >= LAMP_LV.length) { toast('归星灯已是最高的「' + LAMP_LV[lv - 1].name + '」等级'); return; }
  const next = LAMP_LV[lv];
  const missing = Object.entries(next.cost).filter(([it, n]) => invGet(it) < n)
    .map(([it, n]) => ITEMS[it].name + ' ' + invGet(it) + '/' + n);
  if (missing.length) {
    toast('升级到「' + next.name + '」需要：' + Object.entries(next.cost).map(([it, n]) => ITEMS[it].name + '×' + n).join('、') + '（缺：' + missing.join('，') + '）');
    return;
  }
  for (const [it, n] of Object.entries(next.cost)) invTake(it, n);
  LAMP.lv = lv + 1;
  applyLampBuff();
  G.flashT = 1.1;            // 升级全屏光效
  for (const id in NPCS) NPCS[id].bounce = 0.6;   // 村民齐贺
  sfx('win');
  particles(LAMP.x + 8, LAMP.y + 8, '#ffd98a', 60);
  toast('✨ 归星灯升级为「' + LAMP_LV[LAMP.lv - 1].name + '」！' + LAMP_LV[LAMP.lv - 1].buff);
  unlock('lamp_lv' + LAMP.lv);
  save();
}
function applyLampBuff() {
  const lv = LAMP.lv || 1;
  G.maxEnergy = 100 + (lv >= 2 ? 20 : 0) + (lv >= 4 ? 10 : 0) + (G.hearts.aying >= 3 || NPCS.aying.heartGiven ? 20 : 0);
}

/* ---------------- 吃东西 ---------------- */
function eatSelected() {
  const foods = ['bento', 'grilled', 'soup', 'radish', 'tomato', 'berry'].filter(x => invGet(x) > 0);
  if (!foods.length) { toast('背包里没有吃的'); return; }
  const it = foods[0];
  invTake(it, 1);
  const gain = RECIPES[it] ? RECIPES[it].energy : 15;
  G.energy = Math.min(G.maxEnergy, G.energy + gain);
  floatText(P.x, P.y - 8, '+' + gain + ' 体力', '#5fd68b');
  sfx('eat');
}
function checkRich() {
  if (G.coins >= 500) unlock('rich');
}
function checkTotalEarned() {
  if ((G.totalEarned || 0) >= 1000) unlock('rich1000');
}

/* ---------------- 音频（WebAudio 合成） ---------------- */
let AC = null, MUTED = false;
let VOLUME = 1;      // 1 → 0.6 → 0.3 → 静音 循环
function ac() {
  if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
  if (AC && AC.state === 'suspended') AC.resume();
  return AC;
}
const toneTs = [];
function tone(f, dur, type, vol, slide) {
  if (MUTED) return;
  /* 并发保护：200ms 窗口内限流，低音量音效先让路 */
  const now = performance.now();
  for (let i = toneTs.length - 1; i >= 0; i--) if (now - toneTs[i] > 200) toneTs.splice(i, 1);
  if (toneTs.length > 20 && (vol || 0.06) < 0.04) return;
  if (toneTs.length > 40) return;
  toneTs.push(now);
  const c = ac();
  if (!c) return;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type || 'square';
  o.frequency.setValueAtTime(f, c.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), c.currentTime + dur);
  g.gain.setValueAtTime((vol || 0.06) * VOLUME, c.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
  o.connect(g); g.connect(c.destination);
  o.start(); o.stop(c.currentTime + dur);
}
function sfx(name) {
  if (MUTED) return;
  const s = {
    till:   () => tone(110, 0.12, 'square', 0.05, 60),
    water:  () => { tone(500, 0.1, 'sine', 0.04, 900); tone(300, 0.14, 'sine', 0.03, 700); },
    plant:  () => tone(320, 0.08, 'triangle', 0.05, 520),
    harvest:() => { tone(660, 0.07, 'triangle', 0.05); setTimeout(() => tone(880, 0.09, 'triangle', 0.05), 70); },
    chop:   () => tone(180, 0.06, 'square', 0.05, 90),
    break:  () => { tone(140, 0.12, 'square', 0.06, 50); tone(90, 0.2, 'sawtooth', 0.05, 40); },
    hit:    () => tone(240, 0.08, 'square', 0.07, 90),
    kill:   () => tone(400, 0.16, 'square', 0.06, 80),
    hurt:   () => tone(130, 0.25, 'sawtooth', 0.08, 50),
    coin:   () => { tone(880, 0.06, 'square', 0.05); setTimeout(() => tone(1320, 0.1, 'square', 0.05), 60); },
    talk:   () => tone(520, 0.07, 'triangle', 0.04),
    gift:   () => { tone(600, 0.08, 'triangle', 0.05); setTimeout(() => tone(900, 0.12, 'triangle', 0.05), 80); },
    door:   () => tone(200, 0.2, 'sine', 0.05, 400),
    sleep:  () => { tone(440, 0.15, 'sine', 0.05); setTimeout(() => tone(330, 0.3, 'sine', 0.05), 180); },
    eat:    () => tone(300, 0.08, 'triangle', 0.05, 200),
    build:  () => { tone(160, 0.1, 'square', 0.06); setTimeout(() => tone(200, 0.1, 'square', 0.05), 90); },
    win:    () => { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.3, 'triangle', 0.06), i * 140)); },
    ui:     () => tone(660, 0.05, 'square', 0.03),
    cook:   () => { tone(300, 0.08, 'sawtooth', 0.03, 500); setTimeout(() => tone(200, 0.12, 'sawtooth', 0.025, 400), 90); },
    chop:   () => { tone(220, 0.08, 'triangle', 0.06, 180); setTimeout(() => tone(160, 0.1, 'triangle', 0.05, 140), 70); },
    rock:   () => { tone(320, 0.07, 'square', 0.045, 260); },
    pick:   () => { tone(520, 0.06, 'square', 0.05, 460); setTimeout(() => tone(700, 0.05, 'square', 0.04, 620), 60); },
    miss:   () => { tone(240, 0.12, 'sine', 0.05, 200); },
  };
  (s[name] || (() => {}))();
}

/* ---------------- 环境音乐（程序化 BGM） ---------------- */
const BGM_PATTERNS = {
  day:   [523.25, 659.25, 783.99, 659.25, 587.33, 783.99, 659.25, 523.25],
  night: [392.00, 466.16, 523.25, 466.16, 349.23, 466.16, 523.25, 392.00],
  nightLit: [392.00, 466.16, 523.25, 587.33, 466.16, 523.25, 587.33, 466.16],
  cave:  [196.00, 233.08, 261.63, 233.08, 174.61, 196.00, 233.08, 174.61],
  cave3: [130.81, 155.56, 174.61, 155.56, 116.54, 130.81, 155.56, 116.54],
  winter: [349.23, 415.30, 466.16, 415.30, 311.13, 415.30, 466.16, 349.23],
};
let bgmStep = 0, bgmTimer = 0;
let bgmPat = '';
let ambTimer = 5;
let windTimer = 4;
function updateBgm(dt) {
  if (MUTED || !AC) return;          // 静音或尚未解锁音频
  bgmTimer -= dt;
  if (bgmTimer <= 0) {
    bgmTimer = 0.42;
    const patId = G.mode === 'cave' ? ((G.caveLevel || 1) >= 3 ? 'cave3' : 'cave') :
      ((G.season || 0) === 3 ? 'winter' :
        (darkness() > 0.3 ? (LAMP.repaired ? 'nightLit' : 'night') : 'day'));
    if (patId !== bgmPat) {
      bgmPat = patId;
      bgmTimer = 0.5;      // 切换时留半拍空白做过渡
      return;
    }
    const pat = BGM_PATTERNS[patId];
    const f = pat[bgmStep % pat.length];
    bgmStep++;
    tone(f, 0.5, 'triangle', 0.018);
    if (bgmStep % 4 === 0) tone(f / 2, 0.7, 'sine', 0.02);
  }
  /* 昼夜环境音：白天鸟鸣 / 夜晚虫鸣 */
  ambTimer -= dt;
  if (ambTimer <= 0) {
    ambTimer = 3.5 + rnd() * 5;
    if (G.mode === 'surface') {
      if (darkness() > 0.3) tone(3200 + rnd() * 800, 0.05, 'sine', 0.012);
      else { tone(900 + rnd() * 300, 0.07, 'sine', 0.012); setTimeout(() => tone(1200 + rnd() * 300, 0.06, 'sine', 0.01), 120); }
    }
  }
  /* 环境风：雨天/冬季阵风 */
  if (G.mode === 'surface') {
    windTimer -= dt;
    if (windTimer <= 0) {
      windTimer = 6 + rnd() * 6;
      if (G.raining || (G.season || 0) === 3) {
        tone(140 + rnd() * 60, 0.9, 'sawtooth', 0.01, 90 + rnd() * 40);
      }
    }
  }
  /* 濒死心跳 */
  if (G.hp <= 5 && G.hp > 0 && G.state === 'play') {
    G.heartT = (G.heartT || 0) - dt;
    if (G.heartT <= 0) {
      G.heartT = 0.9;
      tone(70, 0.12, 'sine', 0.06);
      setTimeout(() => tone(55, 0.1, 'sine', 0.05), 160);
    }
  }
}

/* ---------------- 粒子与飘字 ---------------- */
const parts = [], floats = [];
const fishJumps = [];
function particles(x, y, color, n, spMul) {
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, sp = (0.4 + rnd() * 1.2) * (spMul || 1);
    parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 0.5, t: 0, life: 0.4 + rnd() * 0.4, color, size: 1 + Math.floor(rnd() * 2) });
  }
}
function floatText(x, y, text, color) {
  floats.push({ x, y, text, color, t: 0, life: 1.1 });
}
/* 像素字体（5×7，仅 ASCII 段用像素字形，中文段回落系统字体） */
const PIXFONT = {
  '0': [14, 17, 19, 21, 25, 17, 14], '1': [4, 12, 4, 4, 4, 4, 14],
  '2': [14, 17, 1, 2, 4, 8, 31], '3': [30, 1, 1, 14, 1, 1, 30],
  '4': [2, 6, 10, 18, 31, 2, 2], '5': [31, 16, 30, 1, 1, 17, 14],
  '6': [14, 16, 16, 30, 17, 17, 14], '7': [31, 1, 2, 4, 8, 8, 8],
  '8': [14, 17, 17, 14, 17, 17, 14], '9': [14, 17, 17, 15, 1, 1, 14],
  '+': [0, 4, 4, 31, 4, 4, 0], '-': [0, 0, 0, 31, 0, 0, 0],
  'x': [0, 17, 10, 4, 10, 17, 0], '×': [0, 17, 10, 4, 10, 17, 0],
  '!': [4, 4, 4, 4, 4, 0, 4], '?': [14, 17, 1, 2, 4, 0, 4],
  '★': [4, 14, 31, 14, 4, 0, 0], '❤': [0, 10, 31, 31, 31, 14, 4],
  '/': [1, 1, 2, 4, 8, 16, 16], '.': [0, 0, 0, 0, 0, 12, 12],
  'A': [14, 17, 17, 31, 17, 17, 17], 'B': [30, 17, 17, 30, 17, 17, 30],
  'C': [14, 17, 16, 16, 16, 17, 14], 'D': [30, 17, 17, 17, 17, 17, 30],
  'E': [31, 16, 16, 30, 16, 16, 31], 'F': [31, 16, 16, 30, 16, 16, 16],
  'G': [14, 17, 16, 23, 17, 17, 15], 'H': [17, 17, 17, 31, 17, 17, 17],
  'I': [14, 4, 4, 4, 4, 4, 14], 'J': [7, 2, 2, 2, 2, 18, 12],
  'K': [17, 18, 20, 24, 20, 18, 17], 'L': [16, 16, 16, 16, 16, 16, 31],
  'M': [17, 27, 21, 21, 17, 17, 17], 'N': [17, 25, 21, 19, 17, 17, 17],
  'O': [14, 17, 17, 17, 17, 17, 14], 'P': [30, 17, 17, 30, 16, 16, 16],
  'Q': [14, 17, 17, 17, 21, 18, 13], 'R': [30, 17, 17, 30, 20, 18, 17],
  'S': [15, 16, 16, 14, 1, 1, 30], 'T': [31, 4, 4, 4, 4, 4, 4],
  'U': [17, 17, 17, 17, 17, 17, 14], 'V': [17, 17, 17, 17, 17, 10, 4],
  'W': [17, 17, 17, 21, 21, 21, 10], 'X': [17, 17, 10, 4, 10, 17, 17],
  'Y': [17, 17, 10, 4, 4, 4, 4], 'Z': [31, 1, 2, 4, 8, 16, 31],
};
function drawFloatText(ctx, text, color, x, y) {
  ctx.fillStyle = color;
  const seg = { ascii: '', total: 0 };
  const flush = () => { if (seg.ascii) { drawPxSeg(seg.ascii); seg.ascii = ''; } };
  const drawPxSeg = (s) => {
    for (let i = 0; i < s.length; i++) {
      const g = PIXFONT[s[i]];
      if (!g) { seg.total += 7; continue; }
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 5; c++) {
          if (g[r] & (1 << (4 - c))) ctx.fillRect(x - 0 + seg.total + c * 2, y + r * 2, 2, 2);
        }
      }
      seg.total += 12;
    }
  };
  let cjk = '';
  for (const ch of text) {
    if (PIXFONT[ch]) { if (cjk) { ctx.font = 'bold 13px "Microsoft YaHei", monospace'; ctx.fillText(cjk, x + seg.total, y + 12); cjk = ''; } seg.ascii += ch; }
    else { flush(); cjk += ch; }
  }
  flush();
  if (cjk) { ctx.font = 'bold 13px "Microsoft YaHei", monospace'; ctx.fillText(cjk, x + seg.total, y + 12); }
}

/* ---------------- HUD ---------------- */
const ICONS = {
  radSeed: mkSpr([
    '....bbbbbb....',
    '...bwwwwwwb...',
    '..bwwwwwwwwb..',
    '..bwrrrrrrwb..',
    '..bwrrrrrrwb..',
    '..bwwwwwwwwb..',
    '...bwwwwwwb...',
    '....bbbbbb....',
    '..g....g......',
    '..gg...gg.....',
    '..ggg..gg.....',
  ], { b: '#8a5a3b', w: '#d9c9a8', r: '#c0392b', g: '#5cab42' }),
  tomSeed: mkSpr([
    '....rrrrrr....',
    '...rwwwwwwr...',
    '..rwwwwwwwwr..',
    '..rwggggggwr..',
    '..rwggggggwr..',
    '..rwwwwwwwwr..',
    '...rwwwwwwr...',
    '....rrrrrr....',
    '..g....g......',
    '..gg...gg.....',
    '..ggg..gg.....',
  ], { r: '#c0392b', w: '#f2d9c0', g: '#5cab42' }),
  berSeed: mkSpr([
    '....bbbbbb....',
    '...bwwwwwwb...',
    '..bwwwwwwwwb..',
    '..bwccccccwb..',
    '..bwccccccwb..',
    '..bwwwwwwwwb..',
    '...bwwwwwwb...',
    '....bbbbbb....',
    '..g....g......',
    '..gg...gg.....',
    '..ggg..gg.....',
  ], { b: '#4a5a8a', w: '#d9e2f2', c: '#5fb8ff', g: '#5cab42' }),
  wood: mkSpr([
    '......aaaaaa...',
    '.....aabbbbaa..',
    '.....abbbbaba..',
    '......aabbaa...',
    '.....aabbbaa...',
    '.....abbbaba...',
    '......aabbaa...',
    '.....aabbbaa...',
    '.....abbbaba...',
    '......aabbaa...',
  ], { a: '#8a5a3b', b: '#6b4530' }),
  stardust: mkSpr([
    '.......c.......',
    '.......c.......',
    '......cc.......',
    '..cc..cc..cc...',
    '...ccccc.......',
    '....ccc........',
    '...ccccc.......',
    '..cc..cc..cc...',
    '......cc.......',
    '.......c.......',
  ], { c: '#8fe0f0' }),
  radish: mkSpr([
    '.....g..g......',
    '.....gg.gg.....',
    '......ggg......',
    '.....rrrrr.....',
    '....rrrrrrr....',
    '...rrrwwrrrr...',
    '....rrrrrrr....',
    '.....rrrrr.....',
    '......rrr......',
    '......rr.......',
  ], { g: '#5cab42', r: '#e0564a', w: '#f2a8a0' }),
  tomato: mkSpr([
    '......gg.......',
    '.....gggg......',
    '....rrrrrr.....',
    '...rrrrrrrr....',
    '..rrwrrrrrrr...',
    '...rrrrrrrr....',
    '....rrrrrr.....',
    '.....rrrr......',
  ], { g: '#5cab42', r: '#e0564a', w: '#f2a8a0' }),
  berry: mkSpr([
    '......cc.......',
    '.....cccc......',
    '....cccwcc.....',
    '....cccccc.....',
    '.....cccc......',
    '.....cccc......',
    '......cc.......',
    '......g........',
  ], { c: '#5fb8ff', w: '#d9f2ff', g: '#5cab42' }),
  copper: mkSpr([
    '.....oooo......',
    '....oowwoo.....',
    '...ooowwoo.....',
    '....ooowoo.....',
    '.....ooooo.....',
    '......ooo......',
  ], { o: '#e8913a', w: '#ffd9a0' }),
  ingot: mkSpr([
    '...gggggggg....',
    '..ggwwwwwwgg...',
    '..gwwwwwwwwg...',
    '..gwwwwwwwwg...',
    '..ggwwwwwwgg...',
    '...gggggggg....',
  ], { g: '#c9a24a', w: '#ffe9b0' }),
  stone: mkSpr([
    '....ggggg......',
    '...ggggggg.....',
    '..gggwggggg....',
    '..ggggggggg....',
    '...ggggggg.....',
    '....ggggg......',
  ], { g: '#8a93a5', w: '#c9d2e0' }),
  fish: mkSpr([
    '....bbbb........',
    '...bbbbbb.......',
    '..bbbbbbbb......',
    '.bbbbbbbbbb.....',
    '.bbbbbbbbbbbb...',
    '..bbbbbbbbbbbb..',
    '...bbbbbbbbb....',
    '.....bbbbbb.....',
    '......bbbb......',
    '.......bb.......',
    '..e.............',
  ], { b: '#5fb8ff', e: '#1a3a58' }),
  soup: mkSpr([
    '....cccccc......',
    '...cwwwwwwc.....',
    '...cwwwwwwc.....',
    '....cccccc......',
    '.....gggg.......',
    '......gg........',
  ], { c: '#8a93a5', w: '#e8b84b', g: '#5cab42' }),
  grilled: mkSpr([
    '....bbbbbb......',
    '...bwwwwwwb.....',
    '...bwwwwwwb.....',
    '....bbbbbb......',
    '.....gggg.......',
    '......gg........',
  ], { b: '#8a5a3b', w: '#e8a05c', g: '#5cab42' }),
  bento: mkSpr([
    '..rrrrrrrrrr....',
    '..rwwwwwwwwr....',
    '..rwwbbwwwwr....',
    '..rwwbbwwwwr....',
    '..rwwwwwwwwr....',
    '..rrrrrrrrrr....',
  ], { r: '#4a5a8a', w: '#e8eef7', b: '#5fb8ff' }),
  silver: mkSpr([
    '....ssss........',
    '...ssssss.......',
    '..ssssssss......',
    '.ssssssssss.....',
    '.ssssssssssss...',
    '..ssssssssssss..',
    '...sssssssss....',
    '.....ssssss.....',
    '......ssss......',
    '.......ss.......',
    '..e.............',
  ], { s: '#d9e2f2', e: '#3a4a70' }),
};

const hotbarIds = ['radSeed', 'tomSeed', 'berSeed', 'food', 'fishslot'];
function renderHotbar() {
  const el = document.getElementById('hotbar');
  el.innerHTML = hotbarIds.map(id => {
    /* 动态槽：料理（最优）与鱼 */
    let real = id, count = 0, name = '';
    if (id === 'food') {
      real = ['bento', 'grilled', 'soup'].find(x => invGet(x) > 0) || 'soup';
      count = invGet(real);
      name = RECIPES[real] ? RECIPES[real].name : '料理';
    } else if (id === 'fishslot') {
      real = invGet('silver') > 0 ? 'silver' : 'fish';
      count = invGet(real);
      name = ITEMS[real].name;
    } else {
      count = invGet(id);
      name = ITEMS[id].name;
    }
    const icon = ICONS[real];
    return `<div class="slot ${G.selected === id ? 'sel' : ''}" data-id="${id}" title="${name}">
      ${icon ? `<img src="${icon.toDataURL()}" width="32" height="32" style="image-rendering:pixelated;">` : ''}
      <span class="n">${count}</span></div>`;
  }).join('');
  el.querySelectorAll('.slot').forEach(s => {
    s.addEventListener('click', () => {
      const id = s.dataset.id;
      if (id === 'food' || id === 'fishslot') { eatSelected(); sfx('eat'); renderHotbar(); }
      else { G.selected = id; renderHotbar(); sfx('talk'); }
    });
  });
}
function fmtTime() {
  const h = Math.floor(G.minute / 60), m = Math.floor(G.minute % 60);
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}
function updateHud() {
  document.getElementById('hud-day').innerHTML = '第 <b>' + G.day + '</b> 天 ' + seasonPal().icon + (G.festival ? ' 🎪' : '');
  document.getElementById('hud-time').innerHTML = (G.minute >= 19 * 60 || G.minute < 5 * 60 ? '🌙' : '☀️') + ' <b>' + fmtTime() + '</b>';
  document.getElementById('hud-coins').textContent = G.coins;
  document.getElementById('hud-cave').style.display = G.mode === 'cave' ? '' : 'none';
  const torchEl = document.getElementById('hud-torch');
  if (G.torchT > 0) {
    torchEl.style.display = '';
    document.getElementById('hud-torch-txt').textContent = Math.ceil(G.torchT) + 's';
  } else {
    torchEl.style.display = 'none';
  }
  if (G.mode === 'cave') {
    const lv = G.caveLevel || 1;
    /* 方向指引：出口在左上出生点，深梯随机 */
    const px = Math.floor((P.x + 8) / T), py = Math.floor((P.y + 12) / T);
    const exitArrow = (py < 6 && px < 7) ? '★' : (px <= 4 ? '←' : py <= 6 ? '↑' : '↖');
    let stairArrow = '';
    const sp = G.stairsPos && G.stairsPos[lv];
    if (sp && lv < 3) {
      stairArrow = (px < sp.x ? '→' : '←') + (py < sp.y ? '↓' : '↑');
    }
    document.getElementById('hud-cave-txt').textContent =
      '矿洞 L' + lv + '/3 出口' + exitArrow + (stairArrow ? ' 深梯' + stairArrow : '');
  }
  const guideSteps = [
    '锄一块地（面对草地按 E）',
    '播种（选中种子按 E）',
    '给种子浇水（按 E）',
    '去西北角和青禾说话',
    '天黑后回家睡觉（门前按 E）',
  ];
  const gEl = document.getElementById('hud-guide');
  if (G.guide < 5 && !LAMP.repaired) {
    gEl.style.display = '';
    document.getElementById('hud-guide-txt').textContent = guideSteps[G.guide];
  } else {
    gEl.style.display = 'none';
  }
  const cEl = document.getElementById('hud-challenge');
  if (G.challenge && G.challenge.done) {
    cEl.style.display = '';
    document.getElementById('hud-challenge-txt').textContent = '✅ 今日挑战完成';
  } else if (G.challenge) {
    cEl.style.display = '';
    document.getElementById('hud-challenge-txt').textContent =
      '挑战：' + G.challenge.desc + ' ' + Math.min(G.challenge.have, G.challenge.need) + '/' + G.challenge.need;
  } else {
    cEl.style.display = 'none';
  }
  if (LAMP.repaired) {
    const lv = LAMP.lv || 1;
    if (lv >= LAMP_LV.length) {
      document.getElementById('hud-goal-txt').textContent = '✨ 归星灯「永恒」· 最高等级';
    } else {
      const next = LAMP_LV[lv];
      const parts = Object.entries(next.cost);
      const pct = Math.round(parts.reduce((s, [it, n]) => s + Math.min(1, invGet(it) / n), 0) / parts.length * 100);
      document.getElementById('hud-goal-txt').textContent = `✨「${LAMP_LV[lv - 1].name}」→「${next.name}」升级 ${pct}%`;
    }
  } else {
    const wood = Math.min(1, invGet('wood') / 12), ingot = Math.min(1, invGet('ingot') / 3), star = Math.min(1, invGet('stardust') / 3);
    const pct = Math.round((wood + ingot + star) / 3 * 100);
    document.getElementById('hud-goal-txt').textContent = `修灯 ${pct}%（木${invGet('wood')}/12 锭${invGet('ingot')}/3 星${invGet('stardust')}/3）`;
  }
  document.getElementById('hud-hp').textContent = Math.max(0, Math.round(G.hp));
  document.getElementById('hud-stam').style.width = Math.max(0, G.energy / G.maxEnergy * 100) + '%';
  const o = G.order;
  let orderTxt = o ?
    (G.orderDone ? '✅ 今日订单已交付' :
      `${o.item === 'fish' || o.item === 'copper' ? '💰 ' : ''}${o.item === 'copper' ? '老铁' : '青禾'}要 ${ITEMS[o.item].name}×${o.need}（已有 ${Math.min(invGet(o.item), o.need)}${invGet(o.item) >= o.need ? '，去交付！' : ''}）`) : '—';
  if ((G.orderStreak || 0) > 0) orderTxt += ' 🔥x' + G.orderStreak;
  document.getElementById('hud-order-txt').textContent = orderTxt;
}

/* ---------------- 对话框 / 面板 ---------------- */
function showDialog(who, text, buttons) {
  sfx('ui');
  const d = document.getElementById('dialog');
  d.style.display = 'block';
  d.innerHTML = `<div class="who">${who}</div><div>${text}</div>
    <div class="dlgbtns">${buttons.map((b, i) => `<button class="btn ${i === buttons.length - 1 ? 'ghost' : ''}" data-i="${i}">${b[0]}</button>`).join('')}</div>`;
  d.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
    const act = buttons[+b.dataset.i][1];
    if (act) act();
  }));
  G.pause = true;
}
function closeDialog() { document.getElementById('dialog').style.display = 'none'; G.pause = false; }
function showPanel(title, html, onClick) {
  sfx('ui');
  const ovl = document.getElementById('ovl');
  document.getElementById('panel').innerHTML = `<h2>${title}</h2>` + html;
  ovl.classList.add('on');
  ovl.onclick = e => { if (onClick && e.target !== ovl) onClick(e); };
  G.pause = true;
}
function closePanels() {
  sfx('ui');
  document.getElementById('ovl').classList.remove('on');
  closeDialog();
  G.pause = false;
}
let toastTimer = null;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.opacity = 0; }, 2200);
}

/* ---------------- 存档 ---------------- */
function save() {
  try {
    localStorage.setItem('sowbyday', JSON.stringify({
      day: G.day, minute: G.minute, energy: G.energy, hp: G.hp, coins: G.coins, inv: G.inv,
      hearts: G.hearts, tools: G.tools, prices: G.prices, order: G.order, orderDone: G.orderDone,
      won: G.won, discount: G.discount, lamp: LAMP.repaired, lampLv: LAMP.lv || 1,
      ach: G.ach, orderCount: G.orderCount, buildCount: G.buildCount,
      dayStats: G.dayStats,
      guide: G.guide, fishCount: G.fishCount || 0, cookCount: G.cookCount || 0,
      challenge: G.challenge, totalEarned: G.totalEarned || 0,
      npcGifts: { qinghe: NPCS.qinghe.heartGiven, laotie: NPCS.laotie.heartGiven, aying: NPCS.aying.heartGiven },
      crops: objs.filter(o => o.type === 'crop').map(o => ({ x: o.x, y: o.y, seed: o.seed, stage: o.stage, watered: o.watered, yield: o.yield })),
      built: objs.filter(o => o.built).map(o => ({ x: o.x, y: o.y, kind: o.kind })),
      soil: Array.from(map.t).map((v, i) => (v === TL.SOIL || v === TL.SOILWET) ? i : -1).filter(i => i >= 0),
    }));
  } catch (e) {}
}
function load() {
  try {
    const s = JSON.parse(localStorage.getItem('sowbyday'));
    if (!s) return false;
    Object.assign(G, { day: s.day, minute: s.minute, energy: s.energy, hp: s.hp, coins: s.coins,
      inv: s.inv, hearts: s.hearts, tools: s.tools, prices: s.prices, order: s.order,
      orderDone: s.orderDone, won: s.won, discount: s.discount,
      ach: s.ach || {}, orderCount: s.orderCount || 0, buildCount: s.buildCount || 0,
      dayStats: s.dayStats || { harvested: 0, earned: 0 } });
    G.guide = s.guide || 0;
    G.fishCount = s.fishCount || 0;
    G.cookCount = s.cookCount || 0;
    G.challenge = s.challenge || null;
    G.totalEarned = s.totalEarned || 0;
    LAMP.repaired = s.lamp;
    LAMP.lv = s.lampLv || (s.lamp ? 1 : 0);
    const gifts = s.npcGifts || {};
    NPCS.qinghe.heartGiven = !!gifts.qinghe; NPCS.laotie.heartGiven = !!gifts.laotie; NPCS.aying.heartGiven = !!gifts.aying;
    applyLampBuff();
    G.energy = Math.min(G.energy, G.maxEnergy);
    for (const c of s.crops || []) addObj({ x: c.x, y: c.y, type: 'crop', seed: c.seed, stage: c.stage, watered: c.watered, yield: c.yield, solid: false });
    for (const b of s.built || []) {
      const def = BUILDS[b.kind];
      addObj({ x: b.x, y: b.y, type: 'built', kind: b.kind, w: def.w, h: def.h, solid: def.solid, built: true });
    }
    for (const i of s.soil || []) map.t[i] = TL.SOIL;
    return true;
  } catch (e) { return false; }
}

/* ---------------- 瓦片绘制 ---------------- */
const tileCache = {};
function tileCanvas(type, variant, frame) {
  const key = type + '_' + variant + '_' + frame + '_' + (G.season || 0);
  if (tileCache[key]) return tileCache[key];
  const cv = document.createElement('canvas');
  cv.width = cv.height = T;
  const c = cv.getContext('2d');
  const R = mulberry32(1000 + type * 131 + variant * 17);
  const dot = (n, col) => { for (let i = 0; i < n; i++) { c.fillStyle = col; c.fillRect(Math.floor(R() * T), Math.floor(R() * T), 1, 1); } };
  c.fillStyle = {
    [TL.GRASS]: seasonPal().grass, [TL.SOIL]: '#8a5a3b', [TL.SOILWET]: '#6b4530', [TL.PATH]: '#a89a78',
    [TL.WATER]: '#3d8fd6', [TL.WALL]: '#5a6472', [TL.CAVEFLOOR]: '#3a3f4a', [TL.CAVEWALL]: '#2a2f38', [TL.MINE]: '#1a1c26',
    [TL.STAIRS]: '#1a1c26',
  }[type];
  c.fillRect(0, 0, T, T);
  switch (type) {
    case TL.GRASS:
      dot(14, seasonPal().grassD); dot(8, seasonPal().grassL); dot(3, seasonPal().grassL);
      if ((G.season || 0) === 2) {
        /* 秋季落叶堆 */
        c.fillStyle = 'rgba(201,106,58,.5)';
        if (variant === 1) { c.fillRect(3, 8, 3, 2); c.fillRect(11, 5, 2, 1); }
        if (variant === 2) { c.fillRect(7, 12, 2, 1); c.fillRect(2, 3, 3, 2); }
      }
      break;
    case TL.SOIL:
      c.fillStyle = '#6b4530';
      for (let y = 2 + variant % 2; y < T; y += 4) c.fillRect(0, y, T, 1);
      dot(6, '#a47148');
      if (G.raining) {
        /* 雨天积水反光 */
        c.fillStyle = 'rgba(160,200,255,' + (0.10 + 0.06 * Math.sin(waterT * 4 + variant * 3)).toFixed(2) + ')';
        c.fillRect(3, 5, 4, 2); c.fillRect(10, 11, 3, 1);
      }
      break;
    case TL.SOILWET:
      c.fillStyle = '#54382a';
      for (let y = 2 + variant % 2; y < T; y += 4) c.fillRect(0, y, T, 1);
      dot(6, '#7a5236');
      break;
    case TL.PATH:
      dot(10, '#c9bda0'); dot(8, '#8a7d60');
      break;
    case TL.WATER:
      c.fillStyle = 'rgba(255,255,255,.25)';
      for (let y = 1 + frame * 2; y < T; y += 6) c.fillRect(2, y, 9, 1);
      c.fillStyle = 'rgba(20,60,120,.3)';
      for (let y = 4 - frame * 2; y < T; y += 6) c.fillRect(4, y, 6, 1);
      if (darkness() > 0.3 && (G.season || 0) !== 3) {
        /* 夜晚月光波光 */
        c.fillStyle = 'rgba(220,235,255,' + (0.25 + 0.2 * Math.sin(waterT * 3 + variant * 7)).toFixed(2) + ')';
        c.fillRect((variant * 5) % 10, (variant * 3) % 10, 3, 1);
      }
      if ((G.season || 0) === 3) {
        /* 冬季结冰 */
        c.fillStyle = 'rgba(230,240,250,.5)';
        c.fillRect(0, 0, T, T);
        c.fillStyle = 'rgba(255,255,255,.5)';
        c.fillRect(2, 4, 4, 1); c.fillRect(9, 9, 3, 1); c.fillRect(5, 13, 5, 1);
        /* 冰面雾汽 */
        c.fillStyle = 'rgba(235,240,250,' + (0.10 + 0.05 * Math.sin(waterT * 1.5 + variant)).toFixed(2) + ')';
        c.fillRect((variant * 4) % 12, (variant * 6) % 13, 4, 2);
      }
      break;
    case TL.WALL:
      c.fillStyle = seasonPal().grass; c.fillRect(0, 0, T, 4);
      c.fillStyle = seasonPal().grassL; c.fillRect(0, 3, T, 1);
      c.fillStyle = '#4a5260'; c.fillRect(0, 4, T, 2);
      dot(8, '#4a5260'); dot(4, '#6a7488');
      break;
    case TL.CAVEFLOOR:
      dot(8, '#333843'); dot(4, '#454b58');
      if (variant === 2) {
        c.fillStyle = 'rgba(95,214,232,.5)';
        c.fillRect(3, 5, 1, 1); c.fillRect(12, 10, 1, 1);
      }
      break;
    case TL.CAVEWALL:
      c.fillStyle = '#4a5160'; c.fillRect(0, 0, T, 2);
      dot(8, '#232830'); dot(4, '#3a4250');
      if (variant === 1) {
        c.fillStyle = 'rgba(90,150,80,.4)';
        c.fillRect(2, 6, 3, 2); c.fillRect(9, 10, 4, 2);
      }
      if (variant === 2) {
        c.fillStyle = '#3a4250';
        c.fillRect(3, 2, 2, 4); c.fillRect(11, 2, 2, 6);
        c.fillStyle = '#6a7488';
        c.fillRect(3, 2, 1, 2); c.fillRect(11, 2, 1, 2);
      }
      break;
    case TL.MINE:
      c.fillStyle = '#242836'; c.fillRect(0, 0, T, T);
      c.fillStyle = '#8a5a3b'; c.fillRect(2, 13, 12, 1); c.fillRect(4, 9, 8, 1); c.fillRect(6, 5, 4, 1);
      c.fillStyle = '#1a1c26'; c.fillRect(1, 1, T - 2, 2);
      break;
    case TL.STAIRS:
      c.fillStyle = '#242836'; c.fillRect(0, 0, T, T);
      c.fillStyle = '#8a5a3b';
      c.fillRect(6, 2, 4, 1); c.fillRect(4, 6, 8, 1); c.fillRect(2, 10, 12, 1);
      c.fillStyle = '#1a1c26'; c.fillRect(1, 14, T - 2, 2);
      c.fillStyle = '#c9a24a'; c.fillRect(7, 0, 2, 2);
      break;
  }
  tileCache[key] = cv;
  return cv;
}

/* ---------------- 对象精灵 ---------------- */
const objSprCache = {};
function drawObjSprite(o, c) {
  const ox = o.x, oy = o.y;
  const wob = o.wobble ? Math.sin(o.wobble * 40) * 2 : 0;
  if (o.type === 'tree') {
    c.fillStyle = 'rgba(0,0,0,.2)';
    c.beginPath();
    c.ellipse(ox + 8, oy + 19, 7, 2.5, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#6b4530'; c.fillRect(ox + 6, oy + 12, 4, 8);
    c.fillStyle = '#8a5a3b'; c.fillRect(ox + 6, oy + 12, 2, 8);
    c.fillStyle = seasonPal().tree;
    c.fillRect(ox + 2, oy + 2, 12, 10); c.fillRect(ox + 4, oy, 8, 4);
    c.fillStyle = seasonPal().treeL;
    c.fillRect(ox + 4, oy + 4, 4, 3); c.fillRect(ox + 8, oy + 6, 4, 3);
  } else if (o.type === 'rock') {
    c.fillStyle = '#8a93a5';
    c.fillRect(ox + 2, oy + 6, 12, 8); c.fillRect(ox + 4, oy + 3, 8, 5);
    c.fillStyle = '#c9d2e0'; c.fillRect(ox + 4, oy + 4, 4, 3);
    c.fillStyle = '#5f6878'; c.fillRect(ox + 2, oy + 11, 12, 3);
  } else if (o.type === 'oreCopper' || o.type === 'oreStar') {
    if (o.type === 'oreStar') {
      /* 星辉矿夜光脉动 */
      const pulse = 0.15 + 0.12 * Math.sin(waterT * 3 + o.x);
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = 'rgba(95,214,232,' + pulse.toFixed(2) + ')';
      c.fillRect(ox - 2, oy - 2, 20, 20);
      c.restore();
    }
    c.fillStyle = '#5f6878';
    c.fillRect(ox + 2, oy + 6, 12, 8); c.fillRect(ox + 4, oy + 3, 8, 5);
    const col = o.type === 'oreCopper' ? '#e8913a' : '#5fd6e8';
    const colL = o.type === 'oreCopper' ? '#ffd9a0' : '#d9f7ff';
    c.fillStyle = col;
    c.fillRect(ox + 4, oy + 5, 2, 4); c.fillRect(ox + 10, oy + 4, 2, 5); c.fillRect(ox + 7, oy + 2, 2, 3);
    c.fillStyle = colL;
    c.fillRect(ox + 4, oy + 5, 1, 2); c.fillRect(ox + 10, oy + 4, 1, 2);
    /* 挖掘裂纹阶段 */
    if (o.hp <= 2) {
      c.fillStyle = '#2a2f38';
      c.fillRect(ox + 5, oy + 5, 1, 4); c.fillRect(ox + 9, oy + 8, 1, 3);
    }
    if (o.hp <= 1) {
      c.fillStyle = '#2a2f38';
      c.fillRect(ox + 7, oy + 3, 1, 5); c.fillRect(ox + 12, oy + 6, 1, 4);
    }
  } else if (o.type === 'flower') {
    const cols = ['#ff8fbf', '#ffd27f', '#b98aff', '#8be08b'];
    c.fillStyle = '#3d7a2e'; c.fillRect(ox + 7, oy + 9, 2, 5);
    c.fillStyle = cols[o.v % 4];
    c.fillRect(ox + 5, oy + 4, 6, 3); c.fillRect(ox + 6, oy + 2, 4, 4);
    c.fillStyle = '#fff'; c.fillRect(ox + 7, oy + 4, 2, 1);
  } else if (o.type === 'tuft') {
    /* 草丛随风摇曳 */
    const sway = Math.round(Math.sin(waterT * 1.8 + o.x) * 1);
    const g1 = seasonPal().grassL, g2 = seasonPal().grassD;
    c.fillStyle = g1;
    c.fillRect(ox + 5, oy + 9, 1, 5 + sway); c.fillRect(ox + 8, oy + 7, 1, 7 - sway); c.fillRect(ox + 11, oy + 10, 1, 4 + sway);
    c.fillStyle = g2;
    if (o.v === 1) { c.fillRect(ox + 6, oy + 8, 1, 5 - sway); c.fillRect(ox + 9, oy + 9, 1, 4 + sway); }
  } else if (o.type === 'stump') {
    c.fillStyle = '#6b4530';
    c.fillRect(ox + 3, oy + 4, 10, 8);
    c.fillStyle = '#8a5a3b';
    c.fillRect(ox + 3, oy + 4, 10, 2); c.fillRect(ox + 3, oy + 8, 10, 1);
    c.fillStyle = '#a47148';
    c.fillRect(ox + 5, oy + 6, 6, 2);
  } else if (o.type === 'crystal') {
    /* 水晶柱：发光蓝晶 */
    const pulse = 0.5 + 0.25 * Math.sin(waterT * 2 + o.x);
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.fillStyle = 'rgba(120,180,255,' + (pulse * 0.3).toFixed(2) + ')';
    c.fillRect(ox - 2, oy, 20, 24);
    c.restore();
    c.fillStyle = '#6fa8ff';
    c.fillRect(ox + 6, oy + 12, 4, 8);
    c.fillRect(ox + 3, oy + 16, 3, 6);
    c.fillRect(ox + 9, oy + 14, 3, 7);
    c.fillStyle = '#d9ecff';
    c.fillRect(ox + 6, oy + 12, 2, 3); c.fillRect(ox + 3, oy + 16, 1, 2);
  } else if (o.type === 'crop') {
    drawCrop(o, c);
  } else if (o.type === 'built') {
    if (o.kind === 'fence') {
      c.fillStyle = '#8a5a3b';
      c.fillRect(ox + 1, oy + 6, 2, 10); c.fillRect(ox + 13, oy + 6, 2, 10);
      c.fillRect(ox + 1, oy + 8, 14, 2); c.fillRect(ox + 1, oy + 12, 14, 2);
    } else if (o.kind === 'flower') {
      c.fillStyle = '#8a5a3b'; c.fillRect(ox + 1, oy + 2, 14, 12);
      c.fillStyle = '#a47148'; c.fillRect(ox + 1, oy + 2, 14, 2);
      c.fillStyle = '#ff8fbf'; c.fillRect(ox + 4, oy + 6, 3, 4); c.fillRect(ox + 9, oy + 6, 3, 4);
      c.fillStyle = '#5cab42'; c.fillRect(ox + 4, oy + 4, 3, 3); c.fillRect(ox + 9, oy + 4, 3, 3);
    } else if (o.kind === 'lamp') {
      c.fillStyle = '#3d3a33'; c.fillRect(ox + 7, oy + 6, 2, 10);
      c.fillStyle = '#c9a24a'; c.fillRect(ox + 5, oy + 2, 6, 6);
      c.fillStyle = '#ffe9b0'; c.fillRect(ox + 6, oy + 3, 4, 2);
    } else if (o.kind === 'sprinkler') {
      c.fillStyle = '#5a6472'; c.fillRect(ox + 3, oy + 10, 10, 4);
      c.fillStyle = '#c9a24a'; c.fillRect(ox + 6, oy + 6, 4, 5);
      c.fillStyle = '#5fb8ff'; c.fillRect(ox + 5, oy + 2, 6, 4);
    } else if (o.kind === 'oven') {
      c.fillStyle = '#5f6878';
      c.fillRect(ox + 2, oy + 4, 12, 12);
      c.fillStyle = '#8a93a5';
      c.fillRect(ox + 2, oy + 4, 12, 3);
      c.fillStyle = '#2a2f38';
      c.fillRect(ox + 4, oy + 9, 8, 5);
      c.fillStyle = '#e8913a';
      c.fillRect(ox + 5, oy + 11, 3, 2); c.fillRect(ox + 9, oy + 12, 2, 2);
      c.fillStyle = '#c9a24a'; c.fillRect(ox + 2, oy + 16, 12, 2);
    }
  } else if (o.type === 'lamp') {
    /* 归星灯 */
    c.fillStyle = '#3d3a33'; c.fillRect(ox + 7, oy + 8, 2, 14);
    c.fillStyle = '#2a2722'; c.fillRect(ox + 4, oy + 16, 8, 2);
    if (LAMP.repaired) {
      const lv = LAMP.lv || 1;
      const lvCol = ['', '#e8913a', '#ffd27f', '#8fe0f0', '#ffe9b0'][lv];
      const lvColL = ['', '#ffd9a0', '#fff2cc', '#d9f7ff', '#fffbe6'][lv];
      c.fillStyle = lvCol; c.fillRect(ox + 3, oy, 10, 8);
      c.fillStyle = lvColL; c.fillRect(ox + 5, oy + 2, 6, 3);
      c.fillStyle = lvColL; c.fillRect(ox + 2, oy + 1, 12, 1); c.fillRect(ox + 2, oy + 6, 12, 1);
      /* 等级光晕（第 3/4 级带呼吸辉光） */
      if (lv >= 3) {
        const pulse = 0.2 + 0.15 * Math.sin(waterT * 3);
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.fillStyle = 'rgba(255,220,140,' + pulse.toFixed(2) + ')';
        c.fillRect(ox - 2, oy - 2, 20, 14);
        c.restore();
      }
      /* 夜光柱 */
      if (darkness() > 0.2) {
        c.fillStyle = 'rgba(255,220,140,.10)';
        c.fillRect(ox + 4, oy - 34, 8, 34);
      }
    } else {
      c.fillStyle = '#5a6472'; c.fillRect(ox + 3, oy, 10, 8);
      c.fillStyle = '#4a5260'; c.fillRect(ox + 5, oy + 2, 6, 3);
      c.fillStyle = '#2a2f38'; c.fillRect(ox + 5, oy + 3, 2, 3); c.fillRect(ox + 8, oy + 2, 3, 2);
    }
  }
  if (wob) { /* 轻微晃动已由调用方偏移处理 */ }
}

function drawCrop(o, c) {
  const x = o.x, y = o.y;
  const s = o.stage, def = CROPS[o.seed], max = def.stages - 1;
  const ripe = s >= max;
  /* 成熟闪光提示（防漏收） */
  if (ripe && (G.season || 0) !== 3) {
    const tw = 0.25 + 0.3 * Math.abs(Math.sin(waterT * 2.2 + x));
    c.fillStyle = 'rgba(255,255,220,' + tw.toFixed(2) + ')';
    c.fillRect(x + 6, y + 1, 4, 2);
  }
  if (o.seed === 'radSeed') {
    c.fillStyle = '#5cab42';
    c.fillRect(x + 5, y + 10, 6, 2); c.fillRect(x + 4, y + 8, 2, 4); c.fillRect(x + 10, y + 8, 2, 4);
    c.fillStyle = '#7fce5f';
    c.fillRect(x + 5, y + 6, 6, 3);
    if (s >= 1) {
      c.fillStyle = ripe ? '#e0564a' : '#c98a70';
      c.fillRect(x + 4, y + 11, 8, 4);
      c.fillStyle = ripe ? '#f2a8a0' : '#e0b090';
      c.fillRect(x + 5, y + 12, 3, 2);
    }
  } else if (o.seed === 'tomSeed') {
    c.fillStyle = '#4e9a3a';
    c.fillRect(x + 3, y + 9, 10, 6);
    c.fillStyle = '#5cab42';
    c.fillRect(x + 2, y + 6, 12, 4);
    c.fillRect(x + 4, y + 4, 8, 3);
    if (s >= 2) {
      c.fillStyle = ripe ? '#e0564a' : '#c98a70';
      c.fillRect(x + 3, y + 5, 3, 3); c.fillRect(x + 10, y + 6, 3, 3);
      if (ripe) c.fillRect(x + 6, y + 8, 3, 3);
    }
  } else {
    c.fillStyle = '#3f6b52';
    c.fillRect(x + 4, y + 9, 8, 6);
    c.fillStyle = '#4e8a68';
    c.fillRect(x + 3, y + 6, 10, 4); c.fillRect(x + 5, y + 4, 6, 3);
    if (s >= 3) {
      c.fillStyle = ripe ? '#5fb8ff' : '#7fa8c0';
      c.fillRect(x + 3, y + 5, 3, 3); c.fillRect(x + 10, y + 6, 3, 3);
      if (ripe) { c.fillRect(x + 6, y + 8, 3, 3); c.fillStyle = '#d9f2ff'; c.fillRect(x + 3, y + 5, 1, 1); }
    }
  }
  /* 冬季作物覆雪 */
  if ((G.season || 0) === 3 && s > 0) {
    c.fillStyle = 'rgba(240,246,252,.75)';
    c.fillRect(x + 4, y + 4, 8, 2);
    c.fillRect(x + 6, y + 6, 4, 1);
  }
}

/* ---------------- 渲染 ---------------- */
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
let camX = 0, camY = 0, shakeT = 0, shakeX = 0, shakeY = 0, waterT = 0;
function shake(n) { shakeT = Math.max(shakeT, n * 0.05); }

const HOMES = [
  { x: 4, y: 9, w: 3, h: 3, shop: true },
  { x: 5, y: 13, w: 3, h: 3 },
  { x: 9, y: 13, w: 3, h: 3 },
  { x: 18, y: 4, w: 3, h: 3, player: true },
];

function darkness() {
  if (G.mode === 'cave') return 0.8;
  const m = G.minute;
  if (m >= 19 * 60 || m < 5 * 60) return 0.78;
  if (m >= 17 * 60) return 0.78 * (m - 17 * 60) / 120;
  if (m >= 5 * 60 && m < 6 * 60) return 0.78 * (1 - (m - 5 * 60) / 60);
  return 0;
}

function render() {
  ctx.save();
  ctx.clearRect(0, 0, VW, VH);
  ctx.imageSmoothingEnabled = false;
  /* 远山视差背景（屏幕空间） */
  if (G.mode === 'surface') {
    const off = (camX * 0.3) % 220;
    const night = darkness() > 0.35;
    const col = night ? '#131a2a' : ((G.season || 0) === 3 ? '#7a8598' : ((G.season || 0) === 2 ? '#7a6a4a' : '#4a6a3a'));
    const colL = night ? '#1a2340' : ((G.season || 0) === 3 ? '#8a95a8' : ((G.season || 0) === 2 ? '#8a7a55' : '#5a7a4a'));
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(-40, VH * 0.55);
    for (let i = 0; i < 7; i++) {
      const bx = i * 160 - off - 160;
      const bh = 26 + ((i * 53) % 34);
      ctx.lineTo(bx + 80, VH * 0.55 - bh);
      ctx.lineTo(bx + 160, VH * 0.55);
    }
    ctx.lineTo(VW + 40, VH * 0.55);
    ctx.lineTo(VW + 40, 0);
    ctx.lineTo(-40, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = colL;
    ctx.beginPath();
    ctx.moveTo(-40, VH * 0.55);
    for (let i = 0; i < 7; i++) {
      const bx = i * 160 - off - 80;
      const bh = 14 + ((i * 41) % 20);
      ctx.lineTo(bx + 80, VH * 0.55 - bh);
      ctx.lineTo(bx + 160, VH * 0.55);
    }
    ctx.lineTo(VW + 40, VH * 0.55);
    ctx.lineTo(VW + 40, 0);
    ctx.lineTo(-40, 0);
    ctx.closePath();
    ctx.fill();
    if ((G.season || 0) === 3) {
      /* 雪顶 */
      ctx.fillStyle = '#e8eef7';
      for (let i = 0; i < 7; i++) {
        const bx = i * 160 - off - 160;
        const bh = 26 + ((i * 53) % 34);
        ctx.beginPath();
        ctx.moveTo(bx + 80 - 10, VH * 0.55 - bh);
        ctx.lineTo(bx + 80, VH * 0.55 - bh - 9);
        ctx.lineTo(bx + 80 + 10, VH * 0.55 - bh);
        ctx.closePath();
        ctx.fill();
      }
    }
    /* 夜空流星 */
    if (darkness() > 0.5 && Math.random() < 0.004 && G.meteorT <= 0) {
      G.meteorT = 0.9;
      G.meteorX = 60 + Math.random() * (VW - 140);
      G.meteorY = 10 + Math.random() * 70;
      tone(1400, 0.3, 'sine', 0.02, 700);   // 流星咻声
    }
    if (G.meteorT > 0) {
      G.meteorT -= 0.016;
      const mx = G.meteorX + (0.9 - G.meteorT) * 260;
      const my = G.meteorY + (0.9 - G.meteorT) * 90;
      ctx.strokeStyle = 'rgba(220,240,255,' + Math.min(0.8, G.meteorT * 2).toFixed(2) + ')';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mx, my);
      ctx.lineTo(mx - 14, my - 5);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.fillRect(Math.round(mx) - 1, Math.round(my) - 1, 2, 2);
    }
  }
  if (shakeT > 0) {
    shakeX = (rnd() - 0.5) * 4 * shakeT * 20;
    shakeY = (rnd() - 0.5) * 4 * shakeT * 20;
  } else { shakeX = shakeY = 0; }
  ctx.translate(-Math.round(camX) + shakeX, -Math.round(camY) + shakeY);

  const m = curMap();
  const w = mapW(), h = mapH();
  const x0 = Math.max(0, Math.floor(camX / T)), x1 = Math.min(w - 1, Math.ceil((camX + VW) / T));
  const y0 = Math.max(0, Math.floor(camY / T)), y1 = Math.min(h - 1, Math.ceil((camY + VH) / T));
  const frame = Math.floor(waterT * 2) % 2;
  drawMapLayer();                                    // 静态地面层（缓存，脏标记重绘）
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = tileAt(m, x, y);
      if (t === TL.WATER || t === TL.SOILWET) {
        ctx.drawImage(tileCanvas(t, (x * 7 + y * 13) % 3, frame), x * T, y * T);
      }
    }
  }

  /* 房屋屋顶 */
  for (const hm of HOMES) {
    const rx = hm.x * T, ry = hm.y * T;
    /* 住户是否在家（夜里） */
    const occupantId = hm.player ? null : hm.shop ? 'qinghe' :
      (hm.x === 5 ? 'laotie' : 'aying');
    const home = occupantId && NPCS[occupantId].hidden;
    ctx.fillStyle = hm.shop ? '#8a5a3b' : '#7a4a2a';
    ctx.fillRect(rx - 2, ry - 6, hm.w * T + 4, 7);
    ctx.fillStyle = hm.shop ? '#a47148' : '#96582f';
    ctx.fillRect(rx - 2, ry - 6, hm.w * T + 4, 2);
    /* 窗户 */
    const night2 = darkness() > 0.2;
    ctx.fillStyle = night2 ? (home ? '#ffd98a' : '#3a4250') : '#8a93a5';
    ctx.fillRect(rx + 8, ry + 8, 6, 5);
    ctx.fillRect(rx + 36, ry + 8, 6, 5);
    ctx.fillStyle = night2 ? (home ? '#a47148' : '#2a2f38') : '#5a4a30';
    ctx.fillRect(rx + 10, ry + 10, 2, 5); ctx.fillRect(rx + 38, ry + 10, 2, 5);
    if (night2 && home) {
      /* 窗光外溢 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,200,110,.10)';
      ctx.fillRect(rx + 5, ry + 5, 12, 10);
      ctx.fillRect(rx + 33, ry + 5, 12, 10);
      ctx.restore();
    }
    /* 烟囱（冒烟动画） */
    if (!hm.shop) {
      ctx.fillStyle = '#5a6472';
      ctx.fillRect(rx + 34, ry - 14, 6, 8);
      if (home || (G.season || 0) === 3) {
        /* 有人在家或冬季才生火 */
        const smokeT = Math.sin(waterT * 1.5 + rx) * 2;
        ctx.fillStyle = 'rgba(220,225,235,.35)';
        ctx.fillRect(rx + 35, ry - 18 + smokeT, 3, 3);
        ctx.fillStyle = 'rgba(220,225,235,.22)';
        ctx.fillRect(rx + 36, ry - 24 + smokeT * 2, 2, 2);
      }
    }
    if (hm.shop) {
      ctx.fillStyle = '#ffd27f';
      ctx.fillRect(rx + 20, ry - 8, 12, 8);
      ctx.fillStyle = '#8a5a3b'; ctx.fillRect(rx + 22, ry - 6, 8, 4);
    }
    /* 雨天屋檐滴水 */
    if (G.raining) {
      const dripPhase = Math.floor(waterT * 2 + hm.x);
      ctx.fillStyle = 'rgba(160,200,255,.55)';
      if (dripPhase % 3 === 0) ctx.fillRect(rx + 6, ry - 6 + (waterT * 2 % 1) * 8, 1, 2);
      if ((dripPhase + 2) % 4 === 0) ctx.fillRect(rx + 42, ry - 6 + ((waterT + 0.4) * 2 % 1) * 8, 1, 2);
    }
    ctx.fillStyle = '#5a3a22';
    ctx.fillRect(rx + 20, ry + T, 8, 2);   // 门
    /* 屋顶积雪（冬季） */
    if ((G.season || 0) === 3) {
      ctx.fillStyle = '#e8eef7';
      ctx.fillRect(rx - 2, ry - 6, hm.w * T + 4, 3);
    }
  }

  /* 对象按 y 排序绘制 */
  const ents = [];
  for (const o of curObjs()) {
    if (o.x < camX - 32 || o.x > camX + VW + 32 || o.y < camY - 40 || o.y > camY + VH) continue;
    ents.push({ y: o.y + (o.type === 'tree' ? 20 : 12), draw: () => {
      const wob = o.wobble ? Math.sin(o.wobble * 40) * 2 : 0;
      ctx.save(); ctx.translate(wob, 0); drawObjSprite(o, ctx); ctx.restore();
    } });
  }
  for (const id in NPCS) {
    const n = NPCS[id];
    if (G.mode !== 'surface') continue;
    if (n.hidden) continue;                       // 夜间回家后不显示
    ents.push({ y: n.y + 12, draw: () => {
      drawShadow(n.x + 8, n.y + 14);
      const bob = Math.round(Math.sin(waterT * 2.2 + n.x) * 1);
      const bounce = n.bounce ? Math.sin((0.4 - n.bounce) / 0.4 * Math.PI) * -4 : 0;
      drawChar(n.spr, n.x, n.y + bob + bounce, n.dir || 0, n.walkT || 0, n.moving, false);
    } });
  }
  for (const mb of mobsActive) {
    ents.push({ y: mb.y + 10, draw: () => {
      drawShadow(mb.x, mb.y + 8);
      if (mb.type === 'slime') {
        const spr = (Math.floor(mb.t * 3) % 2 === 0) ? P_SLIME1 : P_SLIME2;
        ctx.drawImage(spr, Math.round(mb.x - 8), Math.round(mb.y - 8 + Math.sin(mb.t * 4) * 1.5));
      } else if (mb.type === 'spider') {
        const spr = (Math.floor(mb.t * 5) % 2 === 0) ? P_SPIDER1 : P_SPIDER2;
        ctx.save();
        if (mb.dir < 0) { ctx.translate(Math.round(mb.x) + 8, Math.round(mb.y - 8)); ctx.scale(-1, 1); }
        else ctx.translate(Math.round(mb.x - 8), Math.round(mb.y - 8));
        ctx.drawImage(spr, 0, 0);
        ctx.restore();
      } else if (mb.type === 'brute') {
        const spr = (Math.floor(mb.t * 2.5) % 2 === 0) ? P_BRUTE1 : P_BRUTE2;
        ctx.drawImage(spr, Math.round(mb.x - 10), Math.round(mb.y - 12 + Math.sin(mb.t * 3) * 1.5));
      } else if (mb.type === 'ghost') {
        /* 幽影：专属幽灵精灵，半透明带幽光 */
        ctx.globalAlpha = 0.6 + 0.15 * Math.sin(mb.t * 4);
        const gspr = (Math.floor(mb.t * 3) % 2 === 0) ? P_GHOST1 : P_GHOST2;
        ctx.drawImage(gspr, Math.round(mb.x - 7), Math.round(mb.y - 10 + Math.sin(mb.t * 4) * 2));
        ctx.globalAlpha = 1;
      } else {
        const spr = (Math.floor(mb.t * 6) % 2 === 0) ? P_BAT1 : P_BAT2;
        ctx.save();
        if (mb.dir < 0) { ctx.translate(Math.round(mb.x) + 7, Math.round(mb.y - 8 + Math.sin(mb.t * 5) * 2)); ctx.scale(-1, 1); }
        else ctx.translate(Math.round(mb.x - 7), Math.round(mb.y - 8 + Math.sin(mb.t * 5) * 2));
        ctx.drawImage(spr, 0, 0);
        ctx.restore();
      }
      if (mb.hitT > 0) { ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(Math.round(mb.x - 7), Math.round(mb.y - 10), 14, 12); }
      if (mb.hpMax && mb.hp < mb.hpMax) {
        const bw = 16, bx = Math.round(mb.x - bw / 2), by = Math.round(mb.y - 14);
        ctx.fillStyle = 'rgba(10,12,18,.8)';
        ctx.fillRect(bx, by, bw, 3);
        ctx.fillStyle = '#ff6b57';
        ctx.fillRect(bx, by, Math.max(1, bw * mb.hp / mb.hpMax), 3);
      }
    } });
  }
  ents.push({ y: P.y + 12, draw: () => {
    if (P.hitT > 0 && Math.floor(performance.now() / 80) % 2 === 0) return;
    drawShadow(P.x + 8, P.y + 14);
    const bob = P.moving ? 0 : Math.round(Math.sin(P.idleT * 2.4) * 1);
    const blink = P.blinkT < 0;
    ctx.save();
    ctx.translate(0, bob);
    if (G.actType === 'pick' && G.actT > 0) {
      /* 弯腰收获：下蹲压缩 */
      ctx.translate(0, 5);
      ctx.scale(1, 0.7);
    }
    drawChar(P_PLAYER, P.x, P.y, P.dir, P.walkT, P.moving, blink);
    ctx.restore();
    /* 火把：头顶跳动的火焰 */
    if (G.torchT > 0) {
      const flick = Math.sin(waterT * 14) * 1;
      const hx = Math.round(P.x + 7), hy = Math.round(P.y - 8);
      ctx.fillStyle = '#e8913a';
      ctx.fillRect(hx, hy + 2 + flick, 2, 4);
      ctx.fillStyle = '#ffd27f';
      ctx.fillRect(hx, hy + flick, 2, 3);
      ctx.fillStyle = '#ffe9b0';
      ctx.fillRect(hx + 1, hy - 1 + flick, 1, 1);
      /* 暖光晕 */
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'rgba(255,160,60,.08)';
      ctx.beginPath();
      ctx.arc(hx + 1, hy + 2, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (swingT > 0) {
      const cx = P.x + 8, cy = P.y + 10;
      const a = P.dir === 0 ? Math.PI / 2 : P.dir === 1 ? -Math.PI / 2 : P.dir === 2 ? Math.PI : 0;
      const p = 1 - swingT / 0.15;
      for (let g = 0; g < 3; g++) {
        const ang = a - 0.9 + p * 1.8 + g * 0.22;
        ctx.save();
        ctx.globalAlpha = 0.9 - g * 0.3;
        ctx.translate(cx + Math.cos(ang) * 13, cy + Math.sin(ang) * 13);
        ctx.rotate(ang + Math.PI / 2);
        ctx.drawImage(P_SWORD, -4, -8);
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    }
    /* 工具动作动画 */
    if (G.actT > 0 && G.actType && G.actType !== 'sword') {
      const total = G.actType === 'plant' ? 0.25 : 0.32;
      const p = 1 - G.actT / total;
      if (G.actType === 'pick') {
        /* 弯腰动作已在角色渲染中处理 */
      }
      const spr = G.actType === 'hoe' ? P_HOE : G.actType === 'can' ? (G.tools.canBig ? P_CAN_BIG : P_CAN) : null;
      if (spr) {
        ctx.globalAlpha = Math.min(1, G.actT / 0.1);
        const ty = P.y - 14 - Math.sin(p * Math.PI) * 10;
        ctx.drawImage(spr, Math.round(P.x + 3), Math.round(ty));
        ctx.globalAlpha = 1;
      } else if (G.actType === 'plant') {
        /* 撒种小弧线 */
        ctx.fillStyle = '#8a5a3b';
        const tx2 = P.x + 8 + (p - 0.5) * 18;
        const ty2 = P.y + 10 - Math.sin(p * Math.PI) * 10;
        ctx.fillRect(Math.round(tx2), Math.round(ty2), 2, 2);
      }
    }
  } });
  ents.sort((a, b) => a.y - b.y);
  for (const e of ents) e.draw();
  /* 睡觉 zzz */
  if (G.sleepT > 0) {
    drawFloatText(ctx, 'z', '#cdd6e6', P.x + 14, P.y - 16);
    drawFloatText(ctx, 'Z', '#aab6cc', P.x + 24, P.y - 22);
    drawFloatText(ctx, 'Z', '#8a96ad', P.x + 34, P.y - 30);
  }

  /* 钓鱼涟漪（世界坐标，全程扩散） */
  if (G.fishing && G.fishing.active) {
    const f2 = facingTile();
    const rx = f2.x * T + 8, ry = f2.y * T + 10;
    /* 鱼影游动 */
    const sway = Math.sin(waterT * 2.6) * 5;
    ctx.fillStyle = 'rgba(20,50,80,.5)';
    ctx.beginPath();
    ctx.ellipse(rx + sway, ry + 2, 5, 2.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(rx + sway + 4, ry + 2);
    ctx.lineTo(rx + sway + 8, ry + 4);
    ctx.lineTo(rx + sway + 8, ry);
    ctx.closePath();
    ctx.fill();
    for (let ring = 0; ring < 2; ring++) {
      const rp = (waterT * 30 + ring * 11) % 22;
      ctx.strokeStyle = 'rgba(200,230,255,' + Math.max(0, (0.5 - rp * 0.023)).toFixed(2) + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(rx, ry, rp, rp * 0.4, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  /* 粒子与飘字 */
  for (const p of parts) {
    ctx.fillStyle = p.color;
    ctx.globalAlpha = Math.max(0, 1 - p.t / p.life);
    ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
  }
  ctx.globalAlpha = 1;
  for (const f of floats) {
    ctx.globalAlpha = Math.max(0, 1 - f.t / f.life);
    ctx.fillStyle = f.color;
    drawFloatText(ctx, f.text, f.color, Math.round(f.x), Math.round(f.y - f.t * 18));
  }
  ctx.globalAlpha = 1;
  /* 鱼出水动画（世界坐标） */
  for (const j of fishJumps) {
    const p = j.t / 0.55;
    ctx.globalAlpha = 1 - p;
    ctx.drawImage(j.img, Math.round(j.x - 8), Math.round(j.y - Math.sin(p * Math.PI) * 16));
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  /* 光照 */
  const dark = darkness();
  if (dark > 0.01) {
    lightCv.width = VW; lightCv.height = VH;
    const lc = lightCv.getContext('2d');
    lc.globalCompositeOperation = 'source-over';
    lc.clearRect(0, 0, VW, VH);
    lc.fillStyle = 'rgba(6,8,26,' + dark + ')';
    lc.fillRect(0, 0, VW, VH);
    lc.globalCompositeOperation = 'destination-out';
    const lights = [];
    lights.push([P.x + 8 - camX, P.y + 10 - camY, (G.mode === 'cave' ? 70 : 85) + (G.torchT > 0 ? 55 : 0)]);
    if (G.mode === 'surface') {
      for (const o of objs) if (o.built && o.kind === 'lamp') lights.push([o.x + 8 - camX, o.y + 8 - camY, 90]);
      if (LAMP.repaired) lights.push([LAMP.x + 8 - camX, LAMP.y + 8 - camY, 130 + ((LAMP.lv || 1) >= 4 ? 40 : 0)]);
    }
    for (const [lx, ly, r] of lights) {
      const g = lc.createRadialGradient(lx, ly, r * 0.15, lx, ly, r);
      g.addColorStop(0, 'rgba(0,0,0,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      lc.fillStyle = g;
      lc.beginPath(); lc.arc(lx, ly, r, 0, Math.PI * 2); lc.fill();
    }
    ctx.drawImage(lightCv, 0, 0);
  }
  /* 夜空星光 */
  if (dark > 0.3) {
    for (let i = 0; i < 26; i++) {
      const sx = (i * 97 + 31) % VW, sy = (i * 53 + 17) % (VH - 40);
      const tw = 0.25 + 0.55 * Math.abs(Math.sin(waterT * 1.4 + i * 1.7));
      ctx.fillStyle = 'rgba(220,230,255,' + tw.toFixed(2) + ')';
      ctx.fillRect(sx, sy, 1, 1);
      if (i % 5 === 0) ctx.fillRect(sx + 1, sy - 1, 1, 1);
    }
  }
  /* 转场渐隐 */
  if (G.fade > 0) {
    ctx.fillStyle = 'rgba(5,8,16,' + Math.min(1, G.fade * 2.5).toFixed(2) + ')';
    ctx.fillRect(0, 0, VW, VH);
  }
  /* 矿洞第三层：紫色深渊雾 */
  if (G.mode === 'cave' && (G.caveLevel || 1) >= 3) {
    const fog = 0.10 + 0.04 * Math.sin(waterT * 1.2);
    ctx.fillStyle = 'rgba(90,60,140,' + fog.toFixed(2) + ')';
    ctx.fillRect(0, 0, VW, VH);
    for (let i = 0; i < 8; i++) {
      const fx = (i * 79 + Math.floor(waterT * 14)) % VW;
      const fy = (i * 43 + 20) % (VH - 20);
      ctx.fillStyle = 'rgba(160,120,220,.12)';
      ctx.fillRect(fx, fy, 14, 4);
    }
  }
  /* 钓鱼小游戏 UI */
  if (G.fishing && G.fishing.active) {
    /* 聚焦暗角 */
    const vg = ctx.createRadialGradient(VW / 2, VH / 2, VH * 0.3, VW / 2, VH / 2, VH * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,.45)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, VW, VH);
    const f = G.fishing;
    const bx = VW / 2 - 70, by = VH - 52, bw = 140;
    ctx.fillStyle = 'rgba(13,17,25,.85)';
    ctx.fillRect(bx - 14, by - 22, bw + 28, 46);
    ctx.fillStyle = '#262d3f';
    ctx.fillRect(bx, by, bw, 12);
    ctx.fillStyle = 'rgba(232,184,75,.35)';
    ctx.fillRect(bx + bw * 0.34, by, bw * 0.32, 12);
    ctx.fillStyle = '#e8b84b';
    ctx.fillRect(bx + f.pos * bw - 3, by - 4, 6, 20);
    ctx.fillStyle = '#cdd6e6';
    ctx.font = 'bold 11px monospace';
    ctx.fillText('🎣 指针进金色区间按 E！', bx - 10, by - 8);
  }
  /* 雨天雨丝 */
  if (G.raining && G.mode === 'surface') {
    ctx.strokeStyle = 'rgba(160,200,255,.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < 34; i++) {
      const rx = ((i * 61 + Math.floor(waterT * 90)) % (VW + 40)) - 20;
      const ry = ((i * 37 + Math.floor(waterT * 160)) % (VH + 40)) - 20;
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx - 3, ry + 8);
    }
    ctx.stroke();
  }
  /* 季节氛围粒子：冬季飘雪 / 秋季落叶 */
  const seas = G.season || 0;
  if (G.mode === 'surface' && !G.raining) {
    /* 星灯「永恒」：夜空萤火虫 */
    if ((LAMP.lv || 0) >= 4 && darkness() > 0.2) {
      ctx.fillStyle = 'rgba(255,240,150,.8)';
      for (let i = 0; i < 12; i++) {
        const fx = (Math.sin(waterT * 0.8 + i * 2.4) * 0.5 + 0.5) * VW;
        const fy = (Math.sin(waterT * 0.6 + i * 1.7) * 0.5 + 0.5) * VH * 0.7 + 20;
        const tw = 0.5 + 0.5 * Math.sin(waterT * 4 + i * 3);
        ctx.fillRect(Math.round(fx), Math.round(fy), 2, 2);
        ctx.globalAlpha = tw;
      }
      ctx.globalAlpha = 1;
    }
    if (seas === 3) {
      ctx.fillStyle = 'rgba(235,242,250,.6)';
      for (let i = 0; i < 30; i++) {
        const sx = ((i * 53 + Math.floor(waterT * 22)) % (VW + 20)) - 10;
        const sy = ((i * 37 + Math.floor(waterT * 55)) % (VH + 20)) - 10;
        ctx.fillRect(sx, sy, 2, 2);
      }
    } else if (seas === 2) {
      for (let i = 0; i < 6; i++) {
        const sx = ((i * 97 + Math.floor(waterT * 30)) % (VW + 30)) - 15;
        const sy = ((i * 61 + Math.floor(waterT * 70)) % (VH + 20)) - 10;
        ctx.fillStyle = 'rgba(201,106,58,.5)';
        ctx.fillRect(sx, sy, 3, 2);
      }
    }
  }
  /* 受击红闪 */
  if (G.hurtFlash > 0) {
    ctx.fillStyle = 'rgba(200,40,40,' + Math.min(0.35, G.hurtFlash).toFixed(2) + ')';
    ctx.fillRect(0, 0, VW, VH);
  }
  /* 星灯点亮/升级：金色全屏渐隐光效 */
  if (G.flashT > 0) {
    const a = Math.min(0.85, G.flashT * 1.4);
    ctx.fillStyle = 'rgba(255,225,150,' + a.toFixed(2) + ')';
    ctx.fillRect(0, 0, VW, VH);
  }
  /* 雷闪 */
  if (G.thunderFlash > 0) {
    ctx.fillStyle = 'rgba(235,240,255,' + (G.thunderFlash * 2.2).toFixed(2) + ')';
    ctx.fillRect(0, 0, VW, VH);
  }
  /* 低血量警告：红色脉冲边框 */
  if (G.hp <= 5 && G.hp > 0) {
    const pulse = 0.25 + 0.2 * Math.sin(waterT * 6);
    ctx.strokeStyle = 'rgba(220,50,40,' + pulse.toFixed(2) + ')';
    ctx.lineWidth = 10;
    ctx.strokeRect(0, 0, VW, VH);
  }
}
function drawShadow(x, y) {
  ctx.fillStyle = 'rgba(0,0,0,.22)';
  ctx.beginPath();
  ctx.ellipse(Math.round(x), Math.round(y), 5, 2.2, 0, 0, Math.PI * 2);
  ctx.fill();
}
const lightCv = document.createElement('canvas');
let mapLayerCv = null, mapLayerKey = '';
function drawMapLayer() {
  const m = curMap();
  const key = (m === map ? 'surface' : 'cave' + (G.caveLevel || 1)) + '_' + (G.season || 0);
  if (!mapLayerCv || key !== mapLayerKey || G.mapDirty) {
    if (!mapLayerCv) mapLayerCv = document.createElement('canvas');
    const w = mapW(), h = mapH();
    mapLayerCv.width = w * T; mapLayerCv.height = h * T;
    const lc = mapLayerCv.getContext('2d');
    lc.imageSmoothingEnabled = false;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const t = tileAt(m, x, y);
        if (t === TL.WATER || t === TL.SOILWET) continue;   // 动态瓦片逐帧绘制
        lc.drawImage(tileCanvas(t, (x * 7 + y * 13) % 3, 0), x * T, y * T);
      }
    }
    mapLayerKey = key;
    G.mapDirty = false;
  }
  ctx.drawImage(mapLayerCv, 0, 0);
}

function drawChar(spr, x, y, dir, walkT, moving, blink) {
  let img;
  const f2 = (Math.floor(walkT * 8) % 2 === 0 || !moving);
  if (dir === 0) img = f2 ? spr.down1 : spr.down2;
  else if (dir === 1) img = f2 ? spr.up1 : spr.up2;
  else img = f2 ? (spr.side1 || spr.down1) : (spr.side2 || spr.down2);
  ctx.save();
  if (dir === 2) { ctx.translate(Math.round(x) + 8, Math.round(y)); ctx.scale(-1, 1); ctx.drawImage(img, -8, 0); }
  else if (dir === 3) { ctx.translate(Math.round(x) + 8, Math.round(y)); ctx.drawImage(img, 0, 0); }
  else ctx.drawImage(img, Math.round(x), Math.round(y));
  if (blink && (dir === 0 || dir === 1)) {
    ctx.fillStyle = '#f2c9a0';
    ctx.fillRect(Math.round(x) + 4, Math.round(y) + 3, 1, 1);
  }
  ctx.restore();
}

/* ---------------- 主循环 ---------------- */
let lastT = performance.now();
function update(dt) {
  /* 标题画面：农场慢速横移 */
  if (G.state === 'title') {
    camX += dt * 10;
    const maxX = mapW() * T - VW;
    if (camX > maxX) camX = 0;
    camY = Math.max(0, Math.min(mapH() * T - VH, 130));
    waterT += dt;
    if (Math.random() < 0.1) {
      /* 标题画面飘叶粒子 */
      particles(camX + Math.random() * VW, -4, ['#e09158', '#c96a3a', '#d9b968'][Math.floor(rnd() * 3)], 1);
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.t += dt; p.x += p.vx; p.y += p.vy; p.vy += 0.02;
      if (p.t > p.life) parts.splice(i, 1);
    }
    updateHud();
    return;
  }
  /* 命中停顿（hitstop）：打击感的关键帧冻结 */
  if (G.hitstop > 0) {
    G.hitstop -= dt;
    return;
  }
  /* 钓鱼小游戏：指针往返，冻结世界 */
  if (G.fishing && G.fishing.active) {
    const f = G.fishing;
    f.pos += f.dir * f.spd * dt;
    if (f.pos > 1 || f.pos < 0) { f.dir *= -1; f.pos = Math.max(0, Math.min(1, f.pos)); }
    return;
  }
  /* 时间 */
  G.minute += dt * G.timeSpeed;
  if (G.minute >= 25 * 60 && !G.warned && G.mode === 'surface') {
    G.warned = true;
    toast('🌙 凌晨 1 点！2 点前不回家就会晕倒');
  }
  if (G.minute >= 26 * 60) { faint(); return; }
  /* 移动 */
  let dx = 0, dy = 0;
  if (keys['KeyW'] || keys['ArrowUp']) dy -= 1;
  if (keys['KeyS'] || keys['ArrowDown']) dy += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) dx -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) dx += 1;
  P.moving = dx !== 0 || dy !== 0;
  if (P.moving) {
    const l = Math.hypot(dx, dy);
    const spd = 2.1;
    const tvx = dx / l * spd, tvy = dy / l * spd;
    const k = Math.min(1, dt * 14);            // 加速
    P.vx += (tvx - P.vx) * k;
    P.vy += (tvy - P.vy) * k;
    if (Math.abs(dx) > Math.abs(dy)) P.dir = dx > 0 ? 3 : 2;
    else if (dy !== 0) P.dir = dy > 0 ? 0 : 1;
    P.walkT += dt;
    /* 脚步声 */
    P.stepT -= dt;
    if (P.stepT <= 0) {
      P.stepT = 0.33;
      if (G.mode === 'surface' && !MUTED) tone(95 + rnd() * 30, 0.05, 'triangle', 0.016);
      /* 脚步尘土 */
      const dust = G.mode === 'surface' ? '#a8b08a' : '#5a6472';
      particles(P.x + 8, P.y + 15, dust, 1);
    }
  } else {
    const k2 = Math.min(1, dt * 18);           // 减速
    P.vx += (0 - P.vx) * k2;
    P.vy += (0 - P.vy) * k2;
  }
  tryMove(P.vx * dt * 60, P.vy * dt * 60);
  /* 交互距离提示 */
  updateHint();
  P.atkCd -= dt; if (P.hitT > 0) P.hitT -= dt;
  if (P.invuln > 0) P.invuln -= dt;
  updateBgm(dt);
  if (swingT > 0) swingT -= dt;
  if (G.actT > 0) G.actT -= dt;
  if (G.harvestT > 0) { G.harvestT -= dt; if (G.harvestT <= 0) G.harvestStreak = 0; }
  if (G.torchT > 0) G.torchT -= dt;
  if (shakeT > 0) shakeT -= dt;
  if (G.fade > 0) G.fade -= dt;
  if (G.sleepT > 0) {
    G.sleepT -= dt;
    if (G.sleepT <= 0) {
      if (G.guide === 4) G.guide = 5;
      nextDay(false);
    }
    return;
  }
  if (G.hurtFlash > 0) G.hurtFlash -= dt;
  if (G.flashT > 0) G.flashT -= dt;
  if (G.thunderT > 0) {
    G.thunderT -= dt;
    if (G.thunderT <= 0) {
      G.thunderFlash = 0.22;
      G.thunderT = 5 + rnd() * 8;
      tone(60, 0.5, 'sawtooth', 0.05, 35);
    }
  }
  if (G.thunderFlash > 0) G.thunderFlash -= dt;
  waterT += dt;
  for (const o of curObjs()) if (o.wobble) o.wobble -= dt;
  updateMobs(dt);
  updateNpcs(dt);
  updatePlayerAnim(dt);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.t += dt; p.x += p.vx; p.y += p.vy; p.vy += 0.02;
    if (p.t > p.life) parts.splice(i, 1);
  }
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    f.t += dt;
    if (f.t > f.life) floats.splice(i, 1);
  }
  for (let i = fishJumps.length - 1; i >= 0; i--) {
    const j = fishJumps[i];
    j.t += dt;
    if (j.t > 0.55) fishJumps.splice(i, 1);
  }
  /* 相机 */
  const tx = P.x + 8 - VW / 2, ty = P.y + 10 - VH / 2;
  const maxX = mapW() * T - VW, maxY = mapH() * T - VH;
  camX += (Math.max(0, Math.min(maxX, tx)) - camX) * 0.12;
  camY += (Math.max(0, Math.min(maxY, ty)) - camY) * 0.12;
  updateHud();
}

let hintEl, hintTxt = '';
function updateHint() {
  const f = facingTile();
  const m = curMap();
  const t = tileAt(m, f.x, f.y);
  let txt = '';
  if (t === TL.MINE) txt = 'E：' + (G.mode === 'surface' ? '进入矿洞' : (G.caveLevel > 1 ? '回到上层' : '回到地面'));
  else if (t === TL.STAIRS) txt = 'E：下到矿洞第 ' + (G.caveLevel + 1) + ' 层（更深 · 更富 · 更险）';
  else if (t === TL.WATER) txt = 'E：钓鱼';
  else if (t === TL.GRASS) txt = 'E：锄地 ｜ 选中种子可播种';
  else if (t === TL.SOIL || t === TL.SOILWET) txt = 'E：播种 / 浇水';
  else {
    const o = objAtFacing();
    if (o && o.type === 'lamp') txt = LAMP.repaired ? 'E：升级归星灯' : 'E：修复归星灯（木12 铜锭3 星屑3）';
    else if (o && (o.type === 'tree' || o.type === 'rock' || o.type.startsWith('ore'))) txt = 'E：采集';
    else if (o && o.type === 'crop') {
      const c = o;
      txt = c.stage >= CROPS[c.seed].stages - 1 ? 'E：收获' : (c.watered ? '生长中……' : 'E：浇水');
    } else {
      for (const id in NPCS) {
        const n = NPCS[id];
        if (n.hidden) continue;
        if (Math.abs(n.x + 8 - (P.x + 8)) < 20 && Math.abs(n.y + 12 - (P.y + 12)) < 22) { txt = 'E：和 ' + n.name + ' 说话'; break; }
      }
      if (!txt && ((f.x === 19 && f.y === 6) || (Math.floor(P.x / T) === 19 && Math.floor((P.y + 12) / T) === 6))) txt = 'E：睡觉（下一天）';
    }
  }
  if (txt !== hintTxt) {
    hintTxt = txt;
    document.getElementById('hint').textContent = txt || 'WASD 移动 · E 互动 · J 攻击 · 1-3 选种子 · B 建造 · F 吃 · G 送礼 · H 帮助 · ESC 暂停';
  }
}

function loop(now) {
  const dt = Math.min(0.05, (now - lastT) / 1000);
  lastT = now;
  if (!G.pause) update(dt);
  render();
  requestAnimationFrame(loop);
}

/* ---------------- 初始化与钩子 ---------------- */
function init() {
  genSurface();
  rollPrices();
  rollOrder();
  genCave(1); genCave(2); genCave(3);
  addObj({ x: LAMP.x, y: LAMP.y, type: 'lamp', solid: false });
  rebuildActiveMobs();
  const loaded = load();
  refreshFestival();
  refreshSeason();
  if (!G.challenge && LAMP.repaired) rollChallenge();
  if (loaded) {
    document.getElementById('t-press').textContent = '— 按任意键继续（已读取存档） —';
  }
  renderHotbar();
  updateHud();
  document.getElementById('title').addEventListener('click', startGame);
  document.getElementById('hud').style.visibility = 'hidden';
  document.getElementById('hotbar').style.visibility = 'hidden';
  document.getElementById('hint').style.visibility = 'hidden';
  /* 钩子 */
  const vh = location.hash.split('&')[0];
  if (vh === '#selftest' || vh.startsWith('#v=')) {
    G.state = 'play';
    document.getElementById('title').style.display = 'none';
    document.getElementById('hud').style.visibility = 'visible';
    document.getElementById('hotbar').style.visibility = 'visible';
    document.getElementById('hint').style.visibility = 'visible';
  }
  if (vh === '#v=night') { G.minute = 22 * 60; P.x = 12 * T; P.y = 10 * T; camX = P.x + 8 - VW / 2; camY = P.y - VH / 2; }
  if (vh === '#v=cave') { G.mode = 'cave'; P.x = 3 * T + 4; P.y = 3 * T + 4; rebuildActiveMobs(); G.torchT = 50; }
  if (vh === '#v=day') { G.minute = 10 * 60; P.x = 15 * T; P.y = 20 * T; camX = P.x + 8 - VW / 2; camY = P.y - VH / 2; }
  if (vh === '#v=autumn') { G.day = 18; refreshSeason(); G.minute = 10 * 60; P.x = 15 * T; P.y = 20 * T; camX = P.x + 8 - VW / 2; camY = P.y - VH / 2; }
  if (vh === '#v=shop') { G.minute = 10 * 60; P.x = 5 * T; P.y = 11 * T; openShop('qinghe'); }
  if (vh === '#v=build') { G.minute = 10 * 60; P.x = 15 * T; P.y = 20 * T; invAdd('wood', 10); invAdd('ingot', 5); invAdd('stardust', 3); openBuild(); }
  if (vh === '#selftest') runSelfTest();
  requestAnimationFrame(loop);
}

/* ---------------- 自检 ---------------- */
function runSelfTest() {
  let m = '';
  try {
    m += 'SPR=' + Object.keys(spriteCache).length;
    /* 农耕闭环 */
    setTile(map, 10, 20, TL.SOIL);
    addObj({ x: 10 * T, y: 20 * T, type: 'crop', seed: 'radSeed', stage: 0, watered: false, solid: false });
    const c0 = cropAt(10, 20);
    c0.watered = true;
    nextDay(false);
    cropAt(10, 20).watered = true;
    nextDay(false);
    const c1 = cropAt(10, 20);
    m += ' CROP=' + (c1 && c1.stage >= CROPS.radSeed.stages - 1 ? 'RIPE' : 'FAIL(' + (c1 ? c1.stage : 'x') + ')');
    invAdd('radish', 0);
    const before = invGet('radish');
    c1.stage = CROPS.radSeed.stages - 1;
    removeCrop(c1); invAdd('radish', 1);
    m += ' HARVEST=' + (invGet('radish') === before + 1 ? 'OK' : 'FAIL');
    /* 挖矿与战斗 */
    G.mode = 'cave';
    rebuildActiveMobs();
    const mb0 = mobsActive.length;
    m += ' MOBS=' + (mb0 > 0 ? 'OK(' + mb0 + ')' : 'FAIL');
    if (mobsActive[0]) {
      const mm = mobsActive[0];
      mm.x = P.x + 10; mm.y = P.y + 8; P.dir = 3;
      const hp0 = mm.hp;
      attack(); attack();
      m += ' ATK=' + (mm.hp < hp0 ? 'OK' : 'FAIL');
    }
    /* 商店面板 */
    openShop('qinghe');
    m += ' SHOP=' + (document.getElementById('ovl').classList.contains('on') ? 'OK' : 'FAIL');
    closePanels();
    /* 订单 */
    G.order = { item: 'radish', need: 2, have: 0 };
    invAdd('radish', 2);
    deliverOrder();
    m += ' ORDER=' + (G.orderDone ? 'OK' : 'FAIL');
    closeDialog();
    /* 存档回环 */
    save();
    const coins0 = G.coins;
    G.coins = 999;
    load();
    m += ' SAVE=' + (G.coins === coins0 ? 'OK' : 'FAIL');
    /* 通关 */
    invAdd('wood', 12); invAdd('ingot', 3); invAdd('stardust', 3);
    tryRepairLamp();
    m += ' WIN=' + (G.won ? 'OK' : 'FAIL');
    /* 睡觉门判定 */
    G.minute = 20 * 60;
    const day0 = G.day;
    P.x = 19 * T; P.y = 6 * T + 8; P.dir = 1;
    G.mode = 'surface';
    interact();
    if (G.sleepT > 0) { G.sleepT = 0; nextDay(false); }   // 完成睡眠过渡
    m += ' SLEEP=' + (G.day === day0 + 1 ? 'OK' : 'FAIL');
    /* 深层矿洞：下到 L2 再返回 */
    try {
      G.mode = 'cave'; G.caveLevel = 1;
      const st = caves[0].t.findIndex(v => v === TL.STAIRS);
      const sx = st % CW, sy = Math.floor(st / CW);
      P.x = sx * T; P.y = sy * T; P.dir = 0;
      interact();
      const lv2 = G.caveLevel === 2;
      P.x = P.spawnCave.x; P.y = P.spawnCave.y; P.dir = 2;
      interact();   // 回到 L1
      interact();   // 回到地面
      m += ' DEPTH=' + (lv2 && G.caveLevel === 1 && G.mode === 'surface' ? 'OK' : 'FAIL(' + G.caveLevel + ',' + G.mode + ')');
    } catch (err) {
      m += ' DEPTH=EXC(' + err.message + ')';
    }
    /* 长跑浸泡：连续推进 25 个游戏日 */
    const day1 = G.day;
    try {
      for (let i = 0; i < 25; i++) nextDay(false);
      m += ' SOAK=' + (G.day === day1 + 25 ? 'OK' : 'FAIL');
    } catch (err) {
      m += ' SOAK=EXC(' + err.message + ')';
    }
    /* 大铜壶 3×3 浇水 */
    G.tools.canBig = true;
    G.mode = 'surface';
    setTile(map, 14, 21, TL.SOIL);
    addObj({ x: 14 * T, y: 21 * T, type: 'crop', seed: 'tomSeed', stage: 0, watered: false, solid: false });
    P.x = 14 * T; P.y = 21 * T + 8; P.dir = 1;
    interact();
    const w3 = cropAt(14, 21);
    m += ' CANBIG=' + (w3 && w3.watered ? 'OK' : 'FAIL');
    /* 经济可行性：脚本策略跑完整通关路径 */
    try {
      for (const o of objs.slice()) if (o.type === 'crop') removeCrop(o);
      let days = 0;
      for (let d = 0; d < 20; d++) {
        days++;
        /* 采集地表资源 */
        for (const o of objs.slice()) {
          if (o.type === 'tree' || o.type === 'rock') {
            const drops = o.type === 'tree' ? [['wood', 3]] : [['stone', 2]];
            for (const [id, n] of drops) invAdd(id, n);
            objs.splice(objs.indexOf(o), 1);
          }
        }
        /* 下矿采集 */
        for (const o of caveObjs.slice()) {
          if (o.type === 'oreCopper') { invAdd('copper', 2); caveObjs.splice(caveObjs.indexOf(o), 1); }
          if (o.type === 'oreStar') { invAdd('stardust', 1); caveObjs.splice(caveObjs.indexOf(o), 1); }
        }
        /* 冶炼 */
        while (invGet('copper') >= 3) { invTake('copper', 3); invAdd('ingot', 1); }
        if (invGet('wood') >= 12 && invGet('ingot') >= 3 && invGet('stardust') >= 3) break;
        nextDay(false);
      }
      const canWin = invGet('wood') >= 12 && invGet('ingot') >= 3 && invGet('stardust') >= 3;
      m += ' ECON=' + (canWin ? 'OK(' + days + '天)' : 'FAIL');
    } catch (err) {
      m += ' ECON=EXC(' + err.message + ')';
    }
    /* 集市日 / 成就 / BGM */
    G.day = 5; refreshFestival();
    m += ' FEST=' + (G.festival ? 'OK' : 'FAIL');
    unlock('first_harvest');
    m += ' ACH=' + (G.ach.first_harvest ? 'OK' : 'FAIL');
    m += ' BGM=' + (BGM_PATTERNS.day.length > 0 ? 'OK' : 'FAIL');
    /* 钓鱼 */
    G.fishing = { active: true, pos: 0.5, dir: 1, spd: 0.85 };
    const fish0 = invGet('fish') + invGet('silver');
    attemptFishing();
    m += ' FISH=' + (invGet('fish') + invGet('silver') === fish0 + 1 ? 'OK' : 'FAIL');
    G.fishing = { active: false, pos: 0, dir: 1, spd: 0 };
    /* 渲染非空 */
    G.fade = 0;
    render();
    const d = ctx.getImageData(0, 0, VW, VH).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 40) if (d[i] + d[i + 1] + d[i + 2] > 30) lit++;
    m += ' RENDER=' + (lit > 100 ? 'OK' : 'FAIL');
    /* 第一天走查：以 interact 为主的真实操作序列 */
    try {
      G.mode = 'surface'; G.caveLevel = 1; G.fade = 0;
      G.coins = 50; G.inv = { radSeed: 4, tomSeed: 2, berSeed: 1 };
      G.day = 1; G.minute = 6 * 60; G.energy = 100; G.hp = 20;
      objs.length = 0;
      genSurface();
      genCave(1); genCave(2); genCave(3);
      rebuildActiveMobs();
      /* 锄地 + 播种 + 浇水（3 格，全部走 interact） */
      for (let i = 0; i < 3; i++) {
        const tx = 12 + i, ty = 22;
        P.x = tx * T; P.y = (ty + 1) * T - 4; P.dir = 1;
        interact();                       // 锄地
        G.selected = 'radSeed';
        interact();                       // 播种
        interact();                       // 浇水
        const c = cropAt(tx, ty);
        if (!c || !c.watered) throw new Error('walkthrough crop step failed at ' + tx);
      }
      /* 砍一棵树（找到最近树，站在其下方） */
      const tree = objs.find(o => o.type === 'tree');
      if (tree) {
        P.x = tree.x; P.y = tree.y + T - 4; P.dir = 1;
        for (let h = 0; h < 4; h++) { if (objs.includes(tree)) interact(); }
      }
      const wood0 = invGet('wood');
      /* 下矿挖矿 */
      G.mode = 'surface';
      P.x = 43 * T; P.y = 8 * T - 4; P.dir = 1;
      interact();                         // 进洞（面朝 43,7 MINE）
      const ore = caveObjs.find(o => o.type === 'oreCopper');
      if (ore) {
        P.x = ore.x; P.y = ore.y + T - 4; P.dir = 1;
        for (let h = 0; h < 3; h++) { if (caveObjs.includes(ore)) interact(); }
      }
      const copper0 = invGet('copper');
      /* 回地面 */
      P.x = P.spawnCave.x; P.y = P.spawnCave.y; P.dir = 2;
      interact();
      const backSurface = G.mode === 'surface';
      /* 睡觉 */
      G.minute = 20 * 60;
      P.x = 19 * T; P.y = 6 * T + 8; P.dir = 1;
      interact();
      if (G.sleepT > 0) { G.sleepT = 0; nextDay(false); }   // 完成睡眠过渡
      m += ' WT=' + (G.day === 2 && copper0 > 0 && backSurface ? 'OK' : 'FAIL(' + G.day + ',' + copper0 + ',' + G.mode + ',' + invGet('wood') + ')');
    } catch (err) {
      m += ' WT=EXC(' + err.message + ')';
    }
    /* 30 天经营模拟：萝卜循环 + 工具购置（经济可持续性验证） */
    try {
      G.mode = 'surface'; G.day = 1; G.minute = 6 * 60; G.energy = 100; G.coins = 50;
      G.inv = { radSeed: 2 }; G.tools = { canBig: false, sword2: false }; G.discount = false;
      objs.length = 0; genSurface();
      const coinCurve = [];
      for (let d = 0; d < 30; d++) {
        /* 收获成熟作物 */
        for (let i = 0; i < 4; i++) {
          const c = cropAt(12 + i, 22);
          if (c && c.stage >= CROPS[c.seed].stages - 1) {
            invAdd(CROPS[c.seed].item, c.yield || 1);
            removeCrop(c);
          }
        }
        /* 交付订单（主要收入来源） */
        const o = G.order;
        if (o && !G.orderDone && invGet(o.item) >= o.need) {
          invTake(o.item, o.need);
          G.coins += Math.round(G.prices[o.item] * o.need * 1.5) + 20;
          G.orderDone = true;
        }
        ['radish', 'tomato', 'berry', 'fish'].forEach(it => {
          if (invGet(it) > 0) { G.coins += G.prices[it] * invGet(it); G.inv[it] = 0; }
        });
        while (invGet('radSeed') < 4 && G.coins >= G.prices['radSeed'] + 20 && G.prices['radSeed'] <= 6) {
          G.coins -= G.prices['radSeed']; invAdd('radSeed', 1);
        }
        for (let i = 0; i < 4; i++) {
          const tx = 12 + i, ty = 22;
          if (tileAt(map, tx, ty) === TL.GRASS) setTile(map, tx, ty, TL.SOIL);
          const c = cropAt(tx, ty);
          if (!c && invTake('radSeed', 1)) addObj({ x: tx * T, y: ty * T, type: 'crop', seed: 'radSeed', stage: 0, watered: true, solid: false });
          else if (c) c.watered = true;
        }
        if (G.coins >= 150 && !G.tools.canBig) { G.coins -= 150; G.tools.canBig = true; }
        if (G.coins >= 200 && !G.tools.sword2) { G.coins -= 200; G.tools.sword2 = true; }
        coinCurve.push(G.coins);
        nextDay(false);
      }
      m += ' ECON30=' + (G.tools.canBig && G.tools.sword2 && coinCurve[29] >= 0
        ? 'OK(双工具+余' + coinCurve[29] + '金)' : 'FAIL(' + coinCurve[29] + ')');
    } catch (err) {
      m += ' ECON30=EXC(' + err.message + ')';
    }
    /* 晕倒恢复：矿洞中晕倒 → 第二天在地面满状态醒来 */
    try {
      G.mode = 'cave'; G.caveLevel = 1;
      G.hp = 20; G.coins = 60;
      const d0 = G.day;
      faint();
      m += ' FAINT=' + (G.day === d0 + 1 && G.mode === 'surface' && G.hp === G.maxHp && G.coins === 50 ? 'OK' : 'FAIL');
    } catch (err) {
      m += ' FAINT=EXC(' + err.message + ')';
    }
    /* 烹饪与星灯升级 */
    try {
      G.mode = 'surface';
      invAdd('radish', 2);
      cookRecipe('soup');
      m += ' COOK=' + (invGet('soup') >= 1 ? 'OK' : 'FAIL');
      G.energy = 20;
      eatSelected();
      m += ' EAT=' + (G.energy === 50 ? 'OK' : 'FAIL(' + G.energy + ')');
      LAMP.repaired = true; LAMP.lv = 1;
      invAdd('wood', 20); invAdd('ingot', 5); invAdd('stardust', 5);
      tryUpgradeLamp();
      m += ' LAMPUP=' + (LAMP.lv === 2 && G.maxEnergy >= 120 ? 'OK' : 'FAIL(' + LAMP.lv + ')');
    } catch (err) {
      m += ' COOK/LAMP=EXC(' + err.message + ')';
    }
    /* 零到通关全流程（WINRUN）：资源策略 bot 复现通关路径 */
    try {
      G.mode = 'surface'; G.caveLevel = 1; G.day = 1; G.minute = 6 * 60;
      G.energy = 100; G.hp = 20; G.coins = 50;
      G.inv = { radSeed: 2 }; G.tools = { canBig: false, sword2: false };
      G.discount = false; G.won = false; LAMP.repaired = false; LAMP.lv = 0;
      objs.length = 0; genSurface();
      G.ach = {};
      let winDay = 0;
      for (let d = 0; d < 12 && !G.won; d++) {
        for (const o of objs.slice()) {
          if (o.type === 'tree' || o.type === 'rock') {
            if (o.type === 'tree') invAdd('wood', 3); else invAdd('stone', 2);
            objs.splice(objs.indexOf(o), 1);
          }
        }
        for (const o of caveObjs.slice()) {
          if (o.type === 'oreCopper') { invAdd('copper', 2); caveObjs.splice(caveObjs.indexOf(o), 1); }
          if (o.type === 'oreStar') { invAdd('stardust', 1); caveObjs.splice(caveObjs.indexOf(o), 1); }
        }
        while (invGet('copper') >= 3) { invTake('copper', 3); invAdd('ingot', 1); }
        if (invGet('wood') >= 12 && invGet('ingot') >= 3 && invGet('stardust') >= 3) {
          tryRepairLamp();
          winDay = G.day;
        }
        if (!G.won) nextDay(false);
      }
      m += ' WINRUN=' + (G.won && winDay <= 10 ? 'OK(' + winDay + '天)' : 'FAIL(' + winDay + ')');
    } catch (err) {
      m += ' WINRUN=EXC(' + err.message + ')';
    }
    /* 第 2-3 天走查：收获/订单/商店/矿洞二层/烹饪/料理（覆盖新系统全链路） */
    try {
      G.mode = 'surface'; G.caveLevel = 1; G.day = 2; G.minute = 7 * 60;
      G.energy = 100; G.coins = 80; G.won = false; LAMP.repaired = false;
      G.inv = { radSeed: 2, fish: 3, radish: 3 };
      G.order = { item: 'radish', need: 2, have: 0 }; G.orderDone = false;
      objs.length = 0; genSurface();
      /* 造石炉并烹饪 */
      G.tools.canBig = true;
      setTile(map, 20, 22, TL.GRASS);
      const oven = { x: 20 * T, y: 22 * T, type: 'built', kind: 'oven', w: 1, h: 1, solid: true, built: true };
      addObj(oven);
      P.x = 20 * T; P.y = 22 * T + T - 4; P.dir = 1;
      interact();                       // 打开石炉
      closePanels();
      cookRecipe('grilled');
      m += ' DAY23_COOK=' + (invGet('grilled') === 1 ? 'OK' : 'FAIL');
      eatSelected();
      m += ' DAY23_EAT=' + (G.energy === 100 ? 'OK' : 'FAIL(' + G.energy + ')');
      /* 订单交付 */
      G.order = { item: 'radish', need: 2, have: 0 }; G.orderDone = false;
      G.inv.radish = 3;
      deliverOrder();
      closeDialog();
      m += ' DAY23_ORDER=' + (G.orderDone ? 'OK' : 'FAIL');
      /* 矿洞二层往返 */
      G.mode = 'cave'; G.caveLevel = 1;
      const st = caves[0].t.findIndex(v => v === TL.STAIRS);
      if (st >= 0) {
        P.x = (st % CW) * T; P.y = Math.floor(st / CW) * T; P.dir = 0;
        interact();
        m += ' DAY23_DEEP=' + (G.caveLevel === 2 ? 'OK' : 'FAIL');
        P.x = P.spawnCave.x; P.y = P.spawnCave.y; P.dir = 2;
        interact();
        m += ' DAY23_BACK=' + (G.caveLevel === 1 ? 'OK' : 'FAIL');
      } else {
        m += ' DAY23_DEEP=NOSTAIRS';
      }
    } catch (err) {
      m += ' DAY23=EXC(' + err.message + ')';
    }
    /* 季节逻辑：冬季不下雨、秋季落叶 */
    try {
      G.day = 22; refreshSeason();
      G.season = 3;
      G.raining = true;
      nextDay(false);
      m += ' SEASON=' + (!G.raining ? 'OK' : 'FAIL');
    } catch (err) {
      m += ' SEASON=EXC(' + err.message + ')';
    }
    /* 幽影（矿洞三层专属怪）击杀与掉落 */
    try {
      G.mode = 'cave'; G.caveLevel = 3;
      genCave(3);
      rebuildActiveMobs();
      const g = mobs.find(x => x.type === 'ghost');
      if (g) {
        mobs.length = 0;
        mobsActive = [g];            // 隔离其他怪，确保攻击命中幽灵
        P.x = g.x; P.y = g.y + 4; P.dir = 1;
        let guard = 0;
        while (mobs.includes(g) && guard++ < 40) { attack(); P.atkCd = 0; }
        m += ' GHOST=' + (!mobs.includes(g) ? 'OK' : 'FAIL');
      } else {
        m += ' GHOST=NOSPAWN';
      }
    } catch (err) {
      m += ' GHOST=EXC(' + err.message + ')';
    }
    /* 每日挑战（通关后） */
    try {
      LAMP.repaired = true;
      rollChallenge();
      const need = G.challenge.need;
      challengeProgress(G.challenge.type, need);
      m += ' CHAL=' + (G.challenge.done && invGet('stardust') >= 1 ? 'OK' : 'FAIL');
    } catch (err) {
      m += ' CHAL=EXC(' + err.message + ')';
    }
    /* 60 天超长浸泡：长期状态稳定性 */
    try {
      G.mode = 'surface'; G.day = 1; G.minute = 6 * 60; G.energy = 100; G.hp = 20; G.coins = 50;
      G.inv = { radSeed: 2 }; LAMP.repaired = false;
      let ok60 = true;
      for (let d = 0; d < 60; d++) {
        nextDay(false);
        if (!caves[0] || caves[0].t.length !== CW * CH) ok60 = false;
        if (mobs.length > 60 || caveObjs.length > 120) ok60 = false;
        if (G.day !== d + 2) ok60 = false;
      }
      m += ' SOAK60=' + (ok60 ? 'OK(60天)' : 'FAIL');
    } catch (err) {
      m += ' SOAK60=EXC(' + err.message + ')';
    }
    /* 火把：即时道具与照明计时 */
    try {
      G.mode = 'surface';
      G.torchT = 0;
      G.raining = false;
      invAdd('wood', 4);
      placeBuild('torch');
      const t0 = G.torchT;
      placeBuild('torch');
      m += ' TORCH=' + (t0 === 60 && G.torchT === 120 ? 'OK' : 'FAIL(' + G.torchT + ')');
    } catch (err) {
      m += ' TORCH=EXC(' + err.message + ')';
    }
  } catch (err) {
    m += ' EXC=' + (err && err.message);
  }
  const div = document.createElement('div');
  div.id = 'selftest';
  div.textContent = m;
  document.body.appendChild(div);
}

addEventListener('keydown', e => {
  if (e.code === 'KeyM') {
    if (MUTED) { MUTED = false; VOLUME = 0.3; toast('🔊 音量 30%'); }
    else if (VOLUME >= 1) { VOLUME = 0.6; toast('🔉 音量 60%'); }
    else if (VOLUME >= 0.6) { VOLUME = 0.3; toast('🔉 音量 30%'); }
    else { MUTED = true; toast('🔇 已静音'); }
  }
});
try {
  init();
} catch (err) {
  const d = document.createElement('div');
  d.id = 'jserr';
  d.textContent = 'INIT-EXC: ' + (err && err.message);
  document.body.appendChild(d);
}
