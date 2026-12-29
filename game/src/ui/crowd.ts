// M11 热闹的大陆（12-11 老板定；12-17 老板：人物随机、队伍随机、带的宠物和骑宠全随机、动作状态全部随机，就是营造热闹）。
// 只在老板当前画面附近生成“路人”：纯网页端画，不进服务端、不挡路；村里多、野外少、洞窟稀；普通路人点一下说话，村镇摊主打开游戏服货单。
// 不要私服那套特效、称号、发光坐骑——只用原版的人物造型、两张骑宠表（server char_base.c ridePetTable 的 9 种老骑宠；12-17 老板说只看到老虎，补上 _NEW_RIDEPETS 那 16 种：庄园宠帖拉所伊朵、左迪洛斯、巴朵兰恩，三种鸡，白虎等，每个人物骑上去的造型取 RideNoList）、原版野外宠物。
// 地图上的接口在 world/world.ts「路人」一节（fake*），id 一律 crowd 开头。
import { plazas, stallOffsets } from './plazas.ts';
import type { VillageMarket } from './market.ts';
import type { World } from '../world/world.ts';
import { ACT, DIRS } from '../world/world.ts';
import { skey } from '../store.ts';
import RIDES from '../data/crowd_rides.json' with { type: 'json' };
import DEX from '../data/encounter.json' with { type: 'json' };
import SPRITES from '../data/crowd_animations.json' with { type: 'json' };
const animated = new Set(SPRITES);
const mounts = new Set(DEX.pets.filter(p => p.ride).map(p => p.gfx));

const KEY = 'sa.crowd';
let on = true;
try { on = localStorage.getItem(skey(KEY)) !== '0'; } catch { /* 无痕模式 */ }

const rnd = (n: number) => Math.floor(Math.random() * n);
const pick = <T,>(a: readonly T[]): T => a[rnd(a.length)];
const chance = (p: number) => Math.random() < p;
const SLEEP_SPR = 100553;   // 头上打呼（原版 SPR_sleep）

// ---------- 长相 ----------
/** 建角色能选的 12 个人物 × 4 种颜色（100000 + 第几个人物*20 + (颜色-1)*5） */
const LOOKS: number[] = [];
for (let who = 0; who < 12; who++) for (let c = 0; c < 4; c++) LOOKS.push(100000 + who * 20 + c * 5);
/** 骑宠表：人物造型 → 能骑的 [骑上后的造型, 宠物造型] */
const RIDE_BY_CHAR = new Map<number, number[][]>();
for (const [ride, ch, pet] of RIDES as number[][]) {
  if (!LOOKS.includes(ch) || !mounts.has(pet) || !animated.has(ride)) continue;
  const l = RIDE_BY_CHAR.get(ch) ?? []; l.push([ride, pet]); RIDE_BY_CHAR.set(ch, l);
}
const PET_NAME = new Map(DEX.pets.map(p => [p.gfx, p.name]));
const PET_LIST = [...PET_NAME.keys()].filter(g => animated.has(g));

// ---------- 名字 ----------
const N1 = ['小', '阿', '大', '老', '飞天', '无敌', '快乐', '石器', '乌力', '疾风', '烈火', '流水', '大地', '月光', '星星', '甜甜', '呆呆', '酷酷', '暴走', '萨姆', '渔村', '森林', '草原', '黄金', '白银', '黑夜', '彩虹', '闪电', '温柔', '迷路的'];
const N2 = ['石头', '猫', '狗狗', '老虎', '龙', '兔', '月', '星', '雨', '风', '豆豆', '糖糖', '贝贝', '阿飞', '花', '虾', '鱼', '猎人', '剑客', '少年', '少女', '勇者', '旅人', '骑士', '大叔', '公主', '王子', '胖子', '包子', '馒头'];
const N3 = ['', '', '', '', '酱', '哥', '妹', '王', '侠', '控', '仔', '儿', '88', '01', '丶', '★', '~'];
function randomName(used: Set<string>): string {
  for (let i = 0; i < 20; i++) {
    const n = (chance(0.25) ? pick(N2) + pick(N2) : pick(N1) + pick(N2)) + pick(N3);
    if (n.length <= 8 && !used.has(n)) { used.add(n); return n; }
  }
  return `旅人${rnd(1000)}`;
}

// ---------- 说的话 ----------
type Kind = 'town' | 'room' | 'field' | 'cave';
const SAY: Record<string, string[]> = {
  town: ['今天去哪儿练级好呢', '肉又涨价了……', '有人组队去打怪吗～', '这村子的夕阳真好看', '刚抓到一只 1 级的，开心！', '等朋友上线中', '谁知道护士在哪？', '我的宠物又升级啦', '包包满了，先去卖东西', '听说北边有好东西'],
  room: ['这里人好少', '老板，再来一份！', '歇会儿再出发', '屋里真暖和'],
  field: ['这里的怪好多', '差一点就升级了！', '小心，那边的怪很凶', '血不多了，先补一下', '抓宠中，别抢哦', '走了好远的路……'],
  cave: ['里面好黑……', '小心脚下', '前面好像有大家伙', '火把快烧完了', '这层走到底了吗？'],
  pet: ['我家{pet}可爱吧', '{pet}又饿了', '别看{pet}小，打架可凶了', '{pet}，跟紧点！', '溜{pet}中～'],
  ride: ['骑着{pet}兜风真舒服', '{pet}跑得可快了', '想骑？自己去抓一只吧'],
  afk: ['zzz……', '（挂机中，勿扰）', '……嗯？刚才睡着了', '（发呆中）'],
  sit: ['走累了，坐一会儿', '风好舒服', '等人中……', '今天运气不错'],
  greet: ['你好呀！', '嗨～', '欢迎欢迎', '一起加油吧！', '你的宠物好帅'],
  team: ['跟上跟上', '队长等等我！', '下一站去哪？', '大家血都够吗？'],
};
const CHATS: [string, string][] = [
  ['你练到几级了？', '快 30 级了！'], ['一会儿去打 Boss 吗？', '好啊，叫上大家'], ['你的宠物哪抓的？', '北边草原，运气好'],
  ['借我点钱呗', '你上次的还没还！'], ['这把武器多少钱？', '不贵不贵'], ['明天还来吗？', '老时间老地方'],
  ['听说要更新了', '真的假的？'], ['刚才那只好难抓', '用绳子啊'], ['肚子饿了', '去吃顿好的'],
];
let market: VillageMarket;
let activeStalls: number[] = [];

type State = 'battle' | 'wander' | 'idle' | 'afk' | 'sit' | 'emote' | 'stall' | 'shopper' | 'chat';
interface Person {
  id: string; name: string; gfx: number; stall?: number;
  ridePet?: number;              // 骑着的宠物造型（说话用）
  pet?: { id: string; gfx: number; prev: { x: number; y: number } | null };
  lead: Person | null;           // 组队：跟着谁走（null = 自己是队长或单人）
  team: Person[];                // 队长才有：队员
  state: State; until: number;   // 这个状态到什么时候换
  anchor: { x: number; y: number };
  target: { x: number; y: number } | null;
  prev: { x: number; y: number } | null;   // 上一步站的格（后面的人、宠物踩这里）
  browsing?: Person;            // 正在走向或停下看货的摊主
  partner?: Person;              // 聊天对象
  greetAt: number; sayAt: number;
}

let world: World | null = null;
let addChat: (t: string) => void = () => {};
let people: Person[] = [];
let floor = -1, kind: Kind | null = null, kindToken = 0;
let seq = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const names = new Set<string>();

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
const dirTo = (from: { x: number; y: number }, to: { x: number; y: number }) =>
  DIRS.findIndex(([dx, dy]) => dx === Math.sign(to.x - from.x) && dy === Math.sign(to.y - from.y));

/** 画面里该有几个人（村里多野外少洞窟稀） */
function want(k: Kind): number {
  switch (k) {
    case 'town': return 14;
    case 'field': return 8;
    case 'room': return 2;
    case 'cave': return 4;
  }
}

function clearAll() {
  world?.fakeClear();
  people = []; names.clear();
}

/** 在自己附近 [r0, r1] 格的圈里找一块空地 */
function freeCell(v: { x: number; y: number; w: number; h: number }, r0: number, r1: number): { x: number; y: number } | null {
  const w = world!;
  for (let i = 0; i < 40; i++) {
    const x = v.x + rnd(2 * r1 + 1) - r1, y = v.y + rnd(2 * r1 + 1) - r1;
    if (dist({ x, y }, v) < r0) continue;
    if (x < 1 || y < 1 || x >= v.w - 1 || y >= v.h - 1) continue;
    if (w.fakeOpen(x, y) && w.fakeRoute(v, { x, y }, true) >= 0) return { x, y };
  }
  return null;
}
function freeNear(p: { x: number; y: number }): { x: number; y: number } | null {
  for (let r = 1; r <= 2; r++) for (let i = 0; i < 12; i++) {
    const x = p.x + rnd(2 * r + 1) - r, y = p.y + rnd(2 * r + 1) - r;
    if (world!.fakeOpen(x, y) && world!.fakeRoute(p, { x, y }, true) >= 0) return { x, y };
  }
  return null;
}

function newPerson(at: { x: number; y: number }, lead: Person | null, role?: number | 'shopper'): Person | null {
  const stall = typeof role === 'number' ? role : undefined;
  const w = world!;
  const base = pick(LOOKS);
  const rides = RIDE_BY_CHAR.get(base);
  let gfx = base, ridePet: number | undefined;
  if (role == null && rides && chance(0.25)) { const r = pick(rides); gfx = r[0]; ridePet = r[1]; }
  const id = `crowd${++seq}`;
  const name = randomName(names);
  if (!w.fakeAdd(id, { x: at.x, y: at.y, dir: stall == null ? rnd(8) : 4, gfx, name, sign: stall != null ? market.sign(stall) : undefined })) return null;
  const p: Person = { id, name, gfx, ridePet, lead, team: [], stall, state: role === 'shopper' ? 'shopper' : stall != null ? 'stall' : 'idle', until: 0, anchor: { ...at }, target: null, prev: null, greetAt: 0, sayAt: performance.now() + 3000 + rnd(15000) };
  // 一部分人遛一只宠物（骑着的也可以再带一只）
  if (role == null && PET_LIST.length && chance(ridePet ? 0.15 : 0.4)) {
    const c = freeNear(at);
    const pg = pick(PET_LIST);
    if (c && w.fakeAdd(`${id}p`, { x: c.x, y: c.y, dir: rnd(8), gfx: pg, name: '' })) p.pet = { id: `${id}p`, gfx: pg, prev: null };
  }
  people.push(p);
  return p;
}

/** 生一队人（1~4 个，单人多）在 at 附近 */
function spawnGroup(at: { x: number; y: number }) {
  const k = kind ?? 'town';
  const size = chance(k === 'town' ? 0.65 : 0.45) ? 1 : 2 + rnd(k === 'cave' ? 2 : 3);
  const leader = newPerson(at, null);
  if (!leader) return;
  let last = leader;
  for (let i = 1; i < size; i++) {
    const c = freeNear(world!.fakePos(last.id) ?? at);
    if (!c) break;
    const m = newPerson(c, leader);
    if (!m) break;
    leader.team.push(m); last = m;
  }
  setState(leader, performance.now());
}

function removePerson(p: Person) {
  world?.fakeRemove(p.id);
  if (p.pet) world?.fakeRemove(p.pet.id);
  names.delete(p.name);
  people = people.filter((q) => q !== p);
  if (p.partner) { p.partner.partner = undefined; p.partner = undefined; }
}

/** 随机换一个状态（单人、队长才有状态；队员跟着队长） */
function setState(p: Person, now: number) {
  const w = world!;
  if (p.state === 'stall') { p.until = Infinity; return; }
  if (p.state === 'battle') w.fakeBattle(p.id, false);
  if (p.state === 'sit' || p.state === 'afk' || p.state === 'emote') { w.fakeAction(p.id, ACT.STAND); }
  if (p.partner) { const q = p.partner; q.partner = undefined; p.partner = undefined; q.until = now; }
  const k = kind ?? 'town';
  const solo = !p.team.length;
  // 不同地方的权重：野外洞窟走动多，村里站着、坐着、聊天多
  const opts: [State, number][] = [
    ['wander', k === 'town' ? 4 : 6],
    ['idle', 2],
    ['afk', solo ? (k === 'field' ? 2 : 1) : 0],
    ['sit', solo ? 2 : 0],
    ['emote', 1],
    ['chat', solo && k !== 'cave' ? 2 : 0],
  ];
  let r = Math.random() * opts.reduce((s, o) => s + o[1], 0), st: State = 'wander';
  for (const [s, wt] of opts) { if ((r -= wt) < 0) { st = s; break; } }
  p.state = st;
  p.until = now + 6000 + rnd(st === 'wander' ? 14000 : 20000);
  p.target = null;
  const pos = w.fakePos(p.id);
  if (!pos) return;
  if (st === 'sit') w.fakeAction(p.id, ACT.SIT);
  if (st === 'afk' && chance(0.6)) w.fakeEmotion(p.id, SLEEP_SPR);
  if (st === 'chat') {
    // 找旁边一个闲着的单人聊天，两人面对面
    const q = people.find((o) => o !== p && !o.lead && !o.team.length && !o.partner && o.state !== 'battle' && o.state !== 'stall' && o.state !== 'shopper' && dist(w.fakePos(o.id) ?? { x: -99, y: -99 }, pos) <= 3);
    if (!q) { p.state = 'idle'; return; }
    const qp = w.fakePos(q.id)!;
    p.partner = q; q.partner = p; q.state = 'chat'; q.until = p.until; q.target = null;
    w.fakeAction(q.id, ACT.STAND);
    const d = dirTo(pos, qp); if (d >= 0) { w.fakeFace(p.id, d); w.fakeFace(q.id, (d + 4) % 8); }
    const [a, b] = pick(CHATS);
    w.fakeSay(p.id, a, 3500);
    setTimeout(() => { if (q.partner === p) w.fakeSay(q.id, b, 3500); }, 2200);
  }
}

function stepToward(id: string, to: { x: number; y: number }): boolean {
  const w = world!;
  const pos = w.fakePos(id);
  if (!pos || pos.moving) return false;
  const d = w.fakeRoute(pos, to);
  return d >= 0 && w.fakeStep(id, d);
}

/** 跟着前面的人（或主人）：离开一格以上就往他上一步站的格走 */
function follow(id: string, leadId: string, leadPrev: { x: number; y: number } | null) {
  const w = world!;
  const me = w.fakePos(id), ld = w.fakePos(leadId);
  if (!me || !ld || me.moving) return;
  const gap = dist(me, ld);
  if (gap > 5) { const c = freeNear(ld); if (c) w.fakeTeleport(id, c.x, c.y); return; }
  if (gap <= 1) return;
  stepToward(id, leadPrev && dist(leadPrev, me) <= gap ? leadPrev : ld);
}

// 顾客只走路、转身，和真实购买分开。target 有值时在走，清空后驻足到 until。
function browse(p: Person, pos: { x: number; y: number; moving: boolean }, now: number) {
  if (pos.moving) return;
  const w = world!;
  if (p.target && dist(pos, p.target) === 0) {
    p.target = null;
    if (p.browsing) {
      const d = dirTo(pos, p.browsing.anchor);
      if (d >= 0) w.fakeFace(p.id, d);
    }
    p.until = now + (p.browsing ? 2500 + rnd(4500) : 600 + rnd(1500));
    return;
  }
  if (now < p.until) {
    if (p.target && chance(0.7) && !stepToward(p.id, p.target)) p.until = now;
    return;
  }
  const last = p.browsing;
  p.browsing = undefined;
  p.target = null;
  const stalls = people.filter(s => s.stall != null && s !== last && !people.some(q => q.browsing === s));
  if (stalls.length && (!last || chance(0.7))) {
    const seller = pick(stalls);
    // 站在货毯斜前方，留出正中的地图落点。
    const side = chance(0.5) ? 1 : -1;
    for (const offset of [side, -side]) {
      const x = seller.anchor.x - 1 + offset, y = seller.anchor.y + 1 + offset;
      if (!w.fakeFree(x, y) || people.some(q => q.target?.x === x && q.target.y === y)) continue;
      p.browsing = seller;
      p.target = { x, y };
      break;
    }
  }
  // 偶尔离开展台走一圈，遇到堵路也会换目标。
  if (!p.target && w.fakeFree(p.anchor.x, p.anchor.y)) p.target = p.anchor;
  p.until = now + (p.target ? 9000 : 1200);
}

function tick() {
  const w = world;
  if (!w) return;
  const v = w.fakeView();
  if (!on || !v) { market.enter(-1); floor = -1; if (!on && people.length) clearAll(); return; }
  if (v.floor !== floor) {
    // 换图：旧的路人地图那边已经清了；查这张图是村镇、野外还是洞窟
    clearAll(); floor = v.floor; kind = null;
    market.enter(plazas[floor] ? floor : -1);
    const tk = ++kindToken;
    void w.fakeFloorKind().then((r) => { if (tk === kindToken && r) kind = r.kind; });
    return;
  }
  if (!kind || v.frozen) return;   // 还没查到地图类型；战斗、开窗时不动
  const now = performance.now();
  // 普通路人随视野替换。摊主留在集市，走远再回来仍是同一个人。
  for (const p of [...people]) {
    const pos = w.fakePos(p.id);
    if (!pos || (p.stall == null && dist(pos, v) > 18)) removePerson(p);
  }
  for (const p of people) {
    if (p.lead && !people.includes(p.lead)) p.lead = null;
    if (p.team.length) p.team = p.team.filter(q => people.includes(q));
  }
  market.update();
  if (activeStalls !== market.stalls) {
    for (const p of [...people]) if (p.stall != null || p.state === 'shopper') removePerson(p);
    activeStalls = market.stalls;
  }
  const plaza = plazas[floor];
  if (plaza) {
    const slots = stallOffsets(floor);
    for (let i = 0; i < activeStalls.length && i < slots.length; i++) {
      if (people.some(p => p.stall === i)) continue;
      const [dx, dy] = slots[i];
      const x = plaza[0] + dx, y = plaza[1] + dy;
      // 进村时该格有人，等腾空再摆，不把摊位挪到玩家身边。
      if (w.fakeFree(x, y, true)) newPerson({ x, y }, null, i);
    }
    const center = { ...v, x: plaza[0], y: plaza[1] };
    const sellers = people.filter(p => p.stall != null).length;
    if (dist(center, v) <= 12 && people.filter(p => p.state === 'shopper').length < Math.min(sellers, 3 + Math.floor(sellers / 8))) {
      // 从集市沿可走的直线向外找，避免隔墙生成、走不到摊位。
      const start = rnd(4);
      for (let i = 0; i < 4; i++) {
        const [dx, dy] = DIRS[((start + i) % 4) * 2];
        let r = 1;
        while (r <= 6 && w.fakeFree(center.x + r * dx, center.y + r * dy)) r++;
        if (r <= 3) continue;
        newPerson({ x: center.x + (r - 1) * dx, y: center.y + (r - 1) * dy }, null, 'shopper');
        break;
      }
    }
  }
  // 摊主、顾客不占普通路人的名额。遇敌地图轮换单人模拟战斗。
  const n = want(kind);
  const fighters = kind === 'field' ? 2 : kind === 'cave' ? 1 : 0;
  const locals = () => people.filter(p => p.stall == null && p.state !== 'shopper');
  const first = !locals().length;
  for (let i = people.filter(p => p.state === 'battle' && p.until > now).length; i < fighters; i++) {
    let p = people.find(q => !q.lead && !q.team.length && (q.state === 'idle' || q.state === 'wander') && !w.fakePos(q.id)?.moving);
    if (!p && locals().length < n) {
      const at = freeCell(v, 3, 8);
      if (at) p = newPerson(at, null) ?? undefined;
    }
    if (!p) break;
    p.state = 'battle'; p.until = now + 16000 + rnd(18000); p.target = null;
    w.fakeAction(p.id, ACT.STAND);
    w.fakeBattle(p.id, true);
  }
  for (let i = 0; i < (first ? n : 1) && locals().length < n; i++) {
    const c = first ? freeCell(v, 3, 10) : freeCell(v, 7, 13) ?? freeCell(v, 3, 7);
    if (!c) break;
    spawnGroup(c);
  }
  for (const p of people) {
    const pos = w.fakePos(p.id);
    if (!pos) continue;
    if (p.state === 'shopper') { browse(p, pos, now); continue; }
    // 宠物跟着主人
    if (p.pet) follow(p.pet.id, p.id, p.prev);
    if (p.lead) {   // 队员：跟着前一个人
      const idx = p.lead.team.indexOf(p);
      const front = idx > 0 ? p.lead.team[idx - 1] : p.lead;
      const before = { ...pos };
      follow(p.id, front.id, front.prev);
      const after = w.fakePos(p.id);
      if (after && (after.x !== before.x || after.y !== before.y)) p.prev = before;
      continue;
    }
    if (pos.moving) continue;
    if (now >= p.until) setState(p, now);
    if (p.state === 'battle') continue;
    // 坐着的看到你走近会打招呼
    if ((p.state === 'sit' || p.state === 'idle') && dist(pos, v) <= 2 && now - p.greetAt > 30000) {
      p.greetAt = now;
      const d = dirTo(pos, v); if (d >= 0) w.fakeFace(p.id, d);
      w.fakeAction(p.id, ACT.HAND);
      w.fakeSay(p.id, pick(SAY.greet), 3000);
      const st = p.state;
      setTimeout(() => { if (p.state === st) w.fakeAction(p.id, st === 'sit' ? ACT.SIT : ACT.STAND); }, 2500);
    }
    if (p.state === 'wander') {
      if (!p.target || dist(pos, p.target) === 0 || chance(0.03)) {
        const r = kind === 'town' ? 7 : 9;
        const t = { x: p.anchor.x + rnd(2 * r + 1) - r, y: p.anchor.y + rnd(2 * r + 1) - r };
        p.target = w.fakeOpen(t.x, t.y) && dist(t, v) <= 14 ? t : null;
      }
      if (p.target && !pos.moving && chance(0.8)) {
        const before = { ...pos };
        if (stepToward(p.id, p.target)) p.prev = before; else p.target = null;
      }
    } else if (p.state === 'emote' && chance(0.08)) {
      w.fakeAction(p.id, pick([ACT.HAPPY, ACT.NOD, ACT.HAND, ACT.SAD, ACT.ANGRY]));
    } else if (p.state === 'idle' && chance(0.03)) {
      w.fakeFace(p.id, rnd(8));
    }
    // 时不时自己冒一句（聊天的另有台词）
    if (p.stall == null && now >= p.sayAt) {
      p.sayAt = now + 15000 + rnd(30000);
      if (p.state !== 'chat' && dist(pos, v) <= 12 && chance(0.5)) w.fakeSay(p.id, lineFor(p), 3500);
    }
  }
}

function lineFor(p: Person): string {
  const pet = p.ridePet ? PET_NAME.get(p.ridePet) : p.pet ? PET_NAME.get(p.pet.gfx) : undefined;
  let pool: string[];
  if (p.state === 'afk') pool = SAY.afk;
  else if (p.state === 'sit') pool = SAY.sit;
  else if (p.team.length || p.lead) pool = chance(0.5) ? SAY.team : SAY[kind ?? 'town'];
  else if (p.ridePet && pet && chance(0.5)) pool = SAY.ride;
  else if (p.pet && pet && chance(0.5)) pool = SAY.pet;
  else pool = SAY[kind ?? 'town'];
  return pick(pool).replace('{pet}', pet ?? '宠物');
}

/** 点到了路人（或他的宠物）：他朝你转过来，说一句 */
function onClick(id: string) {
  const w = world;
  if (!w) return;
  const p = people.find((q) => q.id === id || q.pet?.id === id);
  if (!p) return;
  if (p.state === 'battle') { addChat(p.name + '正在战斗中'); return; }
  const v = w.fakeView(), pos = w.fakePos(p.id);
  if (v && pos && p.stall == null && p.state !== 'sit') { const d = dirTo(pos, v); if (d >= 0) w.fakeFace(p.id, d); }
  if (p.stall != null) { market.visit(p.stall, p.name); return; }
  const t = p.pet?.id === id ? `（${PET_NAME.get(p.pet.gfx) ?? '宠物'}歪着头看你）` : lineFor(p);
  w.fakeSay(p.id, t, 3500);
  addChat(`${p.name}：${t}`);
}

export const crowd = {
  get on() { return on; },
  attach(o: { market: VillageMarket; world: World; chat: (t: string) => void }) {
    market = o.market; world = o.world; addChat = o.chat;
    world.onFakeClick = onClick;
    clearInterval(timer);
    timer = setInterval(tick, 300);
  },
  set(v: boolean) {
    on = v;
    try { localStorage.setItem(skey(KEY), v ? '1' : '0'); } catch { /* 无痕模式 */ }
    if (!v) { clearAll(); market.enter(-1); }
    floor = -1;
  },
  /** 给自动化检查用 */
  debug() { return { floor, kind, n: people.length, people: people.map((p) => ({ name: p.name, gfx: p.gfx, ride: !!p.ridePet, pet: !!p.pet, state: p.state, lead: p.lead?.name ?? '', team: p.team.length, pos: world?.fakePos(p.id) })) }; },
};
