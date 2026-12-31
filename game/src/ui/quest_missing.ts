import { itemNeed, shellNeed } from './quest_item_need.ts';
import { nearbyStarterHunt } from './pet_orders.ts';

// 补漏任务；出处均为运行服务端 data/ 下的 GBK 数据，20261217 核对。
interface Where { floor: number; x: number; y: number; who: string }
interface Ctx {
  pure80?: boolean;
  pirate?: number; ownItems?: { has(name: string): boolean };
  trans?: number; equipped?: (name: string) => boolean;
  end: (n: number) => boolean; now: (n: number) => boolean;
  has: (name: string) => boolean; count: (name: string) => number;
  memo: (name: string) => string[]; compHas: (name: string) => string;
  pets: { petId?: number; name: string; level: number }[]; level: number; floor: number; gold: number;
}
interface QState { kind: 'doing' | 'todo' | 'done' | 'locked'; step?: { text: string; where?: Where; tip?: string }; reward?: string }
interface QuestDef { id: string; title: string; level: number; state: (c: Ctx) => QState }
const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });

// 从村外练级点出发也在同岛学骑、领虎，避免多付跨海路费。
export function ridingTrainer(c: {floor:number; x?:number; y?:number; pure80?:boolean}, tiger=false): Where {
  const trainers = [[1000,1040,61,45,61,43], [2000,2030,55,16,58,16], [3000,3030,50,21,52,22], [4000,4030,16,35,16,32]];
  const village=c.pure80 ? nearbyStarterHunt(c)?.village : undefined;
  const [,floor,x,y,tx,ty] = trainers.find(([v,m])=>v===village || tiger&&c.floor===m) ?? trainers[0];
  return tiger ? at(floor,tx,ty,'虎的训练师') : at(floor,x,y,'骑乘训练师');
}
const katan = at(100, 230, 180, '卡坦');
const katanTip = '到萨伊那斯（230,180）找卡坦对话。人物 1 级可接，所交宠物不限等级；交付时会收走第一只休息中的同种宠物，想留下的请先寄存。';
const katanRepeatTip = '卡坦收休息中的宠物，不限等级。确认前请核对持有人、格位和等级，想留下的先寄存。完成第二轮后，二转起可在「探索奖励」合并捕捉四村委托宠。';
// 按 seimu/event/event02_1 交宠编号判断。落点用运行服遇敌表和地图连通区核对。
const katanPets: Record<string, [number, number, number, number]> = {
  加格: [223,10201,23,36], 邦恩吉: [224,200,183,723],
  克邦凯斯: [221,200,222,564], 加克拉: [222,10201,23,36],
  火鸡: [291,100,608,208], 奇宝: [294,100,608,208],
  霍尔克: [293,200,561,540], 克克洛斯: [292,200,561,540],
};
export const hasKatanPet = (c: Pick<Ctx, 'pets'>, name: string) => c.pets.some(p => p.petId
  ? p.petId === katanPets[name][0] || (name === '克克洛斯' && p.petId === 558)
  : p.name === name || (name === '克克洛斯' && p.name === '材料克克洛斯'));
export const pigCount = (c: Pick<Ctx, 'pets'>, name: string) =>
  c.pets.filter(p => p.petId ? p.petId === (name === '乌力' ? 1 : 3) : p.name === name).length;
function katanGoal(missing: string[]) {
  if (!missing.length) return katan;
  const [,floor,x,y] = katanPets[missing[0]];
  return at(floor,x,y,missing[0] + '出没区');
}
function dinosaurs(c: Ctx, names: string[], reward: string, tip = katanTip): QState {
  const missing = names.filter((n) => !hasKatanPet(c, n));
  // 奇努伊海底通路（遇敌区 335）四种都有，35～38 级。低等级仍用分开的低级区域。
  const together = missing.length && names.every(n => katanPets[n][0] <= 224) && c.level >= 35;
  const where = together ? at(31501,32,5,missing[0] + '出没区') : katanGoal(missing);
  const hint = together ? '过关往返 600 石币。这里会遇到成群的 35～38 级恐龙，单人请备足回复药。宠物栏够空可一次抓齐加格、邦恩吉、克邦凯斯和加克拉，分两批交。' : '';
  return { kind: 'doing', step: { text: missing.length ? `收集${missing.join('、')}` : `把${names.join('、')}交给卡坦${reward}`, where, tip: missing.length ? hint + '捕捉后设为休息，凑齐再交卡坦。' + tip : tip } };
}
export const MISSING_QUESTS: QuestDef[] = [
  // npc/seimu/event/event02_1、event02_n.create；2607 实际名称为火难的戒指。
  {
    id: 'm35', title: '卡坦的恐龙收集（35 号）', level: 1,
    state: (c) => {
      if (c.end(35)) return { kind: 'done', reward: '修宝；后续可反复交火鸡、奇宝与霍尔克、克克洛斯换朵拉比斯，见下一条' };
      if (c.equipped?.('火难的戒指')) return { kind: 'doing', step: { text: '把火难的戒指从饰品栏卸到背包', tip: '这是第一批交宠的证明。请保留戒指，不用再交第一批。' } };
      if (c.has('火难的戒指')) return dinosaurs(c, ['克邦凯斯', '加克拉'], '，领修宝');
      if (c.compHas('火难的戒指')) return itemNeed(c, '火难的戒指')!;
      if (!c.now(35)) return { kind: 'todo', step: { text: '到萨伊那斯（230,180）点卡坦对话，不用遇敌', where: katan, tip: katanTip } };
      return dinosaurs(c, ['加格', '邦恩吉'], '，拿收宠证明');
    },
  },
  {
    id: 'm35repeat', title: '卡坦的第二轮收宠（能反复做）', level: 1,
    state: (c) => {
      if (!c.end(35)) return { kind: 'locked', step: { text: '先做完卡坦的恐龙收集（35 号）' } };
      if (c.equipped?.('火难的戒指')) return { kind: 'doing', step: { text: '把火难的戒指从饰品栏卸到背包', tip: '这是第一批交宠的证明。请保留戒指，不用再交第一批。' } };
      if (c.has('火难的戒指')) return dinosaurs(c, ['霍尔克', '克克洛斯'], '，换朵拉比斯', katanRepeatTip + '同时有两种克克洛斯时，优先收材料克克洛斯。');
      if (c.compHas('火难的戒指')) return itemNeed(c, '火难的戒指')!;
      const missing = ['火鸡', '奇宝'].filter((n) => !hasKatanPet(c, n));
      return { kind: missing.length ? 'todo' : 'doing', step: { text: missing.length ? `收集${missing.join('、')}（无需先对话，凑齐直接交卡坦）` : '把火鸡、奇宝交给卡坦，拿收宠证明', where: katanGoal(missing), tip: `${katanRepeatTip}奇宝零转可抓来交任务，新抓需一转出战，不可骑乘。再交霍尔克和克克洛斯可反复换朵拉比斯，材料克克洛斯也可以。` } };
    },
  },
  // npc/giiru/event/sikkoku05：正常入口需 80 级及四精灵任务。
  {
    id: 'm53', title: '四精灵信物换弓（53 号）', level: 1,
    state: (c) => {
      if (c.end(53)) return { kind: 'done', reward: '精灵王之弓、魅力 +1（信物保留）' };
      if (c.level < 80 || [39, 40, 42, 46].some((n) => !c.end(n))) return { kind: 'locked', step: { text: '先到 80 级，完成地、火、风、水四精灵任务（39、40、42、46 号）', tip: '这是正常进入漆黑洞窟的要求；信物不全时可凭本转四精灵完成记录换弓' } };
      if (c.floor < 32011 || c.floor > 32021) return { kind: 'todo', step: { text: '通过漆黑洞窟 10 楼守护兽', where: at(32010, 54, 30, '漆黑的守护兽'), tip: '十楼有 110 级黑色洛克斯和 4 只 100 级护卫。打赢后去 16 楼找考古家，换弓不用交宠，也不用打 20 楼门卫。' } };
      return { kind: 'doing', step: { text: '向 16 楼考古家领取精灵王之弓', where: at(32016, 31, 43, '考古家'), tip: '信物不收走。穿戴、寄存或遗失时，考古家会核对本转四精灵的完成记录。留一个背包空位。' } };
    },
  },
  // npc/sa60/hidao2/hidao2*.arg、hidao2.creata；1718/1719 名字、说明、图标均相同。
  {
    id: 'm133', title: '海贼王宝箱与人龙钥匙（133 号）', level: 80,
    state: (c) => {
      const flags = c.pirate ?? 0, own = c.ownItems ?? c;
      const smith = at(3400, 44, 55, '杰克森'), shark = at(817, 182, 322, '鲨鱼');
      const keys = ['海贼王之钥·装备', '海贼王之钥·宠技'];
      const done = c.end(133) || !!(flags & 16);
      const pending = keys.filter((_, i) => !(flags & (2 << i)));
      if (done && !pending.length) return { kind: 'done', reward: '全队已解锁净化切换。把海贼王兜放在背包，找奇喀喀村杰克森（44,55），每次 1 万石币。' };
      if (done && pending.length === 1 && pending[0] === keys[0] && (c.trans ?? 0) < 4)
        return { kind:'locked', step:{text:'4转可开海贼王兜宝箱。'} };
      if ((!done || c.floor !== 8007) && (c.level < 80 || [4, 81, 126].some(n => !c.end(n)))) return { kind: 'locked', step: { text: '需 80 级，完成成人礼、PC 团与海贼王的考验（4、81、126 号）' } };
      if (!done && c.floor === 8101) return { kind: 'doing', step: { text: '打赢后找贝克带路，回宝箱区', where: at(8101, 53, 16, '贝克'), tip: '返回后找贝克了解真相，分别开启两只宝箱。' } };
      if (!done && !c.now(133) && c.floor === 8007) return { kind: 'todo', step: { text: '向贝克接取寻找人龙钥匙的委托', where: at(8007, 7, 12, '贝克') } };
      if (done || c.now(133)) {
        const key = pending.find(k => !own.has(k));
        if (key && (c.has(key) || c.compHas(key))) return { kind: 'doing', step: { text: '从伙伴取回' + key, tip: '开箱与战斗检查主角背包。' } };
        if (key && (done || (flags & 1))) return { kind: 'doing', step: { text: '取回或免费补领' + key, where: smith, tip: '先检查仓库，遗失的钥匙可以免费补领，已开箱不重复发奖。' } };
        if (key) {
          const missing = ['利则诺顿','邦奇诺','扬奇洛斯'].filter((_,i) => !(flags & (32 << i)));
          if (missing.length) return { kind: 'doing', step: { text: '图鉴还需获得' + missing.join('、'),
            where: missing[0] === '利则诺顿' ? at(300,355,166,'利则诺顿出没区') : at(300,358,166,'邦奇诺、扬奇洛斯出没区'),
            tip: '全队获得过即可，仅见过不算，不交宠。' } };
          return { kind: 'doing', step: { text: '向杰克森制作两把人龙钥匙', where: smith, tip: '三种人龙已集齐，不收宠。自选支付 30 万石币或一瓶伏特加，主角留两个空格。' } };
        }
        if (done && c.floor === 8007) {
          const pet = pending.includes(keys[1]);
          return { kind: 'doing', step: { text: pet ? '自选宠技罐头' : '自选海贼王兜净化能力', where: pet ? at(8007,3,13,'宝箱') : at(8007,8,9,'宝箱'), tip: '可先找贝克（7,12）听完整故事。每箱一次，留一格。剩余 ' + pending.length + ' 箱。' } };
        }
      }
      if (done || !c.now(133) || c.floor !== 8100) {
        const shell = shellNeed(c); if (shell) return shell;
        return { kind: done || c.now(133) ? 'doing' : 'todo', step: { text: '带贝壳打鲨鱼，进入沉船', where: shark, tip: '下海前找加鲁卡老渔民（100,1018）领鱼鳃草并使用，缺氧会扣血，体力耗尽会被送回岸上。' + (done ? '回沉船开剩余宝箱。' : c.now(133) ? '带齐两把钥匙，打赢 130 级沙瓦克后去挑战贝克。' : '打赢 130 级沙瓦克，到沉船找贝克接任务。') } };
      }
      return { kind: 'doing', step: { text: '带两把人龙钥匙打败贝克', where: at(8100, 53, 16, '贝克'), tip: '贝克 150 级，一只；打赢到 8101，再找带路的贝克回宝箱区' } };
    },
  },
  // npc/sa60/newbie/m_tiger、tiger.create：单机补充支路不限制转数或造型。
  {
    id: 'm166', title: '成年后领四色骑乘虎（166、192～195 号）', level: 30,
    state: (c) => {
      // 零转首次按人物造型发虎，补领时按红、金、黄、绿跳过已领取的颜色。
      const tigers: [number, string][] = [[192, '红虎格鲁西斯'], [194, '金虎金格萨贝鲁'], [195, '黄虎贝鲁伊卡'], [193, '绿虎贝鲁卡']];
      const missing = tigers.filter(([n]) => !c.end(n));
      if (!missing.length) return { kind: 'done', reward: '四色骑乘虎各一只（领取时 1 级）' };
      if (c.level < 30 || !c.end(4)) return { kind: 'locked', step: { text: '先到 30 级并完成成人礼（4 号）' } };
      const first=missing.length===4 && !c.now(166);
      const next=first && !c.trans?'第一只骑乘虎，颜色随人物造型':missing[0][1];
      return { kind: first ? 'todo' : 'doing', step: { text: `找虎的训练师领${next}（已领 ${4 - missing.length}/4 色）`, where: ridingTrainer(c,true), tip: `四处训练师都能领：萨姆吉尔庄园(61,43)、玛丽娜丝庄园(58,16)、加加庄园(52,22)、卡鲁它那庄园(16,32)。还缺：${missing.map(([, n]) => n).join('、')}；留宠物空位，继续对话直到四色都领到。骑乘方法另找旁边的骑乘训练师学习` } };
    },
  },
  // npc/party/piggod/piggod(.create)；手环来自 giiru/event/garunaev6。
  // 补领由老乌力神的事件标记决定，已交完的委托始终留在已完成里。
  {
    id: 'm170claim', title: '老乌力神的奖励', level: 1,
    state: (c) => {
      const god = at(100, 642, 396, '老乌力神');
      if (c.end(204) && !c.end(205)) return { kind: 'doing', step: { text: '找老乌力神补领三等签，留一个道具空位', where: god } };
      if (c.end(202) && !c.end(203) && (c.trans ?? 0) >= 3) return { kind: 'doing', step: { text: '找老乌力神领乌力王，留一个宠物空位', where: god } };
      return { kind: 'locked' };
    },
  },
  {
    id: 'm170', title: '寻找乌力王（170 号）', level: 1,
    state: (c) => {
      const god = at(100, 642, 396, '老乌力神');
      if (c.end(202) && !c.end(203)) {
        const reward = c.end(204) && !c.end(205) ? '三等签待补领' : '已领三等签';
        return { kind: 'done', reward: reward + ((c.trans ?? 0) < 3 ? '，三转后可领乌力王' : '，可领乌力王') };
      }
      if (c.end(170) || c.end(203)) return { kind: 'done', reward: '1 级乌力王（2492），只能领一次' };
      if (!c.now(170)) {
        if (!c.has('乌力手环') && !c.compHas('乌力手环')) {
          if (!c.end(25) && !c.end(26)) return { kind: 'locked', step: { text: '先完成两族和解（25 或 26 号），找加洛拿乌力手环' } };
          const shell = shellNeed(c); if (shell) return shell;
        }
        const need = itemNeed(c, '乌力手环', at(31205, 12, 12, '加洛'), '带不可思议的贝壳，与没落的矿坑 5 楼加洛对话领取');
        if (need) return need;
        return { kind: 'todo', step: { text: '带乌力手环找老乌力神，接取委托书', where: god, tip: '接任务会收走手环，第一轮交两只，第二轮交三只，未满三转先领三等签，三转领乌力王' } };
      }
      const need = itemNeed(c, '老乌力神委托书', god, '所有委托书都不在自己身上时，可找老乌力神补领一张初级委托书');
      if (need) return need;
      const memo = c.memo('老乌力神委托书');
      // 旧存档的说明仍可能列着等级，仅用来识别只数。
      const order = memo.map(s => s.replace(/\s/g, '').match(/^寻找(?:(\d)只|([\d、]+)级)(乌力斯坦|乌力)$/)).find(Boolean);
      if (!order) return { kind: 'doing', step: { text: '按委托书上的种类和数量交宠，等级不限', where: god } };
      const count = order[1] ? Number(order[1]) : order[2].split('、').length;
      const name = order[3];
      if (count === 4) return { kind: 'doing', step: (c.trans ?? 0) < 3
        ? { text: '带旧委托书找老乌力神领三等签', where: god, tip: '已完成两轮，不用再交宠。三转后回来领乌力王。' }
        : { text: '带旧委托书找老乌力神领乌力王', where: god, tip: '已完成两轮，不用再交宠。请留一个宠物空位。' } };
      const missing = count - pigCount(c, name);
      const reward = count === 3 ? ((c.trans ?? 0) < 3 ? '先领三等签，三转回领乌力王' : '领乌力王') : '换第二轮委托书';
      // 右侧遇敌区 57 只有乌力、乌力斯坦，等级 15～20，无需过愿藏的桥。
      const hunt = c.level >= 15 ? at(100,650,395,name + '出没区') : at(100,367,608,name + '出没区');
      return { kind: 'doing', step: { text: missing > 0 ? `还差 ${missing} 只${name}（等级不限）` : `把委托书和 ${count} 只${name}交老乌力神，${reward}`, where: missing > 0 ? hunt : god, tip: '第一轮交两只，第二轮交三只。会按顺序收走休息中的同种宠物，想留的请先寄存。' } };
    },
  },
];
