// 任务建议等级（12-11 老板：“刚进游戏推荐送花送贝壳，路上 1 级肯定被打死”）。
// 每个任务：先把它会去的地方都找出来（把 game/src/ui/quest.ts 里每个任务的 state() 用各种标记组合跑一遍，收集每一步的 where），
// 再从出发点（第一个岛萨姆吉尔村、第二个岛海底通路出口）走到起点、从起点走到每个地方，按地图能不能走的格子和无条件传送算真正的最短路，
// 路上经过的遇敌区（服务端 data/encount.txt，重叠时取优先级最高的那块，同 char/encount.c）里会出的怪
// （group1.txt → enemy1.txt 的等级下限、上限，要带道具才出的组不算）取最低、最高等级。
// 建议等级 = max(任务本身要求的等级, 路上怪的最高等级)。结果写进 game/src/data/quest_levels.json，客户端直接读。
//
// 用法（要先开素材服务，地图和传送表从它拿）：
//   SA_ASSET=http://127.0.0.1:5487 SA_GMSV_DATA=upstream/_run/gmsv/data node tools/quest_levels.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ASSET = process.env.SA_ASSET ?? 'http://127.0.0.1:5487';
const DATA = resolve(ROOT, process.env.SA_GMSV_DATA ?? 'upstream/_run/gmsv/data');
const OUT = resolve(ROOT, 'game/src/data/quest_levels.json');

// ---------- 服务端遇敌表 ----------
const gbk = new TextDecoder('gbk');
const lines = (f) => gbk.decode(readFileSync(resolve(DATA, f))).split(/\r?\n/).map((l) => l.split('#')[0]).filter((l) => l.trim());
const enemyLv = new Map();   // enemy1.txt：名字,战术,条件,编号,模板,等级下限,等级上限,…
for (const l of lines('enemy1.txt')) { const p = l.split(','); const id = +p[3]; if (id) enemyLv.set(id, [+p[5], +p[6]]); }
const groupLv = new Map();   // group1.txt：名字,组号,要带的道具,不能带的道具,怪1..怪10,…
for (const l of lines('group1.txt')) {
  const p = l.split(','); const gid = +p[1];
  if (!gid || (p[2] !== '' && +p[2] !== -1)) continue;   // 要带道具才出的（活动组）不算
  let lo = 999, hi = 0;
  for (let i = 4; i < 14; i++) { const e = enemyLv.get(+p[i]); if (e) { lo = Math.min(lo, e[0]); hi = Math.max(hi, e[1]); } }
  if (hi) groupLv.set(gid, [lo, hi]);
}
const zones = new Map();     // 地图 → [{x1,y1,x2,y2,z,lo,hi}]  encount.txt：编号,地图,x1,y1,x2,y2,遇敌率下限,上限,最多几只,优先级,组1..10,机率1..10
for (const l of lines('encount.txt')) {
  const p = l.split(',').map((t) => t.trim());
  const fl = +p[1]; if (!fl || !(+p[7] > 0)) continue;
  let lo = 999, hi = 0;
  for (let i = 10; i < 20; i++) { const g = groupLv.get(+p[i]); if (g && +p[i + 10] > 0) { lo = Math.min(lo, g[0]); hi = Math.max(hi, g[1]); } }
  if (!hi) continue;
  const [x1, x2] = [+p[2], +p[4]].sort((a, b) => a - b), [y1, y2] = [+p[3], +p[5]].sort((a, b) => a - b);
  if (!zones.has(fl)) zones.set(fl, []);
  zones.get(fl).push({ x1, y1, x2, y2, z: +p[9] || 0, lo, hi });
}
function zoneAt(fl, x, y) {
  let best = null;
  for (const z of zones.get(fl) ?? []) if (x >= z.x1 && x <= z.x2 && y >= z.y1 && y <= z.y2 && (!best || z.z > best.z)) best = z;
  return best;
}

// ---------- 地图和传送 ----------
const floors = await (await fetch(`${ASSET}/api/floors.json`)).json();
const warpsFrom = new Map();
for (const e of floors.warps) { if (!warpsFrom.has(e[0])) warpsFrom.set(e[0], []); warpsFrom.get(e[0]).push(e); }
const maps = new Map();
async function map(fl) {
  if (!maps.has(fl)) {
    const r = await fetch(`${ASSET}/api/map/${fl}.json`);
    maps.set(fl, r.ok ? (({ w, h, block }) => ({ w, h, block }))(await r.json()) : null);
  }
  return maps.get(fl);
}
const DIRS = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
/** 一张图上从 (sx,sy) 出发的最短路树（不踩别的传送格，斜着走两边都要能走，同 world.ts） */
async function bfs(fl, sx, sy) {
  const m = await map(fl); if (!m) return null;
  const { w, h, block } = m, ok = (x, y) => x >= 0 && y >= 0 && x < w && y < h && block[y * w + x] === 0;
  const warp = new Set((warpsFrom.get(fl) ?? []).map((e) => e[2] * w + e[1]));
  const prev = new Int32Array(w * h).fill(-1), dist = new Int32Array(w * h).fill(-1), q = new Int32Array(w * h);
  let hd = 0, tl = 0; const s = sy * w + sx; prev[s] = s; dist[s] = 0; q[tl++] = s;
  while (hd < tl) {
    const k = q[hd++], x = k % w, y = (k / w) | 0;
    if (warp.has(k) && k !== s) continue;   // 踩上传送格就走了，不从这里往外扩
    for (const [dx, dy] of DIRS) {
      const nx = x + dx, ny = y + dy, n = ny * w + nx;
      if (prev[n] !== -1 || !ok(nx, ny)) continue;
      if (dx && dy && (!ok(x + dx, y) || !ok(x, y + dy))) continue;
      prev[n] = k; dist[n] = dist[k] + 1; q[tl++] = n;
    }
  }
  return { w, prev, dist };
}
const pathTiles = (t, k) => { const out = []; while (t.prev[k] !== k) { out.push(k); k = t.prev[k]; } return out; };

/** 从 a 走到 b 旁边（NPC 那格本身走不上去），返回路上遇敌的最低、最高等级和经过的地图；走不通返回 null */
async function route(a, b) {
  // 按走的格数做最短路：状态是“落在某张图的某一格”
  const key = (f, x, y) => `${f},${x},${y}`;
  const best = new Map([[key(a.floor, a.x, a.y), { d: 0, from: null }]]);
  const open = [{ f: a.floor, x: a.x, y: a.y, d: 0 }];
  const seen = new Set();
  let goal = null;
  while (open.length) {
    open.sort((p, q) => p.d - q.d);
    const cur = open.shift(), ck = key(cur.f, cur.x, cur.y);
    if (seen.has(ck)) continue; seen.add(ck);
    if (goal && cur.d >= goal.d) break;
    const t = await bfs(cur.f, cur.x, cur.y); if (!t) continue;
    if (cur.f === b.floor) {
      let bk = -1, bd = 1e9;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = (b.y + dy) * t.w + (b.x + dx); if (b.x + dx >= 0 && t.dist[k] >= 0 && t.dist[k] < bd) { bd = t.dist[k]; bk = k; } }
      if (bk >= 0 && (!goal || cur.d + bd < goal.d)) goal = { d: cur.d + bd, at: ck, tile: bk };
    }
    for (const e of warpsFrom.get(cur.f) ?? []) {
      const k = e[2] * t.w + e[1]; if (t.dist[k] < 0) continue;
      const nk = key(e[3], e[4], e[5]), nd = cur.d + t.dist[k] + 1;
      if ((best.get(nk)?.d ?? 1e9) <= nd) continue;
      best.set(nk, { d: nd, from: ck, tile: k, f: cur.f }); open.push({ f: e[3], x: e[4], y: e[5], d: nd });
    }
    if (seen.size > 400) break;   // 太远的就不找了
  }
  if (!goal) return null;
  // 倒着走回去，把每一段格子过一遍遇敌区
  let lo = 999, hi = 0; const via = [];
  const scan = async (f, sx, sy, tile) => {
    const t = await bfs(f, sx, sy);
    for (const k of pathTiles(t, tile)) { const z = zoneAt(f, k % t.w, (k / t.w) | 0); if (z) { lo = Math.min(lo, z.lo); hi = Math.max(hi, z.hi); if (!via.includes(f)) via.push(f); } }
  };
  let ck = goal.at, tile = goal.tile;
  for (;;) {
    const [f, x, y] = ck.split(',').map(Number);
    await scan(f, x, y, tile);
    const b2 = best.get(ck); if (!b2?.from) break;
    tile = b2.tile; ck = b2.from;
  }
  return { lo: hi ? lo : 0, hi, via, steps: goal.d };
}

// ---------- 找每个任务会去哪 ----------
globalThis.document = new Proxy({}, { get: () => () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} }, append() {}, appendChild() {} }) });
globalThis.window = globalThis; globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
const { QUESTS } = await import(resolve(ROOT, 'game/src/ui/quest.ts'));
function stopsOf(q) {
  const keys = new Set(), stops = new Map();
  let start = null;
  const run = (on) => {
    const c = {
      end: (n) => { keys.add(`e${n}`); return on.has(`e${n}`); },
      now: (n) => { keys.add(`n${n}`); return on.has(`n${n}`); },
      has: (s) => { keys.add(`h${s}`); return on.has(`h${s}`); },
      count: (s) => { keys.add(`h${s}`); return on.has(`h${s}`) ? 99 : 0; },
      memo: () => [], pets: [], level: 140, floor: 1000, x: 0, y: 0, hp: 1, maxHp: 1,
    };
    let st; try { st = q.state(c); } catch { return; }
    const w = st?.step?.where;
    if (w && (st.kind === 'doing' || st.kind === 'todo')) { stops.set(`${w.floor},${w.x},${w.y}`, w); if (on.size === 0) start = w; }
  };
  run(new Set());
  for (let round = 0; round < 4; round++) {
    const k = [...keys], before = keys.size;
    const n = k.length <= 12 ? 1 << k.length : 4096;
    for (let i = 0; i < n; i++) {
      const on = new Set();
      k.forEach((key, j) => { if (k.length <= 12 ? (i >> j) & 1 : Math.random() < 0.5) on.add(key); });
      run(on);
    }
    if (keys.size === before) break;
  }
  // 还不能接的（要先做完前一个任务）没有“全没做”那一步：拿找到的第一个地方当起点
  return { start: start ?? [...stops.values()][0] ?? null, stops: [...stops.values()] };
}

const island2 = (f) => f === 200 || f === 201 || (f >= 3000 && f < 5000);
const ORIGIN1 = { floor: 1000, x: 57, y: 124, who: '萨姆吉尔村' }, ORIGIN2 = { floor: 200, x: 174, y: 402, who: '海底通路出口' };
const out = {};
for (const q of QUESTS) {
  const { start, stops } = stopsOf(q);
  if (!start) continue;
  const origin = island2(start.floor) ? ORIGIN2 : ORIGIN1;
  let lo = 999, hi = 0, unknown = 0; const via = new Set();
  for (const [a, b] of [[origin, start], ...stops.filter((s) => s !== start).map((s) => [start, s])]) {
    const r = await route(a, b);
    if (!r) { unknown++; continue; }
    if (r.hi) { lo = Math.min(lo, r.lo); hi = Math.max(hi, r.hi); }
    r.via.forEach((f) => via.add(f));
  }
  out[q.id] = { need: q.level, suggest: Math.max(q.level, hi), lo: hi ? lo : 0, hi, via: [...via].map((f) => floors.names[f] ?? String(f)), stops: stops.length, unknown };
  console.log(q.id, q.title, JSON.stringify(out[q.id]));
}
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
console.log('写好', OUT);
