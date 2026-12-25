// 在队伙伴已计入总数；仍缺少时提示队外伙伴或已核实的来源。
export const potHint = '从巴那姆地下 2 楼（31,30）往回上楼，经（383,299）出洞，再走吉鲁岛（388,337）进看守者房间。在看守者面前说「授与追求火的人从此地涌出的水的润泽」，每个 1150 石币。';
interface Where { floor: number; x: number; y: number; who: string }
interface Ctx { has: (name: string) => boolean; count: (name: string) => number; compHas: (name: string) => string }
export function itemNeed(c: Ctx, name: string, where?: Where, tip = '不确定从哪拿', amount = 1) {
  const n = amount === 1 ? Number(c.has(name)) : c.count(name);
  if (n >= amount) return null;
  const mate = c.compHas(name), progress = amount > 1 ? `（${n}/${amount}）` : '';
  return { kind: 'doing' as const, step: mate
    ? { text: `先从伙伴${mate}身上取回${name}${progress}`, tip: '道具窗切到伙伴，选中道具点“取回道具”；NPC 只认你自己身上的，数量够了再去' }
    : { text: `先拿到${name}${progress}`, where, tip } };
}
// jaruga/event/event06_2：接单时补齐两个，交完后身上没有贝壳也能免费补领一个。
export const shellMerchant = { floor: 4000, x: 71, y: 97, who: '玛丽娜丝的商人' };
export function shellNeed(c: Ctx & { now: (n: number) => boolean; end: (n: number) => boolean }) {
  if (c.has('不可思议的贝壳')) return null;
  if (c.compHas('不可思议的贝壳')) return itemNeed(c, '不可思议的贝壳');
  if (c.end(6) || c.now(6)) return { kind: 'doing' as const, step: {
    text: c.end(6) ? '去卡鲁它那村免费补领贝壳' : '去卡鲁它那村领贝壳',
    where: shellMerchant, tip: '带着贝壳才能听懂乌力说话。' } };
  const snow = { floor: 31103, x: 16, y: 8, who: '附近的雪鲁' };
  const left = { floor: 31003, x: 16, y: 8, who: '附近的左恩巴' };
  if (c.now(23) || c.now(24) || c.end(25) || c.end(26))
    return itemNeed(c, '不可思议的贝壳', c.now(24) ? left : snow, '两族任务中可补领，完成后可花 1200 石币购买。');
  return { kind: 'doing' as const, step: { text: '先找年青人接贝壳任务', where: { floor: 20401, x: 12, y: 13, who: '年青人' } } };
}
