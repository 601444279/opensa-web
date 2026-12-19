import { POKEDEX_PETS, specialKind, type PokedexPet } from './auto_catch.ts';
import type { Item } from '../net/status.ts';
import type { Circuit } from '../net/session.ts';

// 0129 circuitBit 的存档位，和签池展示顺序无关。
export const circuitIds = [4,1232,1235,1233,1234,910,965,1133,800,1075,725,1076,
  1253,1254,1278,1277,4008,4009,4010,4011,135,136,55,56,1049,1182,1177,150];

type Route = { pet: PokedexPet; source: string; trans: number; text: string; bit?: number; axe?: boolean; tier?: number; price?: number };
function routes(village: number): Route[] {
  const out: Route[] = [];
  for (const pet of POKEDEX_PETS) {
    const how = pet.how ?? [];
    const kind = specialKind(pet);
    // 补抓包括五兄弟人龙。只在任务地图出现的也列入，普通野宠偶尔在丛林出没的不计。
    const gated = pet.zones.length && pet.zones.every(z => z.fl === 7025 || z.fl === 61000);
    if (!kind && !gated && !how.some(h => h.questId || h.tier || h.source === '来吉卡' || h.source === '图鉴奖励')) continue;
    const min = pet.minTrans ?? 0;
    const entrances = how.filter(h => h.entrance);
    for (const z of pet.zones) {
      const source = z.fl === 7025 ? '饲养丛林' : z.fl === 61000 ? '焦热之地' : kind === 1 ? '稀有野宠' : kind ? '特殊地图' : '普通野外';
      const entry = entrances.find(h => h.fl === (z.fl === 7025 ? 7001 : 704));
      out.push({ pet, source, trans: Math.max(min, z.fl === 61000 ? 5 : 0), text: z.label + ' ' + (entry?.text ?? '') });
    }
    for (const h of how) {
      if (h.entrance || (!h.source && !h.fl)) continue;
      const source = h.source ?? (h.questId ? '任务补抓' : h.kind === 'item' ? '道具遇敌' : '任务与活动');
      // 单机事件脚本里的额外限制。可提前领取、仅限制出战的赠宠按实际获得算。
      const eventGate = pet.no === 170 ? 3 : pet.no === 1192 ? 6 :
        pet.no === 1164 || (pet.no >= 2061 && pet.no <= 2065) ? 5 : 0;
      const trans = h.byVillage ? (h.byVillage[village] ?? (new Set(h.byVillage).size === 1 ? h.byVillage[0] : Infinity)) :
        h.questTrans ?? h.trans ?? (h.kind === 'item' ? min : eventGate);
      out.push({ pet, source, trans, text: h.text, bit: h.questBit, axe: h.axe, tier: h.tier, price: h.price });
      if (pet.no === 777 && source === '使者赠送') out.push({ pet, source: '转生赠送', trans, text: h.text });
    }
  }
  return out;
}

export function collection(turn: number, lit: (p: PokedexPet) => boolean, items: (Item | null)[], state?: Circuit) {
  const village = [1,2,4,8].findIndex(mask => mask & (state?.village ?? 0));
  const all = routes(village);
  const sources = [...new Set(all.map(r => r.source))];
  const order = ['三等签', '二等签', '一等签', '来吉卡', '任务补抓', '图鉴奖励'];
  sources.sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  const group = (name: string, list: Route[]) => {
    const open = list.filter(r => r.trans <= turn && (!r.axe || ((state?.cardState ?? 0) & 4096)));
    const pets = [...new Set(open.map(r => r.pet))];
    const missing = pets.filter(p => !lit(p));
    const added = missing.filter(p => turn > 0 && !open.some(r => r.pet === p && r.trans < turn));
    const later = list.filter(r => r.trans > turn && !pets.includes(r.pet));
    const next = Math.min(...later.map(r => r.trans));
    const count = pets.length - missing.length;
    const status = !pets.length ? Number.isFinite(next) ? next + '转开放' : '待核对出生村'
      : missing.length ? count + '/' + pets.length : '已集齐 ' + count;
    return { name, open, pets, missing, added, later, count, status };
  };
  const total = group('全部缺宠', all);
  const groups = sources.map(s => group(s, all.filter(r => r.source === s)));
  const tickets = groups.filter(g => g.open[0]?.tier).map(g => {
    const { tier = 0, price = 0 } = g.open[0];
    const itemName = '长毛象签·' + g.name.slice(0,2);
    const held = items.reduce((n,i) => n + (i && (i.name === itemName || i.name2 === itemName) ? Math.max(1, i.pile || 1) : 0), 0);
    // 伙伴点亮不消耗本角色保底。只要还缺，就按本角色未抽齐的数量算最坏情况。
    const left = g.pets.filter(p => !((state?.seen ?? 0) & (1 << circuitIds.indexOf(p.no)))).length;
    const repeats = ((state?.pity ?? 0) >> (2 * (tier - 1))) & 3;
    const draws = g.missing.length ? Math.max(0, left * 3 - (left === g.pets.length ? 2 : repeats)) : 0;
    const buy = Math.max(0, draws - held);
    return { ...g, itemName, held, draws, buy, repeats, cost: buy * price, left };
  });
  const reserve = tickets.reduce((sum,t) => sum + t.cost, 0);
  const summary = (points = state?.points) => {
    const advice = tickets.every(t => !t.missing.length) ? '本转签宠已集齐' :
      reserve ? (state ? '' : '保守估算 · ') + '换签预留 ' + reserve + ' 分' : '背包里的签已够';
    if (points == null) return advice;
    return advice + (points < reserve ? ' · 还差 ' + (reserve - points) + ' 分' : ' · 可换装备 ' + (points - reserve) + ' 分');
  };
  return { total, groups, tickets, reserve, summary };
}

export function exchangeHint(c: ReturnType<typeof collection>, points: number) {
  return [c.summary(points), ...c.groups.filter(g => g.name.endsWith('签')).map(g => {
    const t = c.tickets.find(t => t.name === g.name);
    if (!t || !t.missing.length) return g.name + ' · ' + g.status;
    return g.name + ' · 缺' + g.missing.length + '种，最多' + t.draws + '抽，已有' + t.held + '张，' +
      (t.buy ? '再换' + t.buy + '张（' + t.cost + '分）' : '先用背包里的签');
  })].join('\n');
}
