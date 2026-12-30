import { itemNeed, shellNeed } from './quest_item_need.ts';

// 补漏任务；出处均为运行服务端 data/ 下的 GBK 数据，20261217 核对。
interface Where { floor: number; x: number; y: number; who: string }
interface Ctx {
  trans?: number; equipped?: (name: string) => boolean;
  end: (n: number) => boolean; now: (n: number) => boolean;
  has: (name: string) => boolean; count: (name: string) => number;
  memo: (name: string) => string[]; compHas: (name: string) => string;
  pets: { petId?: number; name: string; level: number }[]; level: number; floor: number; gold: number;
}
interface QState { kind: 'doing' | 'todo' | 'done' | 'locked'; step?: { text: string; where?: Where; tip?: string }; reward?: string }
interface QuestDef { id: string; title: string; level: number; state: (c: Ctx) => QState }
const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });
const katan = at(100, 230, 180, '卡坦');
const katanTip = '到萨伊那斯（230,180）找卡坦对话。人物 1 级可接，所交宠物不限等级；交付时会收走第一只休息中的同种宠物，想留下的请先寄存。';
const hasPet = (c: Ctx, name: string) => c.pets.some((p) => p.name === name);
const katanPets: Record<string, [number, number, number, number]> = {
  加格: [223,10201,23,36], 邦恩吉: [224,200,183,723],
  克邦凯斯: [221,200,222,564], 加克拉: [222,10201,23,36],
  火鸡: [291,100,608,208], 奇宝: [294,100,608,208],
  霍尔克: [293,200,561,540], 克克洛斯: [292,200,561,540],
};
export const hasKatanPet = (c: Pick<Ctx, 'pets'>, name: string) => c.pets.some(p => p.petId
  ? p.petId === katanPets[name][0] || (name === '克克洛斯' && p.petId === 558)
  : p.name === name || (name === '克克洛斯' && p.name === '材料克克洛斯'));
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
  const hint = together ? '单程过关 300 石币，往返备 600。这里能抓加格、邦恩吉、克邦凯斯和加克拉，空位够可一次抓齐，分两批交。' : '';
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
      if (c.has('火难的戒指')) return dinosaurs(c, ['霍尔克', '克克洛斯'], '，换朵拉比斯');
      if (c.compHas('火难的戒指')) return itemNeed(c, '火难的戒指')!;
      const missing = ['火鸡', '奇宝'].filter((n) => !hasPet(c, n));
      return { kind: missing.length ? 'todo' : 'doing', step: { text: missing.length ? `收集${missing.join('、')}（无需先对话，凑齐直接交卡坦）` : '把火鸡、奇宝交给卡坦，拿收宠证明', where: katan, tip: `${katanTip}奇宝零转可抓来交任务，新抓需一转出战，不可骑乘。再交霍尔克和克克洛斯可反复换朵拉比斯，材料克克洛斯也可以。` } };
    },
  },
  // npc/giiru/event/sikkoku05：兑换只需 LV>0；正常入口需 80 级及四精灵任务。
  {
    id: 'm53', title: '四精灵信物换弓（53 号）', level: 1,
    state: (c) => {
      if (c.end(53)) return { kind: 'done', reward: '精灵王之弓、魅力 +1（信物保留）' };
      if (c.level < 80 || [39, 40, 42, 46].some((n) => !c.end(n))) return { kind: 'locked', step: { text: '先到 80 级，完成地、火、风、水四精灵任务（39、40、42、46 号）', tip: '这是正常进入漆黑洞窟的要求；考古家兑换本身只要求 1 级' } };
      for (const token of spiritTokens) {
        const name = token === '风的锁 [风]' && (c.has('风的锁[风]') || c.compHas('风的锁[风]')) ? '风的锁[风]' : token;
        const need = itemNeed(c, name, undefined, '这是对应四精灵任务的信物，先检查伙伴、仓库；丢失后能否补领不确定');
        if (need) return need;
      }
      if (c.floor < 32011 || c.floor > 32020) return { kind: 'doing', step: { text: '带四件信物，通过漆黑洞窟 10 楼守护兽', where: at(32010, 54, 30, '漆黑的守护兽'), tip: '换弓只需四件信物，不用带宠物。十楼敌方共 5 只，黑色洛克斯 110 级，另外 4 只各 100 级。打赢后去 16 楼找考古家，不用打 20 楼门卫' } };
      return { kind: 'todo', step: { text: '向 16 楼考古家出示四件信物，领取精灵王之弓', where: at(32016, 31, 43, '考古家'), tip: '四件都放自己身上，留一个道具空位；只领一次，脚本未收走信物' } };
    },
  },
  // npc/sa60/hidao2/hidao2*.arg、hidao2.creata；1718/1719 名字、说明、图标均相同。
  {
    id: 'm133', title: '海贼王宝箱与人龙钥匙（133 号）', level: 80,
    state: (c) => {
      const key = '海贼王之钥', beke = at(8007, 7, 12, '贝克');
      const boxes: QState = { kind: 'doing', step: { text: `用海贼王之钥打开两只宝箱（身上还剩 ${c.count(key)} 把）`, where: at(8007, 3, 13, '宝箱'), tip: '先开 (3,13) 的宠技罐头箱，再开 (8,9) 的海贼王兜箱。两把钥匙完全同名，面板无法区分；一箱不收就去另一箱，每箱收对应的一把' } };
      if (c.end(133)) {
        if (c.has(key)) return boxes;
        if (c.compHas(key)) return itemNeed(c, key)!;
        return { kind: 'done', reward: '海贼王兜随机一种、宠技罐头（旅途伙伴2／狂乱暴走）随机一种；钥匙已不在身上，若曾丢弃或存仓，是否开完箱不确定' };
      }
      if (c.level < 80 || [4, 81, 126].some((n) => !c.end(n))) return { kind: 'locked', step: { text: '需 80 级，完成成人礼、PC 团与海贼王的考验（4、81、126 号）' } };
      if (c.floor === 8101) return { kind: 'doing', step: { text: '打赢后找贝克带路，回宝箱区', where: at(8101, 53, 16, '贝克'), tip: '带至少一把海贼王之钥；这次对话记 133 完成，之后还要开两只箱子' } };
      if (!c.now(133) && c.floor === 8007) return { kind: 'todo', step: { text: '向贝克接取寻找人龙钥匙的委托', where: beke } };
      if (!c.now(133) || (c.count(key) >= 2 && c.floor !== 8100)) {
        const shell = shellNeed(c); if (shell) return shell;
        return { kind: c.now(133) ? 'doing' : 'todo', step: { text: '带贝壳打鲨鱼，进入沉船', where: at(817, 182, 322, '鲨鱼'), tip: `鲨鱼守门战是 130 级沙瓦克一只；${c.now(133) ? '带两把钥匙会传到贝克战斗区 8100' : '先进入 8007，向贝克接任务'}` } };
      }
      if (c.count(key) < 2) {
        if (c.compHas(key)) return itemNeed(c, key, undefined, '', 2)!;
        if (c.has(key)) return { kind: 'doing', step: { text: '先找回另一把海贼王之钥，再去打贝克', tip: '两把钥匙必须一起带着；先检查仓库，丢失后的补领方式不确定，别急着再交三只人龙' } };
        const names = ['利则诺顿', '邦奇诺', '扬奇洛斯'];
        const missing = names.filter((n) => !c.pets.some((p) => p.name === n));
        if (missing.length) return { kind: 'doing', step: { text: `准备${missing.join('、')}`, tip: '三种各一只（绿、红、蓝人龙，模板 91、94、92），交杰克森时全部收走。' } };
        if (!c.has('伏特加') && c.gold < 300000) return itemNeed(c, '伏特加', undefined, '杰克森收一瓶伏特加（20213），或 30 万石币；酒的来源不确定')!;
        return { kind: 'doing', step: { text: '把三只人龙和伏特加或 30 万石币交给杰克森，换两把钥匙', where: at(3400, 44, 55, '杰克森'), tip: '有伏特加优先收酒，否则收钱；留两个道具空位，133 完成后不能再换钥匙' } };
      }
      return { kind: 'doing', step: { text: '带两把人龙钥匙打败贝克', where: at(8100, 53, 16, '贝克'), tip: '贝克 150 级，一只；打赢到 8101，再找带路的贝克回宝箱区' } };
    },
  },
  // npc/sa60/newbie/m_tiger、tiger.create：单机补充支路不限制转数或造型。
  {
    id: 'm166', title: '成年后领四色骑乘虎（166、192～195 号）', level: 30,
    state: (c) => {
      const tigers: [number, string][] = [[192, '红虎格鲁西斯'], [194, '金虎金格萨贝鲁'], [195, '黄虎贝鲁伊卡'], [193, '绿虎贝鲁卡']]  // 训练师实际发的顺序（Gemini 12-18 实测）;
      const missing = tigers.filter(([n]) => !c.end(n));
      if (!missing.length) return { kind: 'done', reward: '四色骑乘虎各一只（领取时 1 级）' };
      if (c.level < 30 || !c.end(4)) return { kind: 'locked', step: { text: '先到 30 级并完成成人礼（4 号）' } };
      const trainers = [at(1040, 61, 43, '虎的训练师'), at(2030, 58, 16, '虎的训练师'), at(3030, 52, 22, '虎的训练师'), at(4030, 16, 32, '虎的训练师')];
      return { kind: missing.length === 4 && !c.now(166) ? 'todo' : 'doing', step: { text: `找虎的训练师领${missing[0][1]}（已领 ${4 - missing.length}/4 色）`, where: trainers.find((w) => w.floor === c.floor) ?? trainers[0], tip: `四处训练师都能领：萨姆吉尔庄园(61,43)、玛丽娜丝庄园(58,16)、加加庄园(52,22)、卡鲁它那庄园(16,32)。还缺：${missing.map(([, n]) => n).join('、')}；留宠物空位，继续对话直到四色都领到。骑乘方法另找旁边的骑乘训练师学习` } };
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
      if (count === 4) return { kind: 'doing', step: { text: '带旧委托书找老乌力神领乌力王', where: god, tip: '已完成两轮，不用再交宠。请留一个宠物空位。' } };
      const missing = count - c.pets.filter(p => p.name === name).length;
      const reward = count === 3 ? ((c.trans ?? 0) < 3 ? '先领三等签，三转回领乌力王' : '领乌力王') : '换第二轮委托书';
      return { kind: 'doing', step: { text: missing > 0 ? `还差 ${missing} 只${name}（等级不限）` : `把委托书和 ${count} 只${name}交老乌力神，${reward}`, where: god, tip: '第一轮交两只，第二轮交三只。会按顺序收走休息中的同种宠物，想留的请先寄存。' } };
    },
  },
];
const spiritTokens = ['大地的羁绊[地]', '火的羽毛饰品[火]', '风的锁 [风]', '水的戒指[水]'];
