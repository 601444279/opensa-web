import sets from '../data/equipment_sets.json' with { type: 'json' };
import professions from '../data/equipment_professions.json' with { type: 'json' };
import { EQUIP_SLOTS } from '../net/status.ts';

const PROF_LABELS: Record<string, string> = { '1': '白狼勇士', '2': '暗灵法师', '3': '追猎者' };
const byProfession = new Map<string, string>();
for (const [id, names] of Object.entries(professions)) {
  const label = PROF_LABELS[id];
  if (label) for (const name of names) byProfession.set(name, label);
}

// itemset6 的套装装备在道具包中以唯一显示名传输。空值只计件数。
type Suit = typeof sets[number];
const byPart = new Map<string, Suit>();
for (const suit of sets) {
  for (const part of suit.parts) byPart.set(part.name, suit);
}
export function itemProfession(name: string) {
  return byProfession.get(name) ?? '';
}
export function equipBlockReason(item: { name: string; level: number }, job: number, level: number) {
  const required = itemProfession(item.name);
  if (required && required !== PROF_LABELS[job]) return `职业不符，仅${required}可装备`;
  return level < item.level ? `要 ${item.level} 级才能装` : '';
}
export function itemLabel(name: string) {
  const prof = itemProfession(name);
  return prof ? `${name}（${prof}专属）` : name;
}
export function setName(name: string) {
  const suit = byPart.get(name);
  if (!suit) return '';
  const prof = itemProfession(name) || suit.parts.map(p => itemProfession(p.name)).find(Boolean) || '';
  return suit.name + '套装' + (prof ? `（${prof}专属）` : '');
}
export function hasSet(name: string) {
  const suit = byPart.get(name);
  return !!suit?.parts.some(p => p.code);
}

function effect(code: string) {
  const [key, n] = code.split(':');
  const labels: Record<string, string> = {
    FTGH: '防御+' + n + '%', FDEX: '敏捷+' + n + '%', RENOCASE: '沉默抗性+' + n,
    WAST: '水中呼吸时间不减少', EA: '地水火风及咒术抗性+40',
    EARTH: '地属性+' + n, WATER: '水属性+' + n, FIRE: '火属性+' + n, WIND: '风属性+' + n,
    FSTR: '攻击+' + n + '%', MSTR: '攻击+' + n, MTGH: '防御+' + n, MDEX: '敏捷+' + n,
    HP: '每回合回血' + n, MP: '每回合回气' + n, COUNTER: '反击+' + n + '%',
    M_POW: '职业魔法威力+' + n + '%', RESIST: '异常抗性+' + n,
    SUITDEXP: '敏捷+' + n + '%', SUITTGHP: '防御+' + n + '%', WDUCKPOWER: '额外闪避' + n + '%',
    SUITPOISON: '攻击带毒（基础' + n + '%）', M2_POW: '30%概率魔法威力+' + n + '%',
    UN_POW_M: '职业魔法减伤' + n + '%',
  };
  return labels[key] ?? '';
}

// 与 ITEM_CheckSuitEquip 一致：每套凑满三件即独立生效，同套内同属性取最后一件。
export function setInfo(name: string, items: readonly ({ name: string } | null)[]) {
  const suit = byPart.get(name);
  if (!suit || !hasSet(name)) return;
  const worn = items.slice(0, EQUIP_SLOTS).map(i => i?.name ?? '');
  const codes = worn.map(n => byPart.get(n));
  const required = 3;
  const count = codes.filter(s => s === suit).length;
  const active = new Map<string, string>();
  const activeOwner = new Map<string, string>();
  if (count >= required) for (const n of worn) {
    const code = suit.parts.find(p => p.name === n)?.code;
    if (code) {
      const key = code.split(':')[0];
      active.set(key, code);
      activeOwner.set(key, n);
    }
  }
  const parts = suit.parts.map(({ name: part, gfx, code, turn }) => {
    const key = code ? code.split(':')[0] : '';
    return {
      part, gfx, turn,
      equipped: worn.includes(part),
      owned: items.some(i => i?.name === part),
      bonus: code ? effect(code) : '',
      bonusActive: !!key && activeOwner.get(key) === part,
    };
  });
  const bonuses = [...new Set(suit.parts.map(p => p.code).filter(Boolean))].map(code => ({
    text: effect(code), active: active.get(code.split(':')[0]) === code,
  }));
  const status = count < required ? `还差 ${required - count} 件`
    : active.size ? '已生效' : '已达标，所穿部件无加成';
  const effectTurn = Math.max(suit.turn,Math.min(...suit.parts.filter(p=>p.code).map(p=>p.turn)));
  return { title: setName(name), turn: suit.turn, effectTurn, count, required, status, parts, bonuses };
}
