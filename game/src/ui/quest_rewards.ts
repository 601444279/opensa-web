import encounters from '../data/encounter.json' with { type: 'json' };

type Unlock = { name: string; bit: number; trans: number; text: string };
const rewards = new Map<string, Unlock[]>();
for (const pet of encounters.pets) {
  for (const h of pet.how) {
    if (!('questId' in h) || !h.questId || h.questBit == null || h.questTrans == null) continue;
    const group = rewards.get(h.questId) ?? [];
    group.push({ name: pet.name, bit: 1 << h.questBit, trans: h.questTrans, text: h.text });
    rewards.set(h.questId, group);
  }
}

const points = new Map([['sot', 50], ['ljot', 150], ['lfeot', 350]]);

export function questReward(id: string, trans: number, flags?: number) {
  const score = points.get(id);
  if (score) {
    const tickets = trans >= 4 ? '一至三等签' : trans >= 1 ? '二、三等签' : '三等签';
    return { style: 'points', label: `完赛 +${score} 积分 · 本转可抽${tickets}`, detail: '' };
  }
  const all = rewards.get(id);
  if (!all) return;
  const level = all[0].trans;
  const pending = all.filter(p => !((flags ?? 0) & p.bit));
  const names = (pending.length ? pending : all).map(p => p.name).join('、');
  const progress = id === 'ljpot' && flags != null ? ` · 已开 ${all.length - pending.length}/3` : '';
  const detail = id === 'lsgai' || id === 'lb63'
    ? '同一任务解锁两个独立补抓点，走到对应坐标附近遇敌。\n' + all.map(p => p.name + ' · ' + p.text).join('\n')
    : id === 'lj28' ? '交智慧的结晶后，回山寨地下五楼可反复抓齐五种 1 级人龙。'
    : id === 'ljpot' ? '装一点点解锁胖达利，一半解锁胖达多，很多解锁克利多斯。每次喂多洛加后交给火的使者，再到深红洞窟地下 1 楼（36,52）补抓。'
    : all.map(p => `${p.name} · ${p.text}`).join('\n');
  const when = `${level} 转起可抓`;
  if (flags == null) return { style: 'later', label: `补抓 · ${names}（${when}）`, detail };
  if (!pending.length) return { style: 'unlocked', label: trans >= level
    ? `已解锁 · 可反复抓 ${names}` : `已记录 · ${when} ${names}，无需重做`, detail };
  if (trans < level) return { style: 'later', label: `${when} · ${names}（可提前做）${progress}`, detail };
  const action = trans === level ? '本转可解锁' : '可补解锁';
  return { style: 'ready', label: `★ ${action} · ${names}${progress || '（1 级补抓）'}`, detail };
}
