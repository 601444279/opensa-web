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


export function questReward(id: string, trans: number, flags?: number, inProgress = false) {
  const score = id === 'checkin' ? [60, 80, 80, 100, 100, 120, 80][Math.min(6, Math.max(0, trans))] : 0;
  if (score) {
    return { style: 'points', label: `签到 +${score} 积分 · 神社20分一抽`, detail: '' };
  }
  const all = rewards.get(id);
  if (!all) return;
  const level = Math.min(...all.map(p => p.trans));
  const pending = all.filter(p => !((flags ?? 0) & p.bit));
  const names = (pending.length ? pending : all).map(p => p.name).join('、');
  const progress = id === 'ljpot' && flags != null ? ` · 已开 ${all.length - pending.length}/${all.length}` : '';
  const detail = (id === 'lsgai' || id === 'lb63') && all.length===2
    ? '同一任务解锁两个独立补抓点，走到对应坐标附近遇敌。\n' + all.map(p => p.name + ' · ' + p.text).join('\n')
    : id === 'lj28' ? '交智慧的结晶后，回山寨地下五楼可反复抓齐五种 1 级人龙。'
    : id === 'ljpot' ? '装很多水，喂多洛加一次后交给火的使者，解锁克利多斯，再到深红洞窟地下 1 楼（36,52）补抓。'
    : all.map(p => `${p.name} · ${p.text}`).join('\n');
  if (all.some(p => p.trans !== level)) {
    // 同一任务的补抓点共享完成记录，各自按转数开放。
    const recorded = flags != null && !pending.length;
    const open = flags != null && trans >= level;
    const groups = [...new Set(all.map(p => p.trans))].sort((a, b) => a - b);
    const label = groups.map(t => {
      const pets = all.filter(p => p.trans === t).map(p => p.name).join('、');
      return recorded && trans >= t ? '可抓 ' + pets : t + ' 转起可抓 ' + pets;
    }).join(' · ');
    return { style: recorded ? 'unlocked' : open ? 'ready' : 'later',
      label: (recorded ? (inProgress ? '补抓资格已记录 · ' : '已记录，无需重做 · ') : open ? (groups.includes(trans) ? '★ 本转可解锁 · ' : '★ 可补解锁 · ') : '补抓 · ') + label, detail };
  }
  const when = `${level} 转起可抓`;
  if (flags == null) return { style: 'later', label: `补抓 · ${names}（${when}）`, detail };
  if (!pending.length) return { style: 'unlocked', label: trans >= level
    ? `已解锁 · 可反复抓 ${names}` : inProgress ? `补抓资格已记录 · ${when} ${names}` : `已记录 · ${when} ${names}，无需重做`, detail };
  if (trans < level) return { style: 'later', label: `${when} · ${names}（可提前做）${progress}`, detail };
  const action = trans === level ? '本转可解锁' : '可补解锁';
  return { style: 'ready', label: `★ ${action} · ${names}${progress || '（1 级补抓）'}`, detail };
}
