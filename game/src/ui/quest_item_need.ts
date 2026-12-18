// 交付/出示前只检查玩家自己身上的道具；缺少时先取回伙伴的，或去已核实的来源。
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
/** 商人只在 6 号进行中给贝壳；两族任务的补领/购买条件分别核实于 garunaev2/5。 */
export function shellNeed(c: Ctx & { now: (n: number) => boolean; end: (n: number) => boolean }) {
  const snow = { floor: 31103, x: 16, y: 8, who: '附近的雪鲁' };
  const left = { floor: 31003, x: 16, y: 8, who: '附近的左恩巴' };
  const where = c.now(6) ? { floor: 4000, x: 71, y: 97, who: '玛丽娜丝的商人' }
    : c.now(23) || c.end(25) || c.end(26) ? snow : c.now(24) ? left : undefined;
  return itemNeed(c, '不可思议的贝壳', where,
    '带在自己身上才听得懂对话；6 号进行中可找商人领取；23/24 号进行中找雪鲁/左恩巴补领，25 或 26 号完成后可花 1200 石币购买。尚未接两族任务可在 31 级后找雪鲁 31103(16,8) 接任务拿贝壳');
}
