// 一键补血（12-11 老板：平时不在战斗里，先用精灵补，精灵的气不够了再吃肉）。
// 精灵 = 装备上的法术（status.magics，S 消息 J），平时用发 MU（server common/gmsv_server_recv.c:2043 GmsvServer_MU_recv
//   → magic/magic.c MAGIC_Use；补血精灵 MAGIC_Recovery 战斗外也能用，气不够服务端不给用）。
// 肉 = 包里说明写着“耐久力…回复”、名字以“肉”结尾（或肉的图号 24000~24044，同 ai_setting.ts meatToDrop）的道具，发 ID（同双击道具，目标 0 自己 / 1~5 宠物）。
// 原版的 field：0 哪里都能用、1 只在战斗里、2 只在平时；target：0 只能给自己、1 自己宠物队友都行、6 不含自己、7 只给队友。
// 一次补一下，等服务端回了新的耐久力再决定下一下；补满、没东西可用或补不动了就停。
import type { StatusStore, Magic, Item } from '../net/status.ts';

const has = (s: string, ...w: string[]) => w.every((x) => s.includes(x));
const healMemo = (memo: string) => has(memo, '耐久力') && /回复|恢复/.test(memo);

export interface QuickHealDeps {
  status: StatusStore;
  inBattle: () => boolean;
  useMagic: (slot: number, target: number) => void;
  useItem: (slot: number, target: number) => void;
  say: (t: string) => void;
}

/** 谁要补：人物 target 0，宠物 target 1~5（倒下的宠物不补，要复活药） */
function wounded(s: StatusStore): { target: number; name: string; hp: number; max: number }[] {
  const out: { target: number; name: string; hp: number; max: number }[] = [];
  const p = s.player;
  if (p.maxHp && (p.hp ?? 0) > 0 && (p.hp ?? 0) < p.maxHp) out.push({ target: 0, name: p.name ?? '自己', hp: p.hp ?? 0, max: p.maxHp });
  s.pets.forEach((pt, i) => { if (pt && pt.hp > 0 && pt.hp < pt.maxHp) out.push({ target: i + 1, name: pt.freeName || pt.name, hp: pt.hp, max: pt.maxHp }); });
  return out;
}
const okTarget = (t: number, target: number) => (target === 0 ? t === 0 || t === 1 : t === 1);   // 宠物只能用“给别人也行”的

let running = false;
export async function quickHeal(d: QuickHealDeps) {
  if (running) return;
  if (d.inBattle()) { d.say('战斗里不能用一键补血，用战斗里的精灵、道具'); return; }
  const s = d.status;
  if (!wounded(s).length) { d.say('人物和宠物的耐久力都是满的'); return; }
  running = true;
  let magicN = 0, meatN = 0, stuck = 0;
  try {
    for (let guard = 0; guard < 40; guard++) {
      if (d.inBattle()) break;
      const w = wounded(s);
      if (!w.length) break;
      // 先补血最少（按比例）的那个
      w.sort((a, b) => a.hp / a.max - b.hp / b.max);
      let done = false;
      for (const who of w) {
        const mg = s.magics.find((m): m is Magic => !!m && m.field !== 1 && healMemo(m.memo) && okTarget(m.target, who.target) && m.mp <= (s.player.mp ?? 0));
        if (mg) { d.useMagic(mg.slot, who.target); magicN++; done = true; break; }
        const meat = (s.items as (Item | null)[]).find((it, i): it is Item => !!it && i >= 9 && it.field !== 1 && (it.name.endsWith('肉') || (it.gfx >= 24000 && it.gfx <= 24044)) && healMemo(it.memo) && okTarget(it.target, who.target));
        if (meat) { d.useItem(meat.slot, who.target); meatN++; done = true; break; }
      }
      if (!done) break;
      // 等服务端回新的耐久力（最多 1.5 秒）；没变就算补不动
      const before = JSON.stringify(wounded(s).map((x) => [x.target, x.hp]));
      const t0 = performance.now();
      while (performance.now() - t0 < 1500) {
        await new Promise((r) => setTimeout(r, 120));
        if (JSON.stringify(wounded(s).map((x) => [x.target, x.hp])) !== before) break;
      }
      if (JSON.stringify(wounded(s).map((x) => [x.target, x.hp])) === before) { if (++stuck >= 2) break; } else stuck = 0;
      await new Promise((r) => setTimeout(r, 250));
    }
  } finally { running = false; }
  const left = wounded(s);
  const used = [magicN ? `精灵 ${magicN} 次` : '', meatN ? `肉 ${meatN} 块` : ''].filter(Boolean).join('、');
  if (!magicN && !meatN) d.say('没有能用的补血精灵（或气不够），包里也没有回耐久力的肉');
  else if (!left.length) d.say(`补满了（用了${used}）`);
  else {
    const hasMagic = s.magics.some((m) => !!m && m.field !== 1 && healMemo(m.memo));
    d.say(`用了${used}，还没补满：${left.map((x) => `${x.name} ${x.hp}/${x.max}`).join('、')}（${hasMagic ? '精灵的气不够了，肉也吃完了' : '没装补血精灵，肉也吃完了'}）`);
  }
}
