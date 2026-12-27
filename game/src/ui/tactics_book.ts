import { dexKey, mainRoleName } from '../store.ts';
export const actions = {
  heal: '单体补血', group: '全体补血', revive: '复活', cure: '净化', mirror: '镜子',
  mp: '补气', guard: '防御', skill: '职业攻击', protect: '职业辅助', ailment: '异常精灵', magic: '攻击精灵', attack: '普通攻击', auto: '系统自动',
};
export const petActions = {
  治疗:'治疗', 净化:'净化', 防护:'防护', 吸血:'吸血', 群攻:'群攻', 单体:'单体', 强攻:'强攻',
  蓄力:'蓄力', 魔法:'魔法', 异常:'异常', 普攻:'普攻', petGuard:'防御', wait:'待机', auto:'系统自动',
};
export type Action = keyof typeof actions | keyof typeof petActions;
export interface Rule {
  enabled: boolean; chance: number; action: Action; target: string; percent: number; count: number; source: string;
}
export const plans = ['通用设置', '日常练级', 'Boss 攻坚'];
export type Book = { people: Rule[][]; pets: Rule[][] };
export const rule = (action: Action, percent = 70, target = 'people', count = 1, chance = 100): Rule =>
  ({ enabled: true, chance, action, percent, target, count, source: '' });
export function presets(pet = false): Rule[][] {
  if (pet) return [
    [],
    [rule('治疗',40,'all'),rule('群攻',100,'weak',3,60),rule('单体',100,'weak',1,35),rule('普攻',100,'weak')],
    [rule('治疗',55,'all'),rule('净化',100,'all'),rule('吸血',60),rule('异常',100,'strong',1,35),
      rule('强攻',100,'weak',1,55),rule('普攻',100,'weak')],
  ];
  return [
    [],
    [rule('revive'), rule('heal', 45, 'all'), { ...rule('mp', 30, 'self'), source: 'P11' }, rule('mp', 20), rule('skill',100,'strong',1,30), rule('magic',100,'strong',1,21), rule('attack',100,'weak')],
    [rule('revive'), rule('heal', 45), rule('group', 80, 'people', 3), rule('heal'), rule('cure', 100, 'all'),
      rule('mp', 25), rule('mirror', 100, 'people', 1, 30), rule('ailment',100,'strong',1,15), rule('attack',100,'weak')],
  ];
}

// 同一账号、主角下全队共享。旧版保留在原键，只读取主角的练级和攻坚页。
const key = () => dexKey('sa.teamTactics2');
export const triggered = (r: Rule) => r.enabled && (r.chance === 100 || Math.random()*100 < r.chance);
// 校验前转换旧行动，避免整本策略因一个已移除的选项回退到预设。
function validPages(pages: unknown, pet: boolean) {
  return Array.isArray(pages) && pages.length === plans.length && pages.every(p => Array.isArray(p) &&
    p.every(r => {
      if (!pet && r?.action === 'blood') Object.assign(r, { action: 'mp', source: 'P11', target: 'self' });
      return r && Object.hasOwn(pet ? petActions : actions, r.action) && typeof r.enabled === 'boolean' &&
        Number.isFinite(r.chance) && r.chance >= 0 && r.chance <= 100 && typeof r.target === 'string' &&
        typeof r.source === 'string' && Number.isFinite(r.percent) && Number.isFinite(r.count);
    }));
}
function legacy(pet: boolean) {
  if (!mainRoleName) return;
  try {
    const k = dexKey((pet ? 'sa.petTactics1.' : 'sa.tactics1.') + mainRoleName);
    const old = JSON.parse(localStorage.getItem(k) || 'null');
    const pages = old?.pages?.slice(0, plans.length);
    if (validPages(pages,pet)) return pages;
  } catch { /* 旧数据不可读时使用预设 */ }
}
export function loadBook(): Book {
  try {
    const b = JSON.parse(localStorage.getItem(key()) || 'null');
    if (b && validPages(b.people,false) && validPages(b.pets,true)) return { people:b.people, pets:b.pets };
  } catch { /* 无法读取时尝试旧方案 */ }
  const player = legacy(false), pet = legacy(true);
  return { people: player ?? presets(), pets: pet ?? presets(true) };
}
// 兼容旧客户端：旧版选中日常页时才会遇 Boss 自动切换。
export function saveBook(b: Book) {
  try { localStorage.setItem(key(), JSON.stringify({ ...b, active: 1 })); return true; } catch { return false; }
}
