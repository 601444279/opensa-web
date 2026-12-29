// 原版图鉴 245、306、411～414、423。旧档和寄放记录可能仍传来旧名。
const originalNames: Record<number, [string, string]> = {
  101438: ['赫拉克勒斯', '赫拉'], 101442: ['洛奇斯德', '洛奇'], 101443: ['缪那', '繆那'],
  101437: ['雷帝斯洛', '翟貝'], 101501: ['雷帝斯洛', '雷帝斯洛'],
  101820: ['利则诺顿', '利则诺顿改'], 101821: ['扬奇洛斯', '扬奇洛斯改'],
  101822: ['邦奇诺', '邦奇诺改'], 101823: ['布鲁顿', '布鲁顿改'],
  101874: ['邦浦洛斯', '邦浦洛斯改'],
};

// 图鉴进度、收藏、定向捕捉沿用旧键，防止更新后丢失。
export function legacyPetName(name: string, gfx: number) {
  if (gfx === 101437 && name === '翟贝里恩') return originalNames[gfx][0];
  const pair = originalNames[gfx];
  return pair?.[1] === name ? pair[0] : name;
}

// 同名异形宠用原版图鉴号区分。任务宠按剧情阶段区分。均不写入存档。
const variants: Record<number, [string, string]> = {
  101448: ['史奈克特', '原256'], 101722: ['史奈克特', '原382'],
  101449: ['葛利斯奈', '原257'], 101721: ['葛利斯奈', '原381'],
  101450: ['艾柏瑞', '原258'], 101723: ['艾柏瑞', '原383'],
  100451: ['玛蕾菲雅', '一代'], 100454: ['玛蕾菲雅', '二代'],
  100015: ['古瓜', '汉斯'], 100018: ['古瓜', '姆罗伊'],
};

export function petLabel(p: { name: string; gfx: number; freeName?: string }) {
  const pair = originalNames[p.gfx];
  if (pair && (pair.includes(p.name) || (p.gfx === 101437 && p.name === '翟贝里恩'))) {
    const species = pair[1];
    return p.freeName && p.freeName !== species ? species + '·' + p.freeName : species;
  }
  const shown = p.freeName || p.name;
  if (p.gfx === 100886 && (p.name === '黑蛙' || p.name === '黑蛙王')) return '强化版·' + shown;
  const variant = variants[p.gfx];
  return variant?.[0] === p.name ? variant[1] + '·' + shown : shown;
}

export function petTransText(transmigration?: number) {
  const turns = Math.floor(transmigration ?? 0);
  return turns > 0 ? `${turns}转` : '';
}
