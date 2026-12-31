// 在队伙伴已计入总数；仍缺少时提示队外伙伴或已核实的来源。
export const potHint = '从巴那姆地下 2 楼（31,30）往回上楼，经（383,299）出洞，再走吉鲁岛（388,337）进看守者房间。在看守者面前说「授与追求火的人从此地涌出的水的润泽」，每个 1150 石币。';
interface Where { floor: number; x: number; y: number; who: string }
interface Ctx { has: (name: string) => boolean; count: (name: string) => number; compHas: (name: string) => string }
// 只认本人背包里的备用件，避免把伙伴穿戴的同名装备也算成备用件。
export function unequipForDelivery(c: { equipped?: (name:string)=>boolean; count:(name:string)=>number; ownItems?: { count?(name:string):number } }, names: string[], tip?: string) {
  const worn = names.filter(n => c.equipped?.(n) && (c.ownItems?.count?.(n) ?? c.count(n)) === 1);
  if (worn.length) return { kind: 'doing' as const, step: { text: '把' + worn.join('、') + '卸到背包再交付', tip } };
}
// 史比和骷髅龙收的 8 级基础装备。加工门槛来自 gear_turn.inc，不限制交付已有装备。
const basicGear: Record<string, [number, string, string]> = {
  '合成弓箭 8':[2,'强的绳','古代木'], '合成投掷斧头 8':[2,'好石','古代木'],
  '合成回旋标 8':[3,'硬的皮','好石'], '合成石 8':[2,'好石','硬的皮'],
  '合成斧头 8':[2,'好石','古代木'], '合成枪 8':[2,'古代木','龙之牙'],
  '合成棍棒 8':[2,'强的绳','好石'], '合成爪 8':[2,'龙之牙','珍贵的壳'],
  '合成服 8':[1,'硬的皮','强的绳'], '合成防具 8':[0,'有光泽的皮','粗糙的绳'],
};
export function craftBaseGear(c: Ctx & {pure80?:boolean; trans?:number; ownItems?: Pick<Ctx,'has'>}, missing: string[], copies = 1) {
  const need = Math.max(...missing.map(n=>basicGear[n][0]));
  if (c.pure80 && (c.trans??0)<need) {
    const name = missing.find(n=>basicGear[n][0]===need);
    return {kind:'doing' as const,step:{text:'自行加工'+name+'需 '+need+' 转，可直接使用现成基础版',
      tip:'也可从伙伴取回现成的基础装备。带精灵变体不能交。'}};
  }
  const materials = [...new Set(missing.flatMap(n=>[basicGear[n][1],basicGear[n][2]]))];
  const needed=materials.filter(n=>!c.has(n)&&!c.compHas?.(n));
  const held=materials.filter(n=>!(c.ownItems??c).has(n)&&!needed.includes(n));
  const shops:[number,string,string[]][]=[[17,'石、木',['好石','古代木']],[24,'牙、皮',['龙之牙','硬的皮','强的绳','有光泽的皮','粗糙的绳']],[28,'贝、鳞',['珍贵的壳']]];
  const shop=shops.find(([,,names])=>names.some(n=>needed.includes(n)));
  const buy=shop?'去萨姆吉尔便利商店买'+shop[2].filter(n=>needed.includes(n)).join('、')
    :held.length?'先从伙伴取回'+held.join('、'):copies>1?'自由加工，建议每种放 '+copies+' 份':'用宠物加工';
  const where=shop?{floor:1009,x:27,y:shop[0],who:'素材屋('+shop[1]+')'}:undefined;
  const left=missing.length===1?missing[0]:missing.length+' 件 8 级基础装备';
  const tip=copies>1?'材料放主角背包，选自由加工。每种材料建议放 '+copies+' 份，仍可能做出低级或其他武器。':'把材料放主角背包。若只做出低级装备，可用自由加工把两种材料各放 2～3 份。';
  return {kind:'doing' as const,step:{text:buy+'。还差：'+left,where,weapons:missing,weaponCopies:copies,tip:tip+'结果随机，带精灵变体不能交。'}};
}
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
