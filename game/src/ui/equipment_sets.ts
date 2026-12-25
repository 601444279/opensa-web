import sets from '../data/equipment_sets.json' with { type: 'json' };
import { EQUIP_SLOTS } from '../net/status.ts';

// itemset6 的套装装备在道具包中以唯一显示名传输。空值只计件数。
type Suit = typeof sets[number];
const byPart = new Map<string, Suit>();
for (const suit of sets) {
  for (const part of suit.parts) byPart.set(part.name, suit);
}
export function setName(name: string) {
  const suit = byPart.get(name);
  return suit ? suit.name + '套装' : '';
}
export function hasSet(name: string) {
  const suit = byPart.get(name);
  return !!suit?.parts.some(p => p.code);
}

function effect(code: string) {
  const [key, n] = code.split(':');
  const labels: Record<string, string> = {
    FSTR: '攻击+' + n + '%', MSTR: '攻击+' + n, MTGH: '防御+' + n, MDEX: '敏捷+' + n,
    HP: '每回合回血' + n, MP: '每回合回气' + n, COUNTER: '反击+' + n + '%',
    M_POW: '职业魔法威力+' + n + '%', RESIST: '异常抗性+' + n,
    SUITDEXP: '敏捷+' + n + '%', SUITTGHP: '防御+' + n + '%', WDUCKPOWER: '额外闪避' + n + '%',
    SUITPOISON: '攻击带毒（基础' + n + '%）', M2_POW: '30%概率魔法威力+' + n + '%',
    UN_POW_M: '职业魔法减伤' + n + '%',
  };
  return labels[key] ?? '';
}

// 与 ITEM_CheckSuitEquip 一致，每套满三件独立生效，同属性取最后一件。
export function setInfo(name: string, items: readonly ({ name: string } | null)[]) {
  const suit = byPart.get(name);
  if (!suit || !hasSet(name)) return;
  const worn = items.slice(0, EQUIP_SLOTS).map(i => i?.name ?? '');
  const codes = worn.map(n => byPart.get(n));
  const required = 3;
  const count = codes.filter(s => s === suit).length;
  const active = new Map<string, string>();
  if (count >= required) for (const n of worn) {
    const code = suit.parts.find(p => p.name === n)?.code;
    if (code) active.set(code.split(':')[0], code);
  }
  const parts = suit.parts.map(({ name: part, gfx }) => ({
    part, gfx, equipped: worn.includes(part), owned: items.some(i => i?.name === part),
  }));
  const bonuses = [...new Set(suit.parts.map(p => p.code).filter(Boolean))].map(code => ({
    text: effect(code), active: active.get(code.split(':')[0]) === code,
  }));
  const status = count < required ? `还差 ${required - count} 件`
    : active.size ? '已生效' : '已达标，所穿部件无加成';
  return { title: setName(name), count, required, status, parts, bonuses };
}
