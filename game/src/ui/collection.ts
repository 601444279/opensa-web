import { POKEDEX_PETS, specialKind, type PokedexPet } from './auto_catch.ts';
import type { Item } from '../net/status.ts';
import type { Circuit } from '../net/session.ts';

// 0129 circuitBit 的存档位，和签池展示顺序无关。
export const circuitIds = [4,1232,1235,1233,1234,910,965,1133,800,1075,725,1076,
  1253,1254,1278,1277,4008,4009,4010,4011,135,136,55,56,1049,1182,1177,150,324,784,813];

type Route = { pet: PokedexPet; source: string; trans: number; text: string; bit?: number; axe?: boolean };
function routes(village: number): Route[] {
  const out: Route[] = [];
  for (const pet of POKEDEX_PETS) {
    const how = pet.how ?? [];
    const kind = specialKind(pet);
    // 补抓包括五兄弟人龙。只在任务地图出现的也列入，普通野宠偶尔在丛林出没的不计。
    const gated = pet.zones.length && pet.zones.every(z => z.fl === 7025 || z.fl === 61000);
    if (!kind && !gated && !how.some(h => h.questId || h.source === '神社积分抽奖' || h.source === '来吉卡' || h.source === '图鉴奖励')) continue;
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
      out.push({ pet, source, trans, text: h.text, bit: h.questBit, axe: h.axe });
      if (pet.no === 777 && source === '使者赠送') out.push({ pet, source: '转生赠送', trans, text: h.text });
    }
  }
  return out;
}

export function collection(turn: number, lit: (p: PokedexPet) => boolean, items: (Item | null)[], state?: Circuit) {
  const village = [1,2,4,8].findIndex(mask => mask & (state?.village ?? 0));
  const all = routes(village);
  const sources = [...new Set(all.map(r => r.source))];
  const order = ['神社积分抽奖', '来吉卡', '任务补抓', '图鉴奖励'];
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
  const summary = () => {
    const pool = groups.find(g => g.name === '神社积分抽奖');
    const progress = pool?.missing.length ? '本转神社还缺 ' + pool.missing.length + ' 种宠物' : '本转神社宠物已集齐';
    const held = items.reduce((n, i) => n + (i?.name.startsWith('长毛象签·') && i.name !== '长毛象签·没中' ? i.pile || 1 : 0), 0);
    return progress + (state?.points == null ? '' : ' · ' + state.points + '积分可抽' + Math.floor(state.points / 20) + '次') +
      (held ? ' · 旧签' + held + '张' : '');
  };
  return { total, groups, summary };
}
