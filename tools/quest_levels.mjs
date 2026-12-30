const checkGuides = process.argv.includes('--check-guides');
import activities from '../game/src/data/quest_activities.json' with {type:'json'};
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
const { QUESTS, QuestPanel } = await import(resolve(ROOT, 'game/src/ui/quest.ts'));
function stopsOf(q) {
  const keys = new Set(), stops = new Map(), samples = new Map();
  let start = null;
  let seed = 148, roundTrans = 0;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const run = (on, extra = {}) => {
    const c = {
      end: (n) => { keys.add(`e${n}`); return on.has(`e${n}`); },
      now: (n) => { keys.add(`n${n}`); return on.has(`n${n}`); },
      has: (s) => { keys.add(`h${s}`); return on.has(`h${s}`); },
      count: (s) => { keys.add(`h${s}`); return on.has(`h${s}`) ? 99 : 0; },
      palaceCount: (n) => { keys.add(`i${n}`); return Number(on.has(`i${n}`)); },
      pure80: !!floors.pure80, trans: roundTrans, prof: 0, gold: 100000, learnride: 0,
        name: '', companion: null, compHas: () => '', seen: () => false, equipped: () => false,
      memo: () => [], pets: [], level: 140, floor: 1000, x: 0, y: 0, hp: 1, maxHp: 1, ...extra,
    };
    let st; try { st = q.state(c); } catch (error) { if (checkGuides) throw error; return; }
    const w = st?.step?.where;
    if (w && (st.kind === 'doing' || st.kind === 'todo')) {
      const key = `${w.floor},${w.x},${w.y}`;
      stops.set(key, w);
      if (checkGuides) samples.set(key, { c, step: st.step });
      if (on.size === 0) start = w;
    }
  };
  if (checkGuides) {
    // 单靠事件和物品开关采不到职业、养成、装备资格和室内分支。
    if(q.id.startsWith('activity-pet-')) for(const order of activities.orders.filter(o=>q.id==='activity-pet-'+o.floor)){
      // 不同委托和剩余目标的捕捉区不同，包含准备交单的情况。
      for(let mask=0;mask<1<<order.targets.length;mask++){
        const pets=order.targets.flatMap((t,k)=>mask&(1<<k)?Array(t.count).fill({petId:t.id,orderOk:true}):[]);
        for(const flags of [['e4'],['e4','n40']])run(new Set(flags), {floor:order.floor,has:n=>n===order.name,pets});
      }
    }
    if(q.id==='activity-banquet'){
      for(const ready of [0,1,2,3])run(new Set(),{banquet:true,has:()=>ready>=2,
        palaceCount:id=>Number(ready===3 || ready>0 && id<12500)});
    }
    if(q.id==='lj165'){
      for(const floor of [5106,9355,9356,9357])run(new Set(['e4']),{floor,x:floor===9356?7:1,y:floor===9356?23:6});
      for(const n of [0,1,2,3])run(new Set(['e4','e25','e27','e29','e30','n165']),{
        palaceCount:id=>Number([2391,...[2393,2394,2392].slice(0,n)].includes(id))});
    }
    if(q.id==='pureBrother') for(const item of [0,1986,1987,1988])
      for(const event of [145,148]) run(new Set(['e4','n'+event]),{palaceCount:id=>Number(id===item)});
    if(q.id==='pureShrine') for(const floor of [31603,31606,31609,31610]){
      for(let n=0;n<=4;n++)run(new Set(),{floor,palaceCount:id=>Number(id>=2528&&id<2528+n)});
    }
    if(q.id==='pureOle'){
      for(let n=0;n<=4;n++)run(new Set(['n227','h指引信'+n]));
      run(new Set(['h觐见书','h双鱼宫钥匙']));
      run(new Set(['e227','h觐见书','h双鱼宫钥匙']));
      run(new Set(['e227','e236','h双鱼宫钥匙']));
      const base=['e227','e236'];
      for(const floor of [51001,51003,51005])run(new Set(base),{floor});
      run(new Set([...base,'n228']),{floor:51103});
      const herbs=['郁草芯','烟黄根','鱼皮枝','水蓝叶','泪云芽','慧灵原'];
      for(let n=0;n<=6;n++)run(new Set([...base,'n228','n235',...herbs.slice(0,n).map(s=>'h'+s)]),{floor:51105});
    }
    if(q.id==='pureGan') {
      for(const items of [['手电筒'],['加加村旅游指南'],['乌鲁力村旅游指南'],['柯奥海底隧道通行指南'],
        ['柯奥海底隧道通行指南','玛丽娜丝庄园旅游指南'],['布伊比的牙'],['借据'],['借据','讦谯龙写的信']])
        run(new Set(['e4',...items.map(s=>'h'+s)]));
      for(const petId of [961,953,962])run(new Set(['e4']),{pets:[{petId,level:79}]});
    }
    if(q.id==='pure138') for(let n=0;n<=4;n++)
      run(new Set(['e4','n138','h唤蛇之石',...[...'地水火风'].slice(0,n).map(s=>'h'+s+'蛇之鳞')]));
    if(q.id==='pure213'){
      const base=['e4','e81','e112','e116','e186'];
      run(new Set([...base,'n213','i22855']),{floor:7523});
      for(const items of [[],[22847],[22848],[22849],[22849,22850,22851,22852,22853],
        [22854],[22854,12122,12118],[22854,12122,12118,12070],[22854,12700],[22854,12700,12752],
        [22854,12700,12752,12208,12144,12212,12064],[22854,12700,12752,12903],[22856],[22855]])
        run(new Set(items.length?[...base,'n213']:base),{palaceCount:id=>Number(items.includes(id))});
      for(const level of [50,79]){
        const pets=[{petId:215,level}];
        run(new Set([...base,'e213']),{carriedPets:pets,ownPets:pets});
      }
    }
    if(q.id==='pure195'){
      for(const [floor,x,y] of [[8121,20,32],[8122,23,67],[8123,22,70],[8123,75,73],[8123,14,8]])
        for(const items of [[21630],[21630,21633],[21630,21633,21632]])
          run(new Set(['e4','e81','e186','n223']),{floor,x,y,palaceCount:id=>Number(items.includes(id))});
    }
    if(q.id==='pure199')for(const point of [[40,16,13],[31501,11,26],[1214,43,37],[5001,20,20],[31301,29,12],[3020,13,15],[4020,13,15],[10103,32,33]])
      run(new Set(['e4','e31','e48']),{sideSpots:[...Array(69).fill(0),...point]});
    const full = Array(5).fill(20 * 0x8421);
    const pets = [0,1,2].map(trans => ({name:'凯比',level:100,trans}));
    for (const prof of [1,2,3]) run(new Set(), { end:()=>true, trans:6, gear:0xff0000, prof, profLevel:26 });
    for (const trans of [0,5]) run(new Set(), { end:n=>n!==180, trans, pets, maley:full });
    if (q.id === 'tpet2') run(new Set(), { end:()=>true, trans:5, pets, maley:full });
    if (q.id === 'activity-reception') run(new Set(), {floor:887,x:59,y:15});
    if (q.id === 'activity-angel') {
      for (const [id,floor] of [158,160,162,164].entries()) {
        const active={angel:[id+1,2],has:s=>!s.endsWith('牙'),now:()=>true,end:()=>true};
        run(new Set(), {...active,now:()=>false,end:()=>false});
        run(new Set(), active);
        run(new Set(), {...active,count:()=>5});
        run(new Set(), {...active,floor});
        run(new Set(), {...active,has:()=>true});
      }
      for (const zoo of [false,true]) for (let n=0; n<=3; n++) for (const floor of [1000,60201]) {
        run(new Set(), {angel:[2,2],has:s=>!s.endsWith('牙'),now:k=>k===224,end:k=>k===207&&zoo,
          pets:[221,242,322].slice(0,n).map(petId=>({petId})),floor});
      }
      run(new Set(), {angel:[3,3]});
    }
    if (q.id === 'pure199') for (let n=0;n<=5;n++)
      run(new Set(['e4','e31','e48','e199','n200']),{pets:[91,92,93,94,95].slice(0,n).map(petId=>({petId,orderOk:true}))});
    if (q.id === 'pure200') run(new Set(['e4','e199','e206']), {palaceCount:id=>Number(id!==21787)});
    if (q.id === 'pure198') for (const n of [0,21637,21638])
      run(new Set(['e4','e81','e186','e196','e197','n198','i21639','i21640','i21641','i'+n]), {prof:1});
    if (q.id === 'pure185') for(let n=0;n<=5;n++)
      for(const pets of [[],[44,23,88,766,252].map(petId=>({petId,level:1}))])
        for(const spirits of [[],['e39','e42','e46']])
          run(new Set(['e4','e40','e81','e48','n185',...spirits]), {trans:2,pets,palaceCount:id=>Number(id<21475+n)});
    if (q.id === 'pure193') {
      // 喊入口咒语、两次战斗胜利才分别进入这三张地图，指引只从当前落脚点开始。
      for(const [floor,x,y] of [[7600,159,139],[80,1,7],[78,12,18],[79,13,9]])
        run(new Set(['n221']), {floor,x,y,end:n=>n!==222});
      for(const level of [10,20,36,66,70]) run(new Set(['n221']), {
        end:n=>![221,222].includes(n),pets:[{petId:1216,level}],floor:level===20?110:1000});
    }
  }
  roundTrans = 6; run(new Set()); roundTrans = 0;
  run(new Set());
  for (let round = 0; round < 4; round++) {
    const k = [...keys], before = keys.size;
    const n = k.length <= 12 ? 1 << k.length : 4096;
    for (let i = 0; i < n; i++) {
      const on = new Set();
      k.forEach((key, j) => { if (k.length <= 12 ? (i >> j) & 1 : random() < 0.5) on.add(key); });
      for (const t of [0, 5, 6]) { roundTrans = t; run(on); }
    }
    if (keys.size === before) break;
  }
  // 还不能接的（要先做完前一个任务）没有“全没做”那一步：拿找到的第一个地方当起点
  return { start: start ?? [...stops.values()][0] ?? null, stops: [...stops.values()], samples };
}
if (checkGuides) {
  globalThis.location = { port: '5180' };
  const { World } = await import('../game/src/world/world.ts');
  const world = new World();
  const original = globalThis.fetch;
  globalThis.fetch = async () => ({ json: async () => floors });
  try { await world.loadFloors(); } finally { globalThis.fetch = original; }
  if (!world.floors) throw Error('传送表加载失败');
  const panel = Object.assign(Object.create(QuestPanel.prototype), {
    currentFloor: () => 1000, floorName: f => world.floorName(f),
    ctx: () => ({}),
  });
  let count = 0, failed = 0, tasks = 0;
  for (const q of QUESTS) {

    const { stops, samples } = stopsOf(q);
    if (stops.length) tasks++;
    else { failed++; console.log('未采到坐标', q.id); }
    for (const w of stops) {
      count++;
      const { c, step } = samples.get([w.floor,w.x,w.y].join());
      panel.ctx = () => c;
      panel.currentFloor = () => c.floor;
      panel.got = true;
      panel.pure80 = world.pure80;
      panel.status = {items:[],sideSpots:c.sideSpots};
      panel.rows = () => [{q,s:q.state(c)}];
      for (const compact of [true, false]) {
        let button, sent, navigation;
        panel.onGuide = (f,x,y,label,id) => {
          sent = [f,x,y,id];
          panel.supplies(f,x,y,id);
          navigation = world.navigateTo(f,x,y,label,!!id);
        };
        panel.appendGuide({append: b => { button = b; }}, step, compact, q.id);
        button.onclick();
        await navigation;
        if (!navigation || !world.nav || sent?.join() !== [w.floor,w.x,w.y,q.id].join()) throw Error(q.id + ' 前往按钮未传出目标');
      }
      const m = await map(w.floor);
      const from = c.floor;
      let error = !m ? '缺地图' : w.x < 0 || w.y < 0 || w.x >= m.w || w.y >= m.h ? '越界'
        : w.floor !== from && !world.nextFloor(from,w.floor) ? '无传送路径' : '';
      if (!error) {
        world.map = { ...m, floor: w.floor };
        const entries = new Set(floors.warps.filter(e => e[3] === w.floor)
          .map(e => e[5]*m.w + e[4]));
        if (w.floor === 1000) entries.add(124*m.w+57);
        if (from === w.floor && c.x && c.y) entries.add(c.y*m.w+c.x);
        world.eventAt.clear();
        for (const e of world.warpsFrom(w.floor)) if (!e[6]) world.eventAt.set(e[2]*m.w+e[1],3);
        // 贝特汉的足迹在同层内室。取足迹前踩西门会去内室，取得后才按常规传送表出洞。
        // 两段都要有路，不能仅凭内室落脚点判定可达。
        if (q.id==='pure198' && w.floor===8119 && w.x===48 && w.y===52) {
          world.self={gx:16,gy:36};
          if (!world.farPath(entries)) throw Error('沉睡洞窟西门与入口隔断');
          entries.clear();
          entries.add(56*m.w+48);
        }
        // 反向寻路，检查至少一个落脚点与目标邻格相通。
        error = '周围无法站立';
        for (const [dx,dy] of [...DIRS,[0,0],...DIRS.map(([x,y])=>[2*x,2*y])]) {
          const gx=w.x+dx, gy=w.y+dy;
          if (!world.idleWalkable(gx,gy)) continue;
          world.self={gx,gy};
          if (world.farPath(entries)) { error=''; break; }
          error = '入口与目标隔断';
        }
      }
      if (error) { failed++; console.log(error, q.id, w.floor, w.x, w.y, w.who); }
    }
  }
  console.log({definitions:QUESTS.length,tasks,count,clicks:count*2,failed});
  process.exit(failed ? 1 : 0);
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
