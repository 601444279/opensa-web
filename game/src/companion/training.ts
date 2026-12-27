import builds from './builds.json' with { type: 'json' };
import type { PersonalityId } from './types.ts';

export function awakeningStory(name: string, personality: PersonalityId) {
  const line = {
    hot: '这次换我冲在前头！你来告诉我，先打哪一个！',
    calm: '我还记得出村那天。往后的路，我们一起拿主意。',
    shy: '那、那个……下次遇到危险，也让我保护你吧。',
    jolly: '哈哈，还是你的声音最好认！咱们又能一起出发啦！',
  }[personality];
  return `光芒中，你听见了熟悉的声音。\n${name}：「${line}」\n\n${name} 觉醒了！手动战斗时，你可以指挥这位伙伴和出战宠了。`;
}

export const statNames = ['体力', '腕力', '耐力', '速度'];
export const presets: Record<string, number[]> = {
  血攻: [40,50,0,10], 敏攻: [20,40,0,40], 血敏: [50,0,0,50], 防御: [50,0,40,10],
};
// 0 未觉醒，1 手动，2 性格，3 起为三项百分比，速度取余额。
export function encodePlan(w: number[]) {
  if (w.length !== 4 || !w.every(v=>Number.isInteger(v) && v>=0) || sum(w)!==100) return 0;
  return 3 + (w[0]*101+w[1])*101+w[2];
}
export function weights(plan: number, personality: PersonalityId) {
  if (plan <= 2) return statNames.map((_,i)=>builds[personality].filter(v=>v===i).length*5);
  const n = plan-3, w = [Math.floor(n/10201), Math.floor(n/101)%101, n%101];
  return [...w,100-sum(w)];
}
export function sum(values: number[]) { return values.reduce((a,b)=>a+b,0); }
export function limits(cls: number) {
  return [999,cls===2 || cls===3 ? 200 : 999,cls===2 || cls===3 ? 200 : 999,cls===1 ? 200 : cls===3 ? 400 : 999];
}
// 每次补最缺的一项，满职业上限时按其余权重分配。
export function nextStat(points: number[], w: number[], caps: number[]) {
  const eligible = points.map((_,i)=>i).filter(i=>points[i]<caps[i]);
  const total = 1 + sum(eligible.map(i=>points[i])), basis = sum(eligible.map(i=>w[i]));
  const need = (i: number)=> w[i]*total-points[i]*basis;
  return eligible.sort((a,b)=>need(b)-need(a))[0];
}
export function distribute(total: number, w: number[], caps: number[]) {
  const points = [0,0,0,0];
  for (let n=0; n<total; n++) points[nextStat(points,w,caps)]++;
  return points;
}
