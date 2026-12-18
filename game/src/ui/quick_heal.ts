// 一键补血（12-11 老板：平时不在战斗里，先用精灵补，精灵的气不够了再吃肉；12-15 老板：补所有人，包括出战宠、骑宠和伙伴）。
// 精灵 = 装备上的法术（status.magics，S 消息 J），平时用发 MU（server common/gmsv_server_recv.c:2043 GmsvServer_MU_recv
//   → magic/magic.c MAGIC_Use；补血精灵 MAGIC_Recovery 战斗外也能用，气不够服务端不给用）。
// 肉 = 包里说明写着“耐久力…回复”、名字以“肉”结尾（或肉的图号 24000~24044，同 ai_setting.ts meatToDrop）的道具，发 ID（同双击道具）。
// 目标照原版 ID 包：0 自己、1~5 第几只宠物（出战的、骑着的、休息的都算）、6~10 第几个队友（server Callfromcli_Util_getTargetCharaindex）。
// 原版的 field：0 哪里都能用、1 只在战斗里、2 只在平时；target：0 只能给自己、1 自己宠物队友都行、6 不含自己、7 只给队友。
// 护士那边（会弹窗、收钱的）由服务端补丁 0083 处理：你当队长找护士，全队连宠物一起补，钱算你头上。
// 12-16 老板：伙伴算自己人，全队一起补。服务端补丁 0097 让战斗外的精灵、肉能用在队里任何人和任何人的宠物上（target 11 起 = 11 + 队里第几个*5 + 宠物栏），
//   所以这里把全队的精灵和肉放一起用：每次挑全队血最少（按比例）的那个，先找有气的精灵（先他主人，再别人），没有再找肉。
// 一次补一下，等服务端回了新的耐久力再决定下一下；补满、没东西可用或补不动了就停。
// 12-17 老板：一键补血也帮着吃气力药。血补完再补气：人物（你和伙伴，宠物没有气）谁的气不满，从全队包里挑回气的道具
//   （说明里有“气N”、或气力回复药、气力肉这类）喂给他，挑最接近缺口、不浪费的那份；战斗里才能用的不算。战后自动补也喝，补到八成。精灵补血先用气，所以补气放最后。
import type { StatusStore, Magic, Item } from '../net/status.ts';

const has = (s: string, ...w: string[]) => w.every((x) => s.includes(x));
const healMemo = (memo: string) => has(memo, '耐久力') && /回复|恢复/.test(memo);

/** 一个出手补血的人：用他自己的精灵和包里的肉 */
export interface Healer {
  /** 说结果时叫他什么（你自己写“你”） */
  name: string;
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
type Unit = { owner: number; pet: number; name: string; hp: number; max: number };
function wounded(hs: Healer[], upTo = 1): Unit[] {
  const out: Unit[] = [];
  const low = (hp: number, max: number) => hp > 0 && hp < max && hp < Math.ceil(max * upTo);   // 倒下的不补，要复活药
  hs.forEach((h, o) => {
    const p = h.status.player;
    if (p.maxHp && low(p.hp ?? 0, p.maxHp)) out.push({ owner: o, pet: -1, name: h.name, hp: p.hp ?? 0, max: p.maxHp });
    h.status.pets.forEach((pt, i) => { if (pt && low(pt.hp, pt.maxHp)) out.push({ owner: o, pet: i, name: pt.freeName || pt.name, hp: pt.hp, max: pt.maxHp }); });
  });
  return out.sort((a, b) => a.hp / a.max - b.hp / b.max);
}
/** caster 补 u 时发的 target：自己 0、自己宠物 1~5、队友 6~10、队友的宠物 11 + 队里第几个*5 + 宠物栏（补丁 0097）；不在一个队里给 null */
function targetFor(c: Healer, owner: Healer, pet: number): number | null {
  if (c === owner) return pet < 0 ? 0 : pet + 1;
  const idx = c.status.party.findIndex((m) => !!m && m.name === owner.status.player.name);
  if (idx < 0) return null;
  return pet < 0 ? 6 + idx : 11 + idx * 5 + pet;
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
/** 气不满的人物：第几个人、缺多少 */
function lowMp(hs: Healer[], upTo = 1): { owner: number; name: string; mp: number; max: number }[] {
  const out: { owner: number; name: string; mp: number; max: number }[] = [];
  hs.forEach((h, o) => {
    const p = h.status.player, mp = p.mp ?? 0, max = p.maxMp ?? 0;
    if (max && (p.hp ?? 0) > 0 && mp < max && mp < Math.ceil(max * upTo)) out.push({ owner: o, name: h.name, mp, max });
  });
  return out.sort((a, b) => a.mp / a.max - b.mp / b.max);
}

let running = false;
/** 一键补血 / 战后自动补血正在进行（原地遇敌等它补完再开下一场） */
export function healing(): boolean { return running; }
export async function quickHeal(d: QuickHealDeps) {
  if (running) return;
  const upTo = d.upTo ?? 1, hs = d.healers;
  if (d.inBattle()) { if (!d.auto) d.say('战斗里不能用一键补血，用战斗里的精灵、道具'); return; }
  if (!wounded(hs, upTo).length && !lowMp(hs, upTo).length) { if (!d.auto) d.say('大家的耐久力和气都是满的（人物、宠物、伙伴）'); return; }
  running = true;
  const used = hs.map(() => ({ magic: 0, meat: 0, mpItem: 0 }));
  try {
    let stuck = 0;
    for (let guard = 0; guard < 80; guard++) {
      if (d.inBattle()) break;
      const w = wounded(hs, upTo);
      if (!w.length) break;
      let done = false;
      for (const u of w) {
        const owner = hs[u.owner];
        const order = [owner, ...hs.filter((h) => h !== owner)];   // 先他主人自己出手，再别人
        for (const kind of ['magic', 'meat'] as const) {
          for (const c of order) {
            const t = targetFor(c, owner, u.pet);
            if (t === null) continue;
            const s = c.status;
            if (kind === 'magic') {
              const mg = s.magics.find((m): m is Magic => !!m && m.field !== 1 && healMemo(m.memo) && okTarget(m.target, t) && m.mp <= (s.player.mp ?? 0));
              if (mg) { c.useMagic(mg.slot, t); used[hs.indexOf(c)].magic++; done = true; break; }
            } else {
              const meat = (s.items as (Item | null)[]).find((it, i): it is Item => !!it && i >= 9 && it.field !== 1 && isMeat(it) && healMemo(it.memo) && okTarget(it.target, t));
              if (meat) { c.useItem(meat.slot, t); used[hs.indexOf(c)].meat++; done = true; break; }
            }
          }
          if (done) break;
        }
        if (done) break;
      }
      if (!done) break;
      // 等服务端回新的耐久力（最多 1.5 秒）；连着两次没变就算补不动
      const snap = () => JSON.stringify(wounded(hs).map((x) => [x.owner, x.pet, x.hp]));
      const before = snap();
      const t0 = performance.now();
      while (performance.now() - t0 < 1500) {
        await new Promise((r) => setTimeout(r, 120));
        if (snap() !== before) break;
      }
      if (snap() === before) { if (++stuck >= 2) break; } else stuck = 0;
      await new Promise((r) => setTimeout(r, 250));
    }
    // 补气：一次喂一份，等服务端回新的气再决定下一份
    stuck = 0;
    // 12-17 老板：战后自动补也喝气力药（补到和补血一样的几成）
    for (let guard = 0; guard < 40; guard++) {
      if (d.inBattle()) break;
      const low = lowMp(hs, upTo);
      if (!low.length) break;
      let done = false;
      for (const u of low) {
        const owner = hs[u.owner], need = u.max - u.mp;
        let best: { c: Healer; it: Item; t: number; gain: number } | null = null;
        for (const c of [owner, ...hs.filter((h) => h !== owner)]) {
          const t = targetFor(c, owner, -1);
          if (t === null) continue;
          (c.status.items as (Item | null)[]).forEach((it, i) => {
            if (!it || i < 9 || it.field === 1 || !okTarget(it.target, t)) return;
            const gain = mpGain(it);
            if (!gain) return;
            // 不超过缺口的里挑最大的；都超过就挑最小的
            const better = !best || (gain <= need ? best.gain > need || gain > best.gain : best.gain > need && gain < best.gain);
            if (better) best = { c, it, t, gain };
          });
        }
        if (best) { const b = best as { c: Healer; it: Item; t: number }; b.c.useItem(b.it.slot, b.t); used[hs.indexOf(b.c)].mpItem++; done = true; break; }
      }
      if (!done) break;
      const snap = () => JSON.stringify(lowMp(hs).map((x) => [x.owner, x.mp]));
      const before = snap();
      const t0 = performance.now();
      while (performance.now() - t0 < 1500) {
        await new Promise((r) => setTimeout(r, 120));
        if (snap() !== before) break;
      }
      if (snap() === before) { if (++stuck >= 2) break; } else stuck = 0;
      await new Promise((r) => setTimeout(r, 250));
    }
  } finally { running = false; }
  const lines = hs.map((h, i) => {
    const u = used[i];
    const x = [u.magic ? `精灵 ${u.magic} 次` : '', u.meat ? `肉 ${u.meat} 块` : '', u.mpItem ? `回气道具 ${u.mpItem} 个` : ''].filter(Boolean).join('、');
    return x ? `${h.name}用了${x}` : '';
  }).filter(Boolean);
  if (d.auto && !lines.length) return;   // 战后自动补：什么都没补成就不说话，免得原地遇敌时每场都刷一句
  const left = wounded(hs, upTo), leftMp = lowMp(hs, upTo);
  const head = left.length ? `还没补到${upTo < 1 ? '八成' : '满'}：` + left.map((x) => `${x.name} ${x.hp}/${x.max}`).join('、') : upTo < 1 ? `都补到${Math.round(upTo * 10)}成以上了` : '全都补满了';
  const why = left.length && !d.inBattle() ? '（全队的补血精灵气不够、也没有回耐久力的肉了）' : '';
  const mpTail = leftMp.length ? `；气还缺：${leftMp.map((x) => `${x.name} ${x.mp}/${x.max}`).join('、')}（没有回气道具了）` : '';
  d.say(`${d.auto ? '战后自动补血' : '一键补血'}：${head}${mpTail}${lines.length ? `（${lines.join('；')}）` : why}`);
}
