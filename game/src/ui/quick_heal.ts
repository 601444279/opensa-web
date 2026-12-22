// 战斗外全队补血：先用肉和耐久力回复药，再用精灵，缺气无法继续治疗才回气。
// 精灵 = 装备上的法术（status.magics，S 消息 J），平时用发 MU（server common/gmsv_server_recv.c:2043 GmsvServer_MU_recv
//   → magic/magic.c MAGIC_Use；补血精灵 MAGIC_Recovery 战斗外也能用，气不够服务端不给用）。
// 肉 = 包里说明写着“耐久力…回复”、名字以“肉”结尾（或肉的图号 24000~24044，同 ai_setting.ts meatToDrop）的道具，发 ID（同双击道具）。
// 目标照原版 ID 包：0 自己、1~5 第几只宠物（出战的、骑着的、休息的都算）、6~10 第几个队友（server Callfromcli_Util_getTargetCharaindex）。
// 原版的 field：0 哪里都能用、1 只在战斗里、2 只在平时；target：0 只能给自己、1 自己宠物队友都行、6 不含自己、7 只给队友。
// 护士那边（会弹窗、收钱的）由服务端补丁 0083 处理：你当队长找护士，全队连宠物一起补，钱算你头上。
// 12-16 老板：伙伴算自己人，全队一起补。服务端补丁 0097 让战斗外的精灵、肉能用在队里任何人和任何人的宠物上（target 11 起 = 11 + 队里第几个*5 + 宠物栏），
// 同一类补给优先照顾血量比例最低的目标，等服务端确认后重新判断。
import { hasMedicineWater, medicineMeat, trialMeat } from './meat_keep.ts';
import type { StatusStore, Magic, Item } from '../net/status.ts';

const has = (s: string, ...w: string[]) => w.every((x) => s.includes(x));
const healMemo = (memo: string) => has(memo, '耐久力') && /回复|恢复/.test(memo);

/** 一个出手补血的人：用他自己的精灵和包里的肉 */
export interface Healer {
  status: StatusStore;
  useMagic: (slot: number, target: number) => void;
  useItem: (slot: number, target: number) => void;
}

export interface QuickHealDeps {
  /** 全队（伙伴在前，你最后） */
  healers: Healer[];
  inBattle: () => boolean;
  say: (t: string) => void;
  /** 补到几成就停（默认 1 = 补满）。12-15 老板：战斗后自动补，补到八成以上就够 */
  upTo?: number;
  /** 战后自动补：没人要补就不说话，说的话短一点 */
  auto?: boolean;
}

/** 要补的一个：第几个人（owner）的人物（pet = -1）或第几只宠物 */
type Unit = { owner: number; pet: number; hp: number; max: number };
function wounded(hs: Healer[], upTo = 1): Unit[] {
  const out: Unit[] = [];
  const low = (hp: number, max: number) => hp > 0 && hp < max && hp < Math.ceil(max * upTo);   // 倒下的不补，要复活药
  hs.forEach((h, o) => {
    const p = h.status.player;
    if (p.maxHp && low(p.hp ?? 0, p.maxHp)) out.push({ owner: o, pet: -1, hp: p.hp ?? 0, max: p.maxHp });
    h.status.pets.forEach((pt, i) => { if (pt && low(pt.hp, pt.maxHp)) out.push({ owner: o, pet: i, hp: pt.hp, max: pt.maxHp }); });
  });
  return out.sort((a, b) => a.hp / a.max - b.hp / b.max);
}
/** 手动用道具和一键补血共用的队伍目标编号（服务端补丁 0097）。 */
export function partyTarget(idx: number, pet = -1): number {
  return pet < 0 ? 6 + idx : 11 + idx * 5 + pet;
}

/** caster 补 u 时发的 target：自己 0、自己宠物 1~5、队友 6~10、队友的宠物 11 + 队里第几个*5 + 宠物栏（补丁 0097）；不在一个队里给 null */
function targetFor(c: Healer, owner: Healer, pet: number): number | null {
  if (c === owner) return pet < 0 ? 0 : pet + 1;
  const idx = c.status.party.findIndex((m) => !!m && m.name === owner.status.player.name);
  if (idx < 0) return null;
  return partyTarget(idx, pet);
}
/** 精灵/肉的 target 能不能给这个人用：自己用 0、1；宠物（自己的、队友的）用 1、6；队友用 1、6、7 */
const okTarget = (t: number, target: number) => (target === 0 ? t === 0 || t === 1 : target >= 6 && target <= 10 ? t === 1 || t === 6 || t === 7 : t === 1 || t === 6);
const isMeat = (it: Item) => it.name.endsWith('肉') || (it.gfx >= 24000 && it.gfx <= 24044);
/** 回气道具回多少气（说明里的“气N”；写成“气力N前後回复”的也认）；不是回气道具返回 0 */
function mpGain(it: Item): number {
  if (healMemo(it.memo) && !/气/.test(it.memo)) return 0;
  const m = /气(?:力)?\s*(\d+)/.exec(it.memo) ?? (/气力/.test(it.name) ? /(\d+)/.exec(it.memo) : null);
  return m ? +m[1] : 0;
}
/** 只给能继续治疗当前伤员的施法者补气，保留原先按缺口选药的规则。 */
function refill(hs: Healer[], caster: Healer): boolean {
  const p = caster.status.player;
  const need = (p.maxMp ?? 0) - (p.mp ?? 0);
  if (need <= 0 || !p.hp) return false;
  let best: { c: Healer; slot: number; target: number; gain: number } | undefined;
  for (const c of [caster, ...hs.filter(h => h !== caster)]) {
    const target = targetFor(c, caster, -1);
    if (target === null) continue;
    for (const it of c.status.items.slice(9)) {
      if (!it || it.field === 1 || !okTarget(it.target, target)) continue;
      const gain = mpGain(it);
      if (!gain) continue;
      if (!best || (gain <= need ? best.gain > need || gain > best.gain : best.gain > need && gain < best.gain))
        best = { c, slot: it.slot, target, gain };
    }
  }
  if (!best) return false;
  best.c.useItem(best.slot, best.target);
  return true;
}

let running = false;
let pending = false;
/** 一键补血 / 战后自动补血正在进行（原地遇敌等它补完再开下一场） */
export function healing(): boolean { return running || pending; }
// 逃跑拆队后按实际归队情况重新取名单。正在补血时等上一轮结束，避免请求被吞。
export function afterBattleHeal(valid: () => boolean, waiting: () => boolean, heal: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let deadline = 0;
  function attempt() {
    timer = undefined;
    pending = false;
    if (!valid()) return;
    if (running || (waiting() && Date.now() < deadline)) {
      pending = true;
      timer = setTimeout(attempt, 250);
      return;
    }
    heal();
  }
  return (initial: boolean) => {
    if (timer && !initial) return;
    if (timer) clearTimeout(timer);
    pending = true;
    if (initial) deadline = Date.now() + 6000;
    timer = setTimeout(attempt, initial ? 1500 : 500);
  };
}

export async function quickHeal(d: QuickHealDeps) {
  if (running) return;
  const upTo = d.upTo ?? 1, hs = d.healers;
  if (d.inBattle()) { if (!d.auto) d.say('战斗中无法一键补血'); return; }
  running = true;
  let healed = false;
  try {
    let stuck = 0;
    for (let guard = 0; guard < 80; guard++) {
      if (d.inBattle()) break;
      const w = wounded(hs, upTo);
      if (!w.length) break;
      let done = false;
      const snap = () => JSON.stringify([wounded(hs, upTo), hs.map(h => h.status.player.mp)]);
      const before = snap();
      // 先检查全队同类资源，避免第一个伤员用不了道具就抢先喝气力药。
      choose: for (const kind of ['meat', 'medicine', 'magic', 'refill'] as const) {
        if (kind === 'medicine' && d.auto) continue;
        for (const u of w) {
          const owner = hs[u.owner];
          for (const c of [owner, ...hs.filter(h => h !== owner)]) {
            const t = targetFor(c, owner, u.pet);
            if (t === null) continue;
            const s = c.status;
            if (kind === 'magic' || kind === 'refill') {
              const mp = s.player.mp ?? 0;
              const mg = s.magics.find((m): m is Magic => !!m && m.field !== 1 && healMemo(m.memo) &&
                okTarget(m.target, t) && (kind === 'magic' ? m.mp <= mp : m.mp > mp && m.mp <= (s.player.maxMp ?? 0)));
              if (!mg) continue;
              if (kind === 'magic') c.useMagic(mg.slot, t);
              else if (!refill(hs, c)) continue;
            } else {
              const supply = s.items.find((it, i): it is Item => !!it && i >= 9 && it.field !== 1 &&
                (kind === 'meat' ? isMeat(it) && !trialMeat(it.name) && !(medicineMeat(it.name, it.memo) && hasMedicineWater(s.items)) : it.name === '耐久力回复药') && healMemo(it.memo) && okTarget(it.target, t));
              if (!supply) continue;
              c.useItem(supply.slot, t);
            }
            done = true;
            break choose;
          }
        }
      }
      if (!done) break;
      const t0 = performance.now();
      while (performance.now() - t0 < 1500 && snap() === before && !d.inBattle())
        await new Promise(r => setTimeout(r, 120));
      if (snap() === before) { if (++stuck >= 2) break; } else stuck = 0;
      if (w.some(u => {
        const s = hs[u.owner].status;
        return ((u.pet < 0 ? s.player.hp : s.pets[u.pet]?.hp) ?? 0) > u.hp;
      })) healed = true;
      await new Promise(r => setTimeout(r, 250));
    }
  } finally { running = false; }
  if (d.auto && !d.inBattle()) {
    const left = wounded(hs, upTo);
    if (left.length) {
      const u = left[0], s = hs[u.owner].status;
      const name = u.pet < 0 ? s.player.name : s.pets[u.pet]?.freeName || s.pets[u.pet]?.name;
      d.say(`战后还有 ${left.length} 个目标未补到${Math.round(upTo * 100)}%，${name}剩 ${u.hp}/${u.max}。请检查肉、补血精灵和气力，可按 B 用备用药。`);
    } else if (healed) d.say('战后已自动补血');
  }
}
