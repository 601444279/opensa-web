import { earthCaveStep } from './quest_late_trans6.ts';
import { gameHour } from '../world/daylight.ts';
import { towerRoute, medicineRoute } from './quest_late_island.ts';
import { jadeShop, openOrders, shoppingList } from './jade.ts';
import { craftBaseGear, potHint, itemNeed, shellNeed, unequipForDelivery } from './quest_item_need.ts';
// 任务面板：第一岛、第二岛以外地区的事件（吉鲁岛、沙姆岛、猜谜三兄弟的家、波拉岛、伊甸大陆、泪之海、英雄战场）。
// 内容照仓库根目录 后期事件攻略-其他地区.md 整理；数据都来自服务端运行数据 upstream/_run/gmsv/data/（GBK）：
//   NPC 摆放 npc/**/*.create（floorid + borncorner/borncenter）、事件脚本里的 EVENT/EventNo/EndSetFlg/GetItem（npc_exchangeman.c 的读法）、
//   路上的怪 encount.txt → group1.txt → enemy1.txt、道具名 itemset6.txt；官服核对用流出 8.0 upstream/gavinlinasd-StoneAge/gmsv/data/npc。
// 不在这里的（归别的子任务）：转生（48~53、漆黑的洞窟、40 号深红洞窟火精灵仪式、雷尔和四精灵戒指 175/176/179）、
//   精灵王（king/event69 的 69~72、122、123，sa75/spirit 177/178/180）、就职（sa70/class 145~147）、练级建议；第二个岛的琉璃/碧青/水苍洞窟。
// 20261217 老板定加回的六转相关（175/176、碎片、瑞尔亚斯 184~191、月宫 107/200、多莉 58~60）见 quest_late_trans6.ts。
// 接线由主会话做：结构和 quest.ts 的 QuestDef 一样（quest.ts 没导出类型，这里抄一份同形状的）。
// level 是基础建议（接任务门槛与路线怪等级）；必打 NPC 战斗的完整建议由 quest.ts 的 LV_FIX 补正。
// id 都以 l 开头（lj 吉鲁、ls 沙姆、lq 猜谜、lb 波拉、ly/lh 伊甸支线和泪之海、ld 伊甸 eden1/2、lf 伊甸 eden3），不会撞上 quest.ts 里按 g 开头判断加鲁卡的排序。

interface Where { floor: number; x: number; y: number; who: string }
interface Step { weapons?: string[]; alternate?: Where; subquest?: string; text: string; useCrystal?: boolean; requires?: string; where?: Where; tip?: string; /** 练级点的短名 */ place?: string }
type Kind = 'doing' | 'todo' | 'done' | 'locked';
interface QState { kind: Kind; step?: Step; reward?: string }
interface Ctx { bagItems?: Pick<Ctx,'memo'>; equipped?: (name:string)=>boolean; movingSpot?: (name: string) => Where; pure80?: boolean; waterFill?:number; sideSpots?: number[]; palaceCount?: (id:number)=>number; sidequest?: number; jade?: number; inParty?: boolean; partyLeader?: string; ownItems?: Pick<Ctx, 'has' | 'memo' | 'count'>; petSpace?: boolean; gfx?: number; dragonGuard?: number; documentSpot?: Where; habitats?: number; trans?: number; end: (n: number) => boolean; now: (n: number) => boolean; has: (name: string) => boolean; count: (name: string) => number; pets: { holder?: string; name: string; shown: string; petId?: number; level: number; trans?: number }[]; memo: (name: string) => string[]; level: number; floor: number; x: number; y: number; hp: number; maxHp: number; learnride: number; gold: number; name: string; companion: { name: string; joined: boolean; floor: number; x: number; y: number } | null; seen: (who: string) => boolean; /** 哪个伙伴身上有这件道具（名字），都没有给 '' */ compHas: (name: string) => string }
interface QuestDef { id: string; title: string; level: number; state: (c: Ctx) => QState }

const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });

// saramanda / aqua 检查本人身上的戒指，没有独立的领奖标记。可选补领不改变任务状态。
function ringReward(c: Ctx, fire: boolean): QState {
  const name = fire ? '火魔法戒指3' : '水魔法戒指3';
  const reward = fire ? '忠诚之心、火灵勇士资格。火魔法戒指3可找沙拉曼达领取或补领。' : '水魔法戒指3可找阿葵丽雅领取或补领。';
  const held = c.palaceCount ? c.palaceCount(fire ? 20177 : 20180) : (c.ownItems ?? c).has(name);
  if (held || c.level < (fire ? 101 : 90) || !c.end(4) || !c.end(81) || !c.end(fire ? 110 : 112))
    return { kind:'done', reward };
  // 赶走对应黑暗使者前，入口送往战斗房间。
  if (c.now(175) && c.now(176) && !c.palaceCount?.(fire ? 20607 : 20606))
    return { kind:'done', reward:reward + '先打败控制该精灵的黑暗使者。' };
  const where = fire ? at(60313,29,15,'沙拉曼达') : at(60215,13,11,'阿葵丽雅');
  return { kind:'done', reward, step:{ text:'领取或补领' + name, where,
    tip:fire ? '离开道场后，可由火灵道场柜台的柯亚（13,8）传送。' : '从尼克斯水灵神殿进入水精灵洞窟。' } };
}

// 吉鲁岛西北角 300(159,116) 被山脉隔开：从东侧走北吉鲁通路 300(398,183) 进 30201，需一路下到地底 3 层 30203，
// 走另一出口 (50,65) 经 30204 → 30205(10,4) 出 300(272,134)；在 30201~30203（及南侧 65 级洞窟 30301~30305）若目标仍写 300 会被最短路在一层折返。
function giiruNorthWest(c: Ctx, who: string): Where {
  if (c.floor === 30201) return at(30202, 45, 19, '北吉鲁通路地下 2 层');
  if (c.floor === 30202) return at(30203, 55, 40, '北吉鲁通路地下 3 层');
  if (c.floor === 30203) return at(30204, 7, 42, '北吉鲁通路（地底 3 层另一出口）');
  if (c.floor === 30204) return at(30205, 10, 4, '北吉鲁通路西出口');
  if (c.floor >= 30301 && c.floor <= 30305) return at(30307, 10, 6, '吉鲁岛洞窟北出口');
  return at(300, 159, 116, who);
}

// dodopupk1-8 初始在 (120,117)，真守卫可与其余七只换位。
const dragonGuards = [[120,117], [111,117], [92,115], [87,109], [80,92], [80,85], [78,72], [78,60]];
export function falseSummit(floor: number, x: number, y: number) {
  return floor === 60068 && x > 0 && y > 0 && !(x >= 23 && x <= 27 && y >= 33 && y <= 36);
}

function eggStep(c: Ctx): Step {
  const retry = falseSummit(c.floor, c.x, c.y);
  if (c.floor === 60068 && !retry) return { text: '飞龙蛋交阿谷拔', where: at(60068, 27, c.pure80 ? 33 : 34, '阿谷拔') };
  if (c.floor === 60066 || c.floor === 60067 || retry) {
    const [x, y] = dragonGuards[(c.dragonGuard ?? 0) % dragonGuards.length];
    return { text: retry ? '从假山顶返回五楼，换一只布兰恩' : '穿过四、五楼迷宫，打布兰恩上山顶',
      where: at(60067, x, y, '布兰恩'), tip: '四、五楼要来回走。真阿谷拔在山顶的小平台上。' };
  }
  return { text: '带飞龙蛋找阿谷拔进迷宫', where: at(60069, 52, 49, '阿谷拔'), tip: '萨伊洛山洞入口 705(96,11)' };
}

// sa50/dodo/dodopk*.arg：五层每条通道每隔六格有一名守卫，战胜后按脚本换位置。
// 每行对应一条通道，列依次是 y=7~11、13~17、19~23、25~29、31~35 这五段应打的守卫 y。
const gpGuards: Record<number, number[]> = {
  14: [6, 12, 18, 24, 36],
  27: [6, 12, 18, 24, 36],
  40: [12, 12, 18, 24, 30],
  53: [12, 12, 24, 24, 36],
};

function gpStep(c: Ctx): Step {
  // (40,36) 和 (53,6) 会送去萨伊洛。入口走 (27,36)，战后回头打 (40,12) 直接到四层。
  const x = c.y > 36 ? 27 : 14 + 13 * Math.round((c.x - 14) / 13);
  const y = c.y > 36 ? 36 : gpGuards[x]?.[Math.floor((c.y - 6) / 6)];
  if (!y) return { text: '从通道尽头上四层找库沙达', where: at(60077, 40, 40, '库沙达') };
  const action = c.y < y ? '回头挑战' : '挑战';
  return { text: `${action}暴龙GP团（${x}，${y}）`, where: at(60076, x, y, '暴龙ＧＰ团'),
    tip: '点守卫开战。带好钥匙和不可思议的贝壳，打赢传送后按新坐标继续。' };
}

// poru/mary02：交出第一封后按 NpcWarp 移动，重启回出生点（poru02.create borncenter=306,316,1,1）。只按实位置更新，避免模拟取物改变导航。
export const DOCUMENT_SPOTS = [[306,316], [184,373], [184,394], [156,373], [218,297], [228,293], [163,373]]
  .map(([x,y]) => at(500, x, y, '萨姆吉尔'));
const documentSpots = DOCUMENT_SPOTS;
const DOCUMENT_SECOND_ORDER = [documentSpots[1], documentSpots[0], ...documentSpots.slice(2)];
function documentOrder(second: boolean) { return second ? DOCUMENT_SECOND_ORDER : documentSpots; }
function seenSamugirAt(spot: Where, seen: (name: string, spot?: { x: number; y: number }) => boolean) {
  if (spot === documentSpots[0]) {
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
      if (seen('萨姆吉尔', { x: spot.x + dx, y: spot.y + dy })) return true;
    return false;
  }
  return seen('萨姆吉尔', spot);
}
export function documentTarget(last: Where | undefined, second: boolean, pos: { x: number; y: number }, seen: (name: string, spot?: { x: number; y: number }) => boolean) {
  const order = documentOrder(second);
  const near = order.find(w => Math.max(Math.abs(pos.x - w.x), Math.abs(pos.y - w.y)) <= 4);
  const target = last && order.includes(last) ? last : order[0];
  const visible = order.filter(w => seenSamugirAt(w, seen));
  if (visible.length === 1) return visible[0];
  if (visible.length > 1 && near) return near;
  if (near !== target) return target;
  return order[(order.indexOf(target) + 1) % order.length];
}

// 门口检查主角背包，同行伙伴的通行证由 supplies 在过门前取回。
function titanPass(c: Ctx) {
  if (c.floor === 5532 || !c.end(65) || c.end(64) || c.has('泰坦部队的通行证')) return null;
  return {kind:'doing' as const,step:{text:'找泰坦队队员补领通行证',where:at(500,438,407,'泰坦队队员')}};
}

// 两座驻地都查主角的通行证。泰坦队长按岳之圣石、米兰达证、爱丽儿证的顺序补发。
function campPass(c: Ctx, camp: '米兰达' | '爱丽儿') {
  const inside = camp === '米兰达' ? [5536,5537,5538] : [5533,5534,5535];
  if (!c.now(64) || inside.includes(c.floor) || c.has(camp + '部队的通行证')) return null;
  const pass = titanPass(c); if (pass) return pass;
  const missing = !c.has('岳之圣石') ? '岳之圣石' : !c.has('米兰达部队的通行证') ? '米兰达部队的通行证' : '爱丽儿部队的通行证';
  return { kind: 'doing' as const, step: { text: '找泰坦队长补领' + missing, where: at(5532,31,13,'泰坦队长') } };
}

function stonePetNeed(c: Ctx, name: string, id: number): QState | null {
  const pet = c.pets.find(p => p.petId ? p.petId === id : p.name.includes(name));
  if (!pet) return { kind: 'doing', step: { text: `把任务宠${name}带回主角身上`, tip: '检查伙伴和宠物寄放处，队长只收指定的任务宠。' } };
  return null;
}

// 82、83 共用找回拉斯基的路线。同名白萝卜按服务端回传的说明区分。
function edenPrerequisite(c: Ctx): QState {
  return { kind: 'todo', step: { text: '先做完伊甸寻根', requires: c.end(4) ? 'ld81' : 'e4' } }
}

export function zooPets(c: Pick<Ctx, 'pets'>) {
  const find = (id: number, name: string) => c.pets.find(p =>
    p.petId ? p.petId === id : p.name === name)
  return [find(905, '雷尔胖'), find(786, '波波顿'), find(854, '动物园养的拉斯基')]
}

// 纯净版的 NpcWarp 会在对话后移走 NPC。首项为出生格，其余为脚本给出的有效落点。
// event83_1a 的 7010(14,22) 超过了地图高度 18，不能作为目的地。
const edenSpots: Record<string, number[][]> = {
  // jaruga/event/ruri03 交日记后随机换位，出生点优先。
  伊布: [[200,158,1005],[200,215,1017],[200,198,1001],[200,186,1032],[200,173,1008],[200,99,1085],[200,115,1011],[200,218,953]],
  沙利斯园长: [[7001,29,8],[7001,29,9],[7001,30,8],[7001,30,9],[7001,31,8],[7001,31,9],[7001,29,10],[7001,30,10],[7001,31,10]],
  布伊太郎: [[7001,19,46],[7001,19,47],[7001,20,46],[7001,20,47],[7001,21,46],[7001,21,47],[7001,19,48],[7001,20,48],[7001,21,48]],
  里拉拉: [
    [7000,81,69],[7000,83,37],[7000,44,60],[7000,35,97],[7000,21,115],[7000,58,139],
    [7000,102,180],[7000,132,180],[7000,166,161],[7000,147,141],[7000,179,119],[7000,171,101],
    [7000,132,95],[7000,122,137],[7000,107,97],[7000,109,50],[7010,14,2],[7011,0,12],
    [7012,10,9],[7013,7,3],[7016,8,11],[7017,13,2],[7018,2,2],
  ],
  园丁伯特: [[7000,171,72],[7000,134,90],[7000,184,107],[7000,146,143],[7000,186,57]],
  找宠物的小孩: [[7000,115,157],[7000,101,70],[7000,160,112],[7000,44,117],[7000,23,96]],
  奇特的石头: [
    [60016,6,6],[60017,9,8],[60018,21,4],[60019,20,19],[60020,4,17],[60021,8,3],
    [60022,19,4],[60023,6,6],[60024,5,20],[60025,19,18],[60026,10,8],[60027,6,4],
    [60028,20,19],[60029,4,17],[60030,9,8],[60031,19,4],
  ],
  古瓜: [[7130,14,6],[7130,5,12],[7130,14,13]],
};
export function edenTarget(name: string, last: Where | undefined, floor: number, pos: {x:number; y:number},
  seen: (who: string, spot?: {x:number; y:number}) => boolean) {
  const spots = edenSpots[name];
  const npc = name === '园丁伯特' ? '园丁' : name;
  const visible = seen(npc) && spots.find(([f,x,y]) => f === floor && seen(npc, {x,y}));
  if (visible) return at(floor, visible[1], visible[2], name);
  const index = last ? spots.findIndex(([f,x,y]) => f === last.floor && x === last.x && y === last.y) : 0;
  const [f,x,y] = spots[index];
  if (floor !== f || Math.max(Math.abs(pos.x-x), Math.abs(pos.y-y)) > 3) return at(f,x,y,name);
  const next = spots[(index+1) % spots.length];
  return at(next[0], next[1], next[2], name);
}
// 新服回传当前落点。旧服/尚未收到数据时仍在本地轮询候选地点。
const liveOffsets: Record<string, number> = {
  多洛加: 3, 村子的学者: 6, 塔莉姆: 15,
  里拉拉: 24, 伊布: 27, 园丁伯特: 30, 找宠物的小孩: 33, 奇特的石头: 36,
  古瓜: 39, 沙利斯园长: 42, 布伊太郎: 45, 萨姆吉尔: 48, 老鼠: 51, 不死鸟: 54,
  里奥: 57, 窃贼亚曼塔: 60, 鬼王掉落的物品: 63, 窃贼贝特汉: 66, 宣传文件: 69,
  慰灵碑: 72, 研究书第二章: 75, 柯西: 78,
};
export function liveSpot(c: Pick<Ctx, 'pure80' | 'sideSpots'>, name: string) {
  const i = /^巫医00[1-6]$/.test(name) ? 81+3*(Number(name.slice(-1))-1) : liveOffsets[name], a = c.sideSpots;
  if (!c.pure80 || !a || i === undefined) return;
  const f = a[i], x = a[i + 1], y = a[i + 2];
  if (f > 0 && x >= 0 && y >= 0) return at(f, x, y, name);
}
function edenSpot(c: Ctx, name: string) {
  const live = liveSpot(c, name);
  if (live) return live;
  if (c.pure80 && c.movingSpot) return c.movingSpot(name);
  const [f,x,y] = edenSpots[name][name === '里拉拉' && !c.pure80 ? 1 : 0];
  return at(f,x,y,name);
}

const ZOO_RED_RADISHES = ['普通的红萝卜','大的红萝卜','有光泽的红萝卜','柯奥产的红萝卜'];
function lastRadish(c: Ctx) {
  return !!c.palaceCount?.(19715) || (c.ownItems ?? c).memo('白萝卜').some(m => m.includes('(11/11)') || m === '咬过的白萝卜');
}
function zooRadishConflict(c: Ctx): QState | null {
  const own = c.ownItems ?? c;
  if (own.memo('白萝卜').some(m => !m.includes('咬过')) || ['可以挖萝卜的铲子','伯特的铲子', ...ZOO_RED_RADISHES].some(n => own.has(n)))
    return { kind: 'doing', step: { text: '先存好铲子和多余的红、白萝卜，只留任务萝卜和贝壳，避免里拉拉收走任务物品' } };
  return null;
}

function laskiStep(c: Ctx): QState {
  if (!c.end(81)) return edenPrerequisite(c)
  if (!c.now(82)) return { kind: 'todo', step: { text: '先向沙利斯园长接动物园任务', where: edenSpot(c, '沙利斯园长') } }
  if (!c.now(71)) {
    // 伙伴快捷转生不会设置 NOWEV=71。只跟随主角去精灵王的路线。
    const requires = !c.end(4) ? 'e4' : !c.end(70) ? 'tmaley'
      : !c.end(39) ? 'tearth' : !c.end(40) ? 'tfire' : !c.end(42) ? 'twind' : !c.end(46) ? 'twater' : 'tpet'
    return { kind: 'doing', step: { text: '先由主角完成宠物转生（71 号）', requires } }
  }
  if (c.now(83) && c.floor === 60040) return { kind: 'doing', step: { text: '带第十段咬过的白萝卜，单人找少年进地下通道', where: at(60040, 21, 10, '少年') } }
  if (c.now(83) && c.floor >= 60041 && c.floor <= 60045) {
    if (c.floor === 60045) return { kind: 'doing', step: { text: '留一个宠物空位，找席格拿动物园养的拉斯基', where: at(60045, 8, 7, '席格') } }
    const own = c.ownItems ?? c;
    if (c.has('黑色的旗')) {
      if (!own.has('黑色的旗') && c.compHas('黑色的旗')) {
        return { kind: 'doing', step: { text: `先从伙伴${c.compHas('黑色的旗')}身上取回黑色的旗`, tip: '席格开战前只认主角背包里的黑色的旗（19718），取回后再找席格开打。' } }
      }
      return { kind: 'doing', step: { text: '带黑色的旗找席格打一场（席格+不良少年+格尔希洛，70~80 级）', where: at(60044, 8, 7, '席格'), tip: '席格开战前会检查并收走黑色的旗（19718），打赢后传到 60045 领动物园养的拉斯基。' } }
    }
    if (c.floor === 60044) {
      return { kind: 'doing', step: { text: '先回地下通道 3 层遇敌打不良少年，拿到黑色的旗再找席格', where: at(60043, 35, 34, '伊甸地下通道 3 层'), tip: '60044 没有遇敌，席格开战前必须出示黑色的旗（19718），没旗子会被拒战；回 60041～60043 打不良少年掉落。' } }
    }
    return { kind: 'doing', step: { text: '先在地下通道打不良少年拿黑色的旗，再往下找席格', where: at(60043,35,34,'伊甸地下通道三层'), tip: '席格开战前会检查并收走黑色的旗（19718），没旗子会被拒战；沿路在 60041～60043 遇敌打不良少年掉落。' } }
  }
  const shell = shellNeed(c); if (shell) return shell;
  if (!c.now(83)) return { kind: 'todo', step: { text: '找伊甸园的里拉拉，说“啦啦”', where: edenSpot(c, '里拉拉') } }
  const whites = c.memo('白萝卜')
  // 旧存档可能同时有几段，里拉拉按从后到前的顺序判断。
  const bite = whites.some(m => m.includes('咬过'))
  const stage = Math.max(0, ...whites.map(m => Number(m.match(/咬过的白萝卜 [(](\d+)\/11[)]/)?.[1] ?? 0)))
  if (c.has('上等白萝卜') || bite) {
    const conflict = zooRadishConflict(c); if (conflict) return conflict
    if (stage >= 1 && stage < 7) return { kind: 'doing', step: {
      text: `第 ${stage}/11 段，对里拉拉说“啦啦”，读到第 7 段去打项圈`,
      where: edenSpot(c, '里拉拉'), tip: '一段剧情确认一次，里拉拉移动后再点前往寻找。换到第7段先去打项圈，第9段再去拿黑色的服。中断可接着读。' } }
    if (stage === 7 && !c.has('格尔希洛的项圈'))
      return { kind: 'doing', step: { text: '带第 7 段白萝卜在伊甸园走动，打凶悍的格尔希洛拿项圈', where: at(7000, 25, 151, '格尔希洛出没处') } }
    if (stage === 9 && !c.has('黑色的服'))
      return { kind: 'doing', step: { text: '带第 9 段白萝卜在伊甸园走动，打不良少年拿黑色的服', where: at(7000, 108, 144, '不良少年出没处') } }
    if (stage === 10) return { kind: 'doing', step: { text: '带第 10 段白萝卜，从伊甸园（21,63）进地下通道，单人找少年', where: at(60040, 21, 10, '少年') } }
    return { kind: 'doing', step: { text: '带' + (stage ? '第 ' + stage + ' 段白萝卜' : bite ? '咬过的白萝卜' : '上等白萝卜') + '和贝壳找里拉拉说“啦啦”', where: edenSpot(c, '里拉拉') } }
  }
  const radishTip = '可提前准备柯奥产的红萝卜（红萝卜4），1～3号也能交。红白各一根，白萝卜普通的即可。留一个空格，伯特会收回铲子。'
  const white = c.has('白萝卜')
  const red = ZOO_RED_RADISHES.some(n => c.has(n))
  if (white && red) return { kind: 'doing', step: { text: '红白萝卜齐了，找园丁伯特说“啦啦”换上等白萝卜', where: edenSpot(c, '园丁伯特'), tip: radishTip } }
  if (!c.has('可以挖萝卜的铲子') && !c.has('伯特的铲子')) return { kind: 'doing', step: { text: '找园丁伯特借铲子（说“铲子”）', where: edenSpot(c, '园丁伯特'), tip: radishTip } }
  if (!white) return { kind: 'doing', step: { text: '点白萝卜（176,73），普通的也能交', where: at(7000, 176, 73, '白萝卜'), tip: radishTip } }
  return { kind: 'doing', step: { text: '点旁边的红萝卜（176,71），任意品种都能交', where: at(7000, 176, 71, '红萝卜'), tip: radishTip } }
}

// 两张洞窟共用 sb_muge1/2。守卫战后都落在 41 的 (33/34,39)，身后 40 行会弹回外侧。
// heroic1~60.arg：每张地图有 4×3 间 60 格的房间，每 12 层的守卫在 8212。
const heroicGuards = [
  [216,28],[212,66],[216,152],[158,33],[153,66],[150,124],[96,6],[96,80],[97,130],[30,3],[8,64],[207,29],
  [216,12],[191,65],[213,128],[154,3],[157,73],[126,124],[70,11],[93,64],[71,134],[27,30],[33,81],[207,69],
  [200,5],[193,90],[196,141],[149,23],[130,64],[136,146],[97,8],[96,80],[90,148],[19,18],[8,64],[205,151],
  [211,27],[192,89],[195,143],[138,17],[154,70],[150,128],[73,26],[88,89],[74,142],[28,18],[29,88],[148,25],
  [211,27],[208,72],[209,149],[144,9],[151,71],[151,130],[74,23],[84,74],[91,146],[25,12],[25,81],[141,69],
];
export function heroStep(c: Pick<Ctx,'floor'|'x'|'y'|'now'|'end'|'has'|'ownItems'>): QState {
  const started = [151,152,153,154].some(id => c.now(id) || c.end(id));
  const cell = (3 - Math.floor(c.x / 60)) * 3 + Math.floor(c.y / 60) + 1;
  const room = c.floor === 8212 ? cell * 12 :
    c.floor >= 8200 && c.floor <= 8204 && cell < 12 ? (c.floor - 8200) * 12 + cell : 0;
  // 151/152 记录领过哪段战利品，不是房间传送点。重登入场后以实际位置为准。
  const n = room > 0 && room <= 60 ? room : 1;
  const [x,y] = heroicGuards[n - 1];
  const floor = n % 12 === 0 ? 8212 : 8200 + Math.floor((n - 1) / 12);
  const who = n === 20 ? '库克' : n === 40 ? '福恩奇邑' : n === 60 ? '斯洛伐特' : '守灵者';
  return {kind: n === 1 && !started ? 'todo' : 'doing', step: {
    text: n===1 && !started && (c.ownItems??c).has('流星手套')
      ? '已持有流星手套，点前往可再战第1层' : '英雄战场第' + n + '层，挑战' + who,
    where: at(floor,x,y,who),
    alternate: n === 1 && c.floor === 8200 ? at(8200,208,29,'小护士') : undefined,
    tip: '入口在萨伊那斯（396,186）。单人挑战，可带战宠，场内不能组队。击败守卫自动前进，重新入场或登出重进会回到第一层，须重新挑战。' +
      (n === 1 || n === 20 ? '若只听到「想和我过招还怕没有机会吗」，等其他玩家打完再对话。' : ''),
  }};
}

function dreamStep(c: Ctx, text: string): Step {
  const inside = c.floor === 41 || c.floor === 42;
  if (inside && c.x >= 22 && c.x <= 47 && c.y >= 23 && c.y <= 39)
    return { text, where: at(c.floor, 34, 25, '梦见的仙人') };
  const hour = gameHour();
  const floor = inside ? c.floor : hour > 300 && hour <= 700 ? 42 : 41;
  return { text: '先打败奇卡洛斯，再' + text, where: at(floor, 34, 41, '奇卡洛斯'),
    tip: '白天从沙姆岛（97,120）进洞，晚上走（87,101）。两处守卫都是10只一场，最高56级，建议组队备药。胜后向北走，别踩回身后的传送格。' };
}

// 过去的波拉岛进出都要给黑乌力看贝壳，通行证只管驻地。岛内遗失贝壳时，
// 不能再让玩家按原路找黑乌力出岛。用回记录点离开后再按通常流程补领。
function pastPoru(floor: number) {
  return floor === 500 || (floor >= 5500 && floor <= 5538) || floor === 5544 || floor === 5545;
}
function poruShell(c: Ctx) {
  const need = shellNeed(c);
  if (need?.step.where && pastPoru(c.floor))
    return { kind: 'doing' as const, step: { text: '缺不可思议的贝壳，先点左上角「回记录点」离岛', tip: '黑乌力不让无贝壳的角色通过。回去后继续追踪补领贝壳。' } };
  return need;
}
export function poruRoute(read: QuestDef['state']): QuestDef['state'] {
  return c => {
    const state = read(c);
    const to = state.step?.where?.floor;
    if (!c.pure80 || !to || state.kind === 'done' || state.kind === 'locked') return state;
    // 山顶黑乌力和龙穴守卫还要再检查一次，已进龙王房间则可直接对话。
    if (pastPoru(c.floor) === pastPoru(to) && !(to === 5511 && c.floor !== 5511)) return state;
    const need = poruShell(c);
    if (!need) return state;
    // 例如在过去的父亲家，没有贝壳也能原地把光明印交给父亲。
    const alt = state.step?.alternate;
    if (alt && pastPoru(c.floor) === pastPoru(alt.floor))
      return { ...state, step: { ...need.step, alternate: alt, tip: state.step?.tip } };
    return { ...state, step: need.step };
  };
}

export const LATE_REGION_QUESTS: QuestDef[] = [

  // ==== 吉鲁岛、沙姆岛、猜谜三兄弟的家 ====
  // 数据出处都在 upstream/_run/gmsv/data/npc 下，和流出 8.0 逐文件比过一样（sa70/honor/honor1.arg 只差台词编码）。

  // 出处：giiru/event/garunaev1~（雪鲁/左恩巴 23/24、美鲁/加洛在没落的矿坑 5 楼 31205）、giruev2_*（帕鲁 31103(18,10)、邦恩达鲁 31003(13,5) 的 25/26）
  {
    id: 'lj23', title: '【吉鲁岛】美鲁娜族和加特洛族（23~26 号）', level: 45,
    state: (c) => {
      const paru = at(31103, 18, 10, '族长帕鲁（美鲁娜族）'), bon = at(31003, 13, 5, '族长邦恩达鲁（加特洛族）');
      if (c.end(25)) return { kind: 'done', reward: '美鲁娜矿石（两种矿石 + 贝壳可找美鲁换卡鲁娜矿石）' };
      if (c.end(26)) return { kind: 'done', reward: '加都洛矿石（两种矿石 + 贝壳可找加洛换卡鲁娜矿石）' };
      if (c.end(23) || c.end(24)) {
        if (c.now(25) && c.has('邦恩达鲁的回信')) return { kind: 'doing', step: { text: '回信交给帕鲁', where: paru } };
        if (c.now(25) && c.has('帕鲁的信')) return { kind: 'doing', step: { text: '把信送给邦恩达鲁', where: bon } };
        if (c.now(26) && c.has('帕鲁的回信')) return { kind: 'doing', step: { text: '回信交给邦恩达鲁', where: bon } };
        if (c.now(26) && c.has('邦恩达鲁的信')) return { kind: 'doing', step: { text: '把信送给帕鲁', where: paru } };
        // 两族都能委托送信。原信或回信丢失后，只有本次委托的族长会重写原信。
        if (c.now(25)) return { kind: 'doing', step: { text: '找帕鲁补领信件，再送给邦恩达鲁', where: paru } };
        if (c.now(26)) return { kind: 'doing', step: { text: '找邦恩达鲁补领信件，再送给帕鲁', where: bon } };
        return { kind: 'todo', step: { text: '找一边的族长帮忙送信', where: c.end(24) ? bon : paru, alternate: c.end(24) ? paru : bon, tip: '帕鲁这边给美鲁娜矿石（25 号），邦恩达鲁那边给加都洛矿石（26 号），只能做一边' } };
      }
      if (c.level < 31) return { kind: 'locked', step: { text: '31 级才能接' } };
      // 12-17 老板：到了 5 楼才发现没贝壳交不了。美鲁/加洛要身上有「不可思议的贝壳」（2414）才完成 23/24（garunaev3），
      // 没有的话先回雪鲁/左恩巴，进行中又没贝壳他会再给一个（garunaev2 NOWEV=23&ITEM!=2414 → GetItem:2414）
      const shell = c.has('不可思议的贝壳'), mate = shell ? '' : c.compHas('不可思议的贝壳');
      const noShell = (who: string, w: ReturnType<typeof at>) => ({ kind: 'doing' as const, step: mate
        ? { text: `贝壳在伙伴${mate}身上，先拿到你自己身上`, tip: '美鲁/加洛只看你自己身上有没有贝壳' }
        : { text: `先找${who}拿不可思议的贝壳`, where: w, tip: '没有贝壳美鲁和加洛不收；任务进行中丢了贝壳，他会再给一个' } });
      if (c.now(24)) return shell ? { kind: 'doing', step: { text: '带贝壳去矿坑 5 楼找加洛', where: at(31205, 12, 12, '加洛（没落的矿坑 5 楼）'), tip: '身上要有不可思议的贝壳。矿坑入口 300(444,494)，一路往下走' } } : noShell('左恩巴', at(31003, 16, 8, '附近的左恩巴'));
      if (c.now(23)) return shell ? { kind: 'doing', step: { text: '带贝壳去矿坑 5 楼找美鲁', where: at(31205, 12, 11, '美鲁（没落的矿坑 5 楼）'), tip: '身上要有不可思议的贝壳。矿坑入口 300(444,494)，一路往下走' } } : noShell('雪鲁', at(31103, 16, 8, '附近的雪鲁'));
      return { kind: 'todo', step: { text: '美鲁娜族的乌力不见了', alternate: at(31003,16,8,'附近的左恩巴'), where: at(31103, 16, 8, '附近的雪鲁'), tip: '他会给你不可思议的贝壳，去矿坑 5 楼找美鲁时要带着。美鲁娜的洞窟入口 300(448,405)；也可以去加特洛的洞窟 300(383,432) 找左恩巴 31003(16,8)，两边首奖选一只，之后五楼能抓齐' } };
    },
  },
  // 出处：giiru/event/giruev2_*（帖尼姆 31805(19,21)、巴巴洛 (33,23)、矿工巴卡斯 sb_bac (26,23) 59~61 级）；阿斯玛鲁原石在 group 508 带巴巴洛的许可证才出
  {
    id: 'lj27', title: '【吉鲁岛】阿斯玛鲁矿山的采掘权（27 号）', level: 58,
    state: (c) => {
      const teni = at(31805, 19, 21, '帖尼姆（阿斯玛鲁矿山 5 楼）'), baba = at(31805, 33, 23, '巴巴洛');
      if (c.end(27)) return { kind: 'done', reward: '六楼永久免费。图鉴带路抓1级奇卡宝斯（5,7）、奥卡洛斯（38,38）', step: { text: '免费进入矿山六楼', where: at(31806,5,7,'奇卡宝斯出没处'), tip: '在五楼找入场管理人，选择进入。' } };
      if (c.level < 30) return { kind: 'locked', step: { text: '30 级才能接' } };
      if (c.has('采掘权利书')) return { kind: 'doing', step: { text: '权利书交给帖尼姆', where: teni } };
      if (c.has('参加许可证')) return { kind: 'doing', step: { text: '和矿工巴卡斯比一场', where: at(31805, 26, 23, '矿工巴卡斯'), tip: '单挑59～61级矿工，备好回复药。他蓄力后，下一回合选防御。平时别一直防御，他会破防。' } };
      if (c.has('阿斯玛鲁矿石')) return { kind: 'doing', step: { text: '矿石交给巴巴洛', where: baba } };
      if (c.has('巴巴洛的许可证')) return { kind: 'doing', step: { text: '在矿山 1~3 楼打阿斯玛鲁原石', tip: '从五楼下到三楼就能遇敌，带许可证打败原石必得矿石，拿到即停', where: at(31803,13,16,'阿斯玛鲁矿山三楼遇敌区') } };
      if (c.now(27)) return { kind: 'doing', step: { text: '找巴巴洛要许可证', where: baba } };
      return { kind: 'todo', step: { text: '帖尼姆团缺一个比赛选手', where: teni, tip: '矿山入口 300(483,196)，往上走到 5 楼' } };
    },
  },
  // 出处：giiru/event/event30_*（管理人 31902(9,7)、看门者 31903(39,4)）、event54/event29（精灵之石 31909(10,8)、哈恩的使者 (11,3)、真知之间 31910 只有 (8,9) 送对、精灵之木 31911(10,6)）、库伊老爷爷 30600(15,10) 实际挂 king/event69_1，优先处理蛙洞护身符
  {
    id: 'lj29', title: '【吉鲁岛】采石场和真实之眼（29、30、54 号）', level: 62,
    state: (c) => {
      const kui = at(30600, 15, 10, '库伊老爷爷'), stone = at(31909, 10, 8, '精灵之石（采石场 8 楼）');
      if (c.end(29) && c.end(30) && c.end(54)) return { kind: 'done', reward: '守护精灵的衣服、宠物摩娜西普' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      // 转生会留下旧道具，先核对本轮事件。
      if (!c.now(30) && !c.end(30) && !c.now(54) && !c.now(29) && !c.end(29))
        return { kind: 'todo', step: { text: '采石场管理人在找帮手', where: at(31902, 9, 7, '采石所管理人'), tip: '采石场入口 300(239,98)，1 楼 31901(71,6) 进事务所' } };
      if (c.now(54) && c.now(69) && !c.has('库伊的闪亮护身符') && (!c.has('心性之镜') || c.end(29))) {
        return { kind: 'doing', step: { text: '先找库伊领蛙洞护身符', where: kui, tip: '库伊先处理找新藏的任务。领取护身符后留在自己背包里，再对话一次办理借镜或还镜。' } };
      }
      if (c.end(29)) return itemNeed(c, '心性之镜', kui, '库伊老爷爷在 54 号进行中、30 号完成且没镜子时可再给心性之镜') || { kind: 'doing', step: { text: '心性之镜还给库伊老爷爷', where: kui, tip: '带着心性之镜，还镜子给宠物摩娜西普' } };
      // 使者只收一颗真实之眼，进房后队里可能还有备用的。
      if (c.floor === 31911) return { kind: 'doing', step: { text: '和精灵之木说话', where: at(31911, 10, 6, '精灵之木') } };
      if (c.has('真实之眼')) {
        if (!c.now(29)) return { kind: 'doing', step: { text: '带真实之眼回精灵之石', where: stone } };
        if (c.floor === 31910) return { kind: 'doing', step: { text: '找对的那个精灵的使者', where: at(31910, 8, 9, '精灵的使者'), tip: '只有这一个送你去精灵之间，找错了会送回 5 楼、真实之眼被收走' } };
        return { kind: 'doing', step: { text: '找哈恩的使者进真知之间', where: at(31909, 11, 3, '哈恩的使者') } };
      }
      if (c.has('心性之镜')) {
        if ((c.floor < 31904 || c.floor > 31911) && !c.has('采石场的钥匙')) return itemNeed(c, '采石场的钥匙', at(31902, 9, 7, '采石所管理人'), '找管理人补领钥匙，带着它才能通过二楼')!;
        return { kind: 'doing', step: { text: '采石场6楼打精灵的使者', where: at(31907, 30, 25, '精灵的使者出没区'), tip: '带上心性之镜，关闭不遇敌。击败62～65级的精灵的使者，拿到真实之眼。', place: '吉鲁采石场 6 楼' } };
      }
      if (c.now(54)) {
        const again = c.has('库伊的闪亮护身符');
        return { kind: 'doing', step: { text: again ? '再和库伊对话借心性之镜' : '找库伊老爷爷借心性之镜', where: kui, tip: again ? '护身符用于蛙洞，先留在背包里。空出一格，直接点库伊老爷爷借镜。' : '库伊爷的家在吉鲁岛（266,294）' } };
      }
      if (!c.has('采石场的钥匙')) return itemNeed(c, '采石场的钥匙', at(31902, 9, 7, '采石所管理人'), '30 号进行中丢了钥匙可再领；带着钥匙过 2 楼看门者')!;
      return { kind: 'doing', step: { text: '爬到采石场 8 楼找精灵之石', where: stone, tip: '2 楼看门者看到钥匙才放行' } };
    },
  },
  // 出处：giiru/event/ev28_*（吉诺 31701(29,44)、各层“表示选择的图像”、奇洛斯 31705(25,21)）、ev31（6 楼 31706 五兄弟，GetPet 54/57/55/56/481）；6 楼底下 sb_5b1~5 是 64~68 级单挑
  {
    id: 'lj28', title: '【吉鲁岛】五兄弟的山寨（28、31 号）', level: 60,
    state: (c) => {
      const pick: Where[] = [
        at(31701, 8, 5, '表示选择的图像（1 楼答案）'), at(31702, 43, 43, '表示选择的图像（2 楼答案）'), at(31703, 27, 43, '表示选择的图像（3 楼答案）'),
        at(31704, 40, 22, '表示选择的图像（4 楼答案）'), at(31705, 17, 40, '表示选择的图像（5 楼答案）'),
      ];
      if (c.end(31)) return { kind: 'done', reward: '饰品和宠物' };
      if (c.end(28)) {
        // ev28_end 交答案只完成 28。再对话接 31 后，wpm_31705_25_8 才放行；地图上的 (25,3) 不可走。
        const giver = at(31705, 25, 21, '奇洛斯（5 楼）');
        if (!c.has('智慧的结晶')) return { kind: 'doing', step: { text: '回 5 楼找奇洛斯补领结晶', where: giver, tip: '若提示放弃挑战，先确认结晶确实丢失，再放弃本次挑战并重新接取。' } };
        if (!c.now(31)) return { kind: 'doing', step: { text: '再找奇洛斯，接下最后的挑战', where: giver, tip: '拿到结晶后再对话一次，答应挑战，浦鲁德才会放行。' } };
        if (c.floor !== 31706) return { kind: 'doing', step: { text: '找浦鲁德传送到 6 楼', where: at(31705, 25, 8, '浦鲁德（5 楼）'), tip: '和浦鲁德对话，确认上楼。不用走到他身后的石柱。' } };
        // sb_5b5 胜后落在 (15,16)。genout/ev28.create 只有第二条通道的 (14~15,60) 传到领奖区。
        // 其余四条通道互不相通，分别退回五楼或岛上，不能把它们当作领奖路线。
        if (c.y >= 60) return { kind: 'doing', step: { text: '挑战布鲁德（15，63）', where: at(31706, 15, 63, '布鲁德（挑战区）'), tip: '选布鲁德这条通道才能到领奖区。其他通道会送回五楼或岛上。领奖仍可五选一。' } };
        if (c.y >= 15) {
          if (c.x < 13 || c.x > 16) return { kind: 'doing', step: { text: '走错通道，返回找浦鲁德', where: at(31705, 25, 8, '浦鲁德（5 楼）'), tip: '沿通道走到出口，重新上楼后挑战布鲁德。智慧的结晶可以继续用。' } };
          return { kind: 'doing', step: { text: '踩（15，60）传到领奖区', where: at(31706, 26, 4, '五兄弟（领奖区）'), tip: '沿通道走到尽头，踩传送格。点前往会自动穿过传送格。' } };
        }
        return { kind: 'doing', step: { text: '上排五选一，交结晶领奖', where: at(31706, 26, 4, '五兄弟（领奖区）'), tip: '宠物栏和背包各留一格。利诺恩给利则诺顿，吉诺给邦奇诺，奇洛斯给扬奇洛斯，浦洛斯给邦浦洛斯，浦鲁德给布鲁顿。只能选一次。' } };
      }
      if (c.level < 31) return { kind: 'locked', step: { text: '31 级才能接' } };
      if (c.now(28)) {
        const n = [1, 2, 3, 4, 5].findIndex((i) => !c.has(`问题${i}的答案用纸`));
        if (n < 0) return { kind: 'doing', step: { text: '五张答案交给奇洛斯（登出前交齐）', where: at(31705, 25, 21, '奇洛斯（5 楼）'), tip: '有一张错就全部收走重来' } };
        return { kind: 'doing', step: { text: `去 ${n + 1} 楼答第 ${n + 1} 题`, where: pick[n], tip: '答案用纸登出后消失。请连续答完五题再交卷，选错可点击正确图像重答。' } };
      }
      return { kind: 'todo', step: { text: '吉诺要考你五道题', where: at(31701, 29, 44, '吉诺'), tip: '山寨入口 300(343,191)' } };
    },
  },
  // 出处：giiru/event/sink/sink03（巴那姆湖的老人 300(407,298) 关键词装水）、giiru/banam.arg（带路人 300(394,340)，先退出原队再加入带路人的队伍）、sink044*（多洛加，深红洞窟 1/4/5/8 楼）、sink06（火的使者 30016 随机给装备）；空壶在 30504(10,11) 看守者处买。没有事件号，能反复做
  {
    id: 'ljpot', title: '【吉鲁岛】巴那姆的水壶（能反复做）', level: 70,
    state: (c) => {
      if (c.level < 65) return { kind: 'locked', step: { text: '65 级才能进深红的洞窟' } };
      const inBanamCave = c.floor === 30501 || c.floor === 30502 || (c.floor >= 30505 && c.floor <= 30511);
      if (c.has('巴那姆的水壶')) {
        const onLake = c.floor===300 && c.x>=395 && c.x<=407 && c.y>=297 && c.y<=310;
        // 相同的 3/7、4/7 既可能刚装好，也可能已经喂过。优先读物品编号。
        // 火的使者按 2712 到 2718 的顺序收壶。已喂过的壶先交，再处理备用的满壶和空壶。
        const pot = [2712,2713,2714,2715,2716,2717,2718,2709,2710,2711,2708].find(id=>c.palaceCount?.(id));
        if (c.floor === 300 && c.partyLeader === '巴那姆湖带路人') {
          return { kind:'doing', step:{ text:'在聊天栏说「出发」，已开船请等靠岸', tip:'到站自动离队。找老人说「很多」装水，带水乘船返岸后去深红洞窟。' } };
        }
        const filled = pot ? pot>2708 : c.memo('巴那姆的水壶').some(m=>/现在的水量|装有巴那姆湖水/.test(m));
        if (onLake && filled)
          return {kind:'doing',step:{text:'带水壶找巴那姆湖带路人乘船返回',where:at(300,407,301,'巴那姆湖带路人'),tip:'在老人南边等带路人回来，加入他的队伍说「出发」。'}};
        if (pot && pot>=2712) {
          if (c.now(40) && !c.end(40)) return {kind:'doing',step:{text:'火的使者正等你完成火精灵仪式',requires:'tfire'}};
          const pet = (c.waterFill ? c.waterFill===3 : pot<=2714)?' · 克利多斯':'';
          return {kind:'doing',step:{text:'已喂过，直接交火的使者'+pet,where:at(30016,29,36,'火的使者'),tip:'喂一次就可以交壶换装备。装很多水还能解锁克利多斯补抓。'}};
        }
        if (filled) {
          const [f,x,y]=c.sideSpots?.slice(3)??[];
          return {kind:'doing',step:{text:'给这只多洛加喂一次水',where:at(f||30001,x||38,y||5,'多洛加'),tip:'跟随标记，其他同名恐龙喝水量不同。喂一次就去交壶。'}};
        }
        if (c.floor === 30504 || c.floor === 30503) {
          return {
            kind: 'doing',
            step: {
              text: c.floor === 30504 ? '走 (22,19) 出看守者房间（不要下楼），再找带路人去老人处装水' : '先上楼回看守者房间出洞（不要进深红 8 楼），再找带路人去老人处装水',
              where: at(30504, 22, 19, '看守者房间出口'),
              tip: ((c.inParty ?? c.companion?.joined) ? '出洞后先解散队伍，' : '') + '走 30504(22,19) 出到吉鲁岛 (388,337)，找旁边 (394,340) 巴那姆湖带路人去老人处装水，不要走 (22,5) 下楼',
            },
          };
        }
        if (inBanamCave) {
          return {
            kind: 'doing',
            step: {
              text: '先往回上楼出洞（不要下楼），再找巴那姆湖带路人去老人处装水',
              where: at(300, 394, 340, '巴那姆湖带路人'),
              tip: ((c.inParty ?? c.companion?.joined) ? '出洞后先解散队伍，' : '') + '经 30502(31,30) → 30501(15,2) 出吉鲁岛 (383,299)，找 (394,340) 带路人去老人 (407,298) 装水',
            },
          };
        }
        if (onLake) {
          return { kind: 'doing', step: { text: '对老人说水量 · '+((c.habitats??0)&128?'克利多斯补抓已开':'很多→克利多斯'), where: at(300, 407, 298, '巴那姆湖的老人'), tip: '只有选“很多”能解锁克利多斯。按标记喂一次多洛加，再交9楼火的使者换装备。' } };
        }
        if (c.inParty ?? c.companion?.joined) {
          return { kind: 'doing', step: { text: '点巴那姆湖带路人解散队伍，再点他确认组队', where: at(300, 394, 340, '巴那姆湖带路人'), tip: '先退出原队伍，再点带路人确认组队，说「出发」，到站后找 (407,298) 老人处说「很多 / 一半 / 一点点」装水，乘船返回岸边，按标记找多洛加喂一次，交 9 楼火的使者 30016(29,36)' } };
        }
        return { kind: 'doing', step: { text: '点击巴那姆湖带路人确认组队，说「出发」过湖装水', where: at(300, 394, 340, '巴那姆湖带路人'), tip: '点带路人确认组队，说「出发」，到站后找 (407,298) 老人处说「很多 / 一半 / 一点点」装水；乘船返岸后按标记喂一次多洛加；喝过的壶交 9 楼火的使者 30016(29,36) 随机换装备' } };
      }
      if (inBanamCave) {
        return { kind: 'todo', step: { text: '先上楼出洞（不要下楼），从吉鲁岛 (388,337) 进看守者房间买水壶', where: at(300, 388, 337, '巴那姆湖看守者房间入口'), tip: potHint } };
      }
      return { kind: 'todo', step: { text: '买一个巴那姆的水壶', where: at(30504, 10, 11, '巴那姆湖的看守者'), tip: potHint } };
    },
  },
  // 出处：sa70/snake/snake（蛇王守护 9355(22,4)，三条 120 级三墀大蛇）、snake_1（三墀蛇王 9356(8,9)，奖励后 CleanFlg:165 不留完成）、
  //       snake_2 系列（帖尼姆 / 采石所管理人 / 帕鲁各给一份协议书，邦恩达鲁给告知信件，伊拉给女神之泪）；密道守卫 5106(28,4) 要 LV>79&ENDEV=4
  {
    id: 'lj165', title: '【吉鲁岛】三墀蛇王的协议书（165 号）', level: 90,
    state: (c) => {
      if (c.has('火精灵力量封印石') || c.has('地精灵力量封印石')) return { kind: 'done', reward: '地封印石教美拉铁壁，火封印石教菲奇亚火线猎杀。四转100级起可到探索奖励领取1级贝路卡。' };
      if (c.level < 80 || !c.end(4)) return { kind: 'locked', step: { text: '80 级、做完成人仪式才能进达那密道' } };
      // 三份同名协议分属帕鲁、帖尼姆和采石场，遗失中间一份时按物品编号找人。
      const signed = [2393,2394,2392].map((id,i) => c.palaceCount ? c.palaceCount(id)>0 : c.count('协议书')>i);
      const n = signed.filter(Boolean).length;
      const gate = c.floor===9356 ? at(9356,8,9,'三墀蛇王')
        : c.floor===9355 || c.floor===9357 ? at(c.floor,22,4,'蛇王守护') : at(5106,28,4,'密道守卫');
      if (n>=3) return {kind:'doing',step:{text:'回蛇王处交三份协议书，领'+(c.has('女神之泪')?'火':'地')+'封印石',where:gate}};
      const tooth = c.palaceCount?.(2391) || c.has('三墀蛇牙') || c.has('叁墀蛇牙');
      if (!c.now(165) && !n && !tooth) return {kind:'todo',step:{text:'进达那密道，击败守护后向蛇王领三颗蛇牙',where:gate,tip:'三条120级大蛇。火封印石另需完成深红仪式（40号）。'}};
      if (!tooth) return itemNeed(c,c.pure80?'三墀蛇牙':'叁墀蛇牙',gate,'先取回寄放的蛇牙。遗失可向蛇王补领'+(3-n)+'颗，已签的协议保留')!;
      const fire = !c.has('女神之泪') && c.end(40);
      const choice = {alternate:fire?at(30016,26,30,'找伊拉领泪'):undefined,
        tip:c.has('女神之泪')?'已选火封印石（菲奇亚）。':fire?'想要火封印石，在交完蛇牙前找伊拉领泪，不消耗蛇牙。否则领地封印石（美拉）。':'默认地封印石。想要火封印石，先完成40号再带蛇牙找伊拉。'};
      const need = (id:string,title:string):QState => {
        const step=LATE_REGION_QUESTS.find(q=>q.id===id)?.state(c).step;
        return {kind:'doing',step:{...step,text:title+(step?' · '+step.text:''),subquest:id}};
      };
      if (!(c.end(25)||c.end(26))) return need('lj23','先完成两族送信（25或26号）');
      if (!signed[0]) return {kind:'doing',step:c.has('告知信件')
        ? {...choice,text:'带告知信件和蛇牙找帕鲁签第一份',where:at(31103,18,10,'族长帕鲁（美鲁娜族）')}
        : {...choice,text:'先找邦恩达鲁拿告知信件',where:at(31003,13,5,'族长邦恩达鲁（加特洛族）')}};
      if (!c.end(27)) return need('lj27','先完成采掘权（27号）');
      if (!signed[1]) return {kind:'doing',step:{...choice,text:'带帕鲁的协议找帖尼姆签第二份',where:at(31805,19,21,'帖尼姆')}};
      if (!(c.end(29)&&c.end(30))) return need('lj29','先完成采石场（29、30号）');
      return {kind:'doing',step:{...choice,text:fire?'想领火石先找伊拉，领地石直接找采石所管理人':'找采石所管理人签最后一份',where:at(31902,9,7,'采石所管理人')}};
    },
  },
  // 出处：sa70/honor/honor1.arg（皮尔 5100(36,29)，要 LV>29&ENDEV=4）；三样材料是 enemy1 里 982/984/986 号人龙（43~46 级）掉的，出在吉鲁岛野外。没有事件号，能反复做
  {
    id: 'ljpil', title: '【吉鲁岛】皮尔的勇士火锅', level: 46,
    state: c => {
      const pil=at(5100,36,29,'皮尔（达那村）');
      if(c.level<30 || !c.end(4)) return {kind:'locked',step:{text:'30 级、做完成人仪式'}};
      const miss=['邦奇诺的脚爪','扬奇洛斯的手爪','布鲁顿的牙'].filter(n=>!c.has(n));
      if(!miss.length) return {kind:'doing',step:{text:'三样材料交给皮尔，背包留两格',where:pil}};
      if(!((c.sidequest??0)&4)) {
        if(c.has('勇士火锅') || ((c.habitats??0)&4)) return {kind:'done',reward:'两份勇士火锅（全队解沉默），再找皮尔可重做。'};
        return {kind:'todo',step:{text:'找皮尔挑战吉鲁的成人仪式，换两份勇士火锅',where:pil}};
      }
      const where=miss[0]==='布鲁顿的牙'?at(300,400,275,'吉鲁岛南部布鲁顿'):at(300,370,180,'吉鲁岛北部人龙');
      return {kind:'doing',step:{text:'还差'+miss.join('、'),where,tip:'打对应人龙，胜利必掉，本区打够自动停止。'}};
    },
  },
  // 出处：sa70/wish/wish.arg（盖洛比 6000(54,76)，给富商的货物；收 1 只巨大玛恩摩换宠物忠诚肉片）；group1 带富商的货物出巨大玛恩摩（60 级），遇敌框在 300(85~233,37~195)
  {
    id: 'lsgai', title: '【沙姆岛】盖洛比的运货恐龙', level: 60,
    state: (c) => {
      const gai = at(6000, 54, 76, '盖洛比（奇努伊村）');
      if (((c.habitats ?? 0) & (1 << 1)) || c.has('宠物忠诚肉片')) return { kind: 'done', reward: '宠物忠诚肉片' };
      if (c.level < 30 || !c.end(4)) return { kind: 'locked', step: { text: '30 级、做完成人仪式' } };
      if (c.pets.some(p => (p.petId===8 || p.name==='巨大玛恩摩') && p.level===60 && !p.trans && (!p.shown || p.shown===p.name)))
        return { kind:'doing', step:{ text:'交一只任务捕获的60级巨大玛恩摩',where:gai,tip:'交出后无法取回。只收未改名、无装备、休息中的任务宠，请先收起骑宠和战宠。' } };
      if (c.has('富商的货物') && c.level<55) return {kind:'locked',step:{text:'人物达到55级才能捕捉60级巨大玛恩摩'}};
      if (c.has('富商的货物')) return { kind: 'doing', step: { text: '吉鲁岛(159,116)抓巨大玛恩摩', where: giiruNorthWest(c, '吉鲁岛西北部（159,116）'), tip: '由东侧走北吉鲁通路 300(398,183)，下到地底 3 层走另一出口 (50,65) 经西侧出 300(272,134)。队长带富商的货物，在目标附近反复遇敌。20% 遇到 60 级巨大玛恩摩。勾选任务捕捉，留一个空宠位。', place: '吉鲁岛西北部' } };
      return { kind: 'todo', step: { text: '找盖洛比领货，交任务象换忠诚肉片并解锁两个补抓点', where: gai } };
    },
  },
  // 出处：sa70/actuality/actuality1~11（第一个岛五个村各有九兄弟之一，sb_dou 40 级单挑，打赢给母亲的日记）、actuality6（欧吉姆特 6000(63,37) 换真诚的眼泪）
  {
    id: 'lsdia', title: '【沙姆岛】欧吉姆特和母亲的日记', level: 45,
    state: (c) => {
      if (c.has('真诚的眼泪')) return { kind: 'done', reward: '真诚的眼泪（复活光精灵）' };
      if (c.level < 30 || !c.end(4)) return { kind: 'locked', step: { text: '30 级、做完成人仪式' } };
      if (c.has('母亲的日记')) return { kind: 'doing', step: { text: '日记交给奇努伊村的欧吉姆特', where: at(6000, 63, 37, '欧吉姆特') } };
      const [f,x,y]=c.sideSpots??[];
      return {kind:'todo',step:{text:'单挑带着日记的九兄弟之一',where:at(f||1000,x||77,y||37,'九兄弟之一'),tip:'只有这位带着日记。战斗后位置会换，按最新标记走。'}};
    },
  },
  // 出处：sa70/true/true1（迪克 1400(94,73) 给治愈之水，换回特效药给疯狂药草）、true2（尊尼 6000(62,53)，带水和两种猎物单挑 80 级）
  {
    id: 'lsyao', title: '【沙姆岛】迪克的特效药', level: 80,
    state: medicineRoute,
  },
  // 出处：seimu/event/event01_1、01_2（村中的老人 6000(73,54) 给先见之光，32→33→34 按顺序；梦见的仙人 41/42(34,25) 收）；
  //       洞口 400(97,120) 白天进 41，晚上另一个洞口进 42（npcgen_timeman）；挡路的奇卡洛斯 / 卡卡金宝是 400/sb_muge1，54~56 级
  {
    id: 'ls32', title: '【沙姆岛】梦幻洞窟的先见之光（32~34 号）', level: 55,
    state: (c) => {
      if (c.end(34)) return { kind: 'done', reward: '空想三件套' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式', requires:'e4' } };
      const [no, gift] = c.end(33) ? [34, '空想的衣服'] : c.end(32) ? [33, '空想的帽子'] : [32, '空想的竖琴'];
      if (c.has('先见之光')) return { kind: 'doing', step: dreamStep(c, `把先见之光交给梦见的仙人（${no} 号，给${gift}）`) };
      if (c.now(no)) return { kind: 'doing', step: { text: '先见之光已丢失，找老人放弃再重接', where: at(6000, 73, 54, '村中的老人（奇努伊村）'), tip: '先见之光下线消失。老人问“果然还是太勉强了吗”时选是，结束这一次送光。再对话一次重新领取。' } };
      return { kind: 'todo', step: { text: `找村中的老人拿先见之光（${no} 号）`, where: at(6000, 73, 54, '村中的老人（奇努伊村）') } };
    },
  },
  // 出处：extra/event/hougyoku（村子的学者 6000(58,44)，LV>59 给结晶石；交四颗宝珠给月光的手镯，交完 NpcWarp 换地方）；
  //       宝珠怪是 group 711~714（90 级），带结晶石才出，框见 encount.txt
  {
    id: 'ls45', title: '【沙姆岛】四个宝珠（45 号）', level: 90,
    state: (c) => {
      const [f,x,y]=c.sideSpots?.slice(6)??[];
      const sage = at(f||6000,x||58,y||44,'村子的学者');
      if (c.end(45)) return { kind: 'done', reward: '月光的手镯' };
      if (c.level < 60) return { kind: 'locked', step: { text: '60 级才能接' } };
      if (!c.has('结晶石')) return { kind: c.now(45) ? 'doing' : 'todo', step: { text: '找学者要结晶石', where: sage, tip:'四地各取一颗宝珠，胜利必掉、够数停刷' } };
      const orbs: [string, Where][] = [
        ['地的宝珠', at(100, 633, 376, '萨伊那斯野外')],
        ['水的宝珠', at(200, 170, 617, '加鲁卡野外')],
        ['火的宝珠', giiruNorthWest(c, '吉鲁岛西北角')],
        ['风的宝玉', at(400, 75, 112, '沙姆岛南半边')],
      ];
      const miss = orbs.filter(([n]) => !c.has(n));
      if (!miss.length) return { kind: 'doing', step: { text: '四颗宝珠交给学者', where: sage, tip: '须在主角背包同时带齐结晶石和四颗宝珠；学者每次收完宝珠会轮换位置，若奇努伊村 (58,44) 不在，依次去卡鲁它那村 (53,101)、玛丽娜丝渔村 (44,39)、达那村 (5105,14,3) 找他' } };
      const [name, w] = miss[0];
      const tip = name === '火的宝珠'
        ? '带着结晶石这一带才出宝珠怪，90 级；由东侧走北吉鲁通路 300(398,183)，下到地底 3 层走另一出口 (50,65) 经西侧出 300(272,134)'
        : '带着结晶石这一带才出宝珠怪，90 级';
      return { kind: 'doing', step: { text: `打${name}（还差 ${miss.length} 颗）`, where: w, tip, place: name === '火的宝珠' ? '吉鲁岛西北角' : w.who } };
    },
  },
  // 出处：quiz/uketuke（玛丽娜丝道场柜台 2020(18,13) 卖入场卷 A/B）、uketuke2（卡鲁它那 4020，70 级以上卖 C）、
  //       quiz/equiz_01（魁司 44 号给会员证）、equiz_02（伊那多收会员证给金布伊；带回金布伊再给一张）、genout/wpm_810_28_13（进认定场）、
  //       genout/quz_812_28_14（猜谜大师 100 题全对给谜之箱子）、equiz_04（大师的弟子 812(32,24) 收箱子给左迪洛斯）
  {
    id: 'lq44', title: '【猜谜屋】猜谜大师（44、47 号）', level: 45,
    state: (c) => {
      const top = c.level >= 70 ? 850 : 810;
      const inado = at(top, 28, 16, '伊那多（猜谜三兄弟的家 12 楼）');
      if (c.end(47)) return { kind: 'done', reward: '金布伊（44 号）、左迪洛斯（47 号），均为原版奖励' };
      if (c.has('谜之箱子')) return { kind: 'doing', step: { text: '谜之箱子交给大师的弟子', where: at(812, 32, 24, '大师的弟子') } };
      if (c.end(44)) {
        if (c.has('猜谜专家的会员证')) return { kind: 'doing', step: { text: '进认定场，跟猜谜大师答 100 题', where: at(812, 28, 14, '猜谜大师'), tip: `12 楼 ${top}(28,13) 的人带你进认定场；100 题全对才给谜之箱子` } };
        const kin = c.pets.find((p) => p.name === '金布伊');
        if (kin) return { kind: 'doing', step: { text: '带金布伊找伊那多', where: inado, tip: '刚领到金布伊就再对话一次，离开后才需要重新买票。' } };
        return { kind: 'doing', step: { text: '带上伊那多给的金布伊' } };
      }
      if (c.has('猜谜专家的会员证')) return { kind: 'doing', step: { text: '会员证交给隔壁的伊那多', where: inado } };
      if (c.level < 30) return { kind: 'locked', step: { text: '30 级才能进猜谜三兄弟的家' } };
      if (Math.floor(c.floor / 10) >= 80 && Math.floor(c.floor / 10) <= 85) return { kind: 'doing', step: { text: '一层层答题、猜拳爬到 12 楼', where: at(top, 29, 16, '魁司（12 楼）'), tip: '每层弟子给参加券，答对 / 猜拳赢了上楼；道具交换卷下线消失，在 12 楼找兹奇换随机奖品' } };
      return c.level >= 70
        ? { kind: 'todo', step: { text: '买入场卷进猜谜三兄弟的家', where: at(4020, 18, 13, '入场卷贩售人（卡鲁它那道场）'), tip: '70 级以上买 C 票，每级 40 石币；不能组队' } }
        : { kind: 'todo', step: { text: '买入场卷进猜谜三兄弟的家', where: at(2020, 18, 13, '入场卷贩售人（玛丽娜丝道场）'), tip: '30~49 级 A 票每级 20 石币，50~69 级 B 票每级 40；不能组队' } };
    },
  },

  // ==== 波拉岛、伊甸的暴龙和海贼王、泪之海、英雄战场 ====
  // 来源：poru/（避难洞窟 5500 老爷爷接，龙王 5511(17,12) 交，EndSetFlg 63）；勾玉 poru 萨姆吉尔 5501(43,5) → 孙女 1013(14,16)
  {
    id: 'lb63', title: '【波拉岛】救孙女·红暴巴朵兰恩（63 号）', level: 105,
    state: (c) => {
      if (c.end(63)) {
        const hasGuard = (c.ownItems ?? c).has('龙王的守护');
        const pet = '巴朵兰恩（可提前领，新领需一转出战，骑乘需使用巴朵兰恩骑宠证，满一转80级可在萨姆吉尔庄园购买）';
        const note = hasGuard ? '龙王的守护可用于埋炎之圣石。' : '再与龙王对话可领 2 个龙王的守护（埋炎之圣石用）。';
        const exit = c.floor !== 5511 ? '' : c.pure80 && !c.has('不可思议的贝壳')
          ? '没带不可思议的贝壳，可点左上角「回记录点」离岛。'
          : '从（26,18）出洞，带贝壳找波拉岛（275,369）的黑乌力回萨村。';
        return { kind: 'done', reward: pet + '；' + note + exit, step: c.floor === 5511 && !hasGuard ? { text: '再找龙王领两件龙王的守护', where: at(5511, 17, 12, '龙王') } : undefined };
      }
      if (!c.now(63) && c.level < 80) return { kind: 'locked', step: { text: '80 级带不可思议的贝壳去波拉岛，找避难洞窟的老爷爷' } };
      // 已进房间时 boy04 只查任务进度，不需要为了补贝壳再打一遍守卫。
      if (c.floor !== 5511 || !c.now(63)) {
        const shell = c.pure80 ? poruShell(c) : shellNeed(c);
        if (shell) return { ...shell, kind: c.now(63) ? 'doing' : 'todo' };
      }
      if (!c.now(63)) {
        if (c.floor === 500 || (c.floor >= 5500 && c.floor <= 5538)) return { kind: 'todo', step: { text: '避难洞窟找走失孙女的老爷爷', where: at(5500, 12, 18, '走失孙女的老爷爷'), tip: '避难洞窟入口在 (355,341)' } };
        return { kind: 'todo', step: { text: '萨姆吉尔村找黑乌力去五十年前的波拉岛', where: at(1000, 71, 48, '黑乌力'), tip: '满80级，带不可思议的贝壳和黑乌力对话。组队时由队长带贝壳。' } };
      }
      const warning = c.count('萨姆吉尔的勾玉') < 5 ? '（交后仍可补领勾玉）' : '';
      if (c.floor === 5511) return { kind: 'doing', step: { text: '找龙王领宠，再对话领两件守护' + warning, where: at(5511, 17, 12, '龙王'), tip: '留一个宠位和两个道具空位。领宠后再跟龙王说一次话。' } };
      if (c.floor === 5510) return { kind: 'doing', step: { text: '打赢龙王的守卫' + warning, where: at(5510, 53, 17, '龙王的守卫'), tip: '硬仗：120 级红暴、成长 6，加 9 只随从。带不可思议的贝壳' } };
      return { kind: 'doing', step: { text: '上波拉山顶找黑乌力去龙穴' + warning, where: at(5509, 37, 35, '黑乌力'), tip: '从波拉岛 (599,469) 进水坝南方洞窟。洞内 (43,5) 找萨姆吉尔，补品要求见「五块勾玉」。沿途雷龙 95～105 级。' } };
    },
  },
  // 接取和完成救孙女后均可领取，0299 按本转逐块记录。poru/girl 在 ENDEV=63 后按五种编号兑换。
  {
    id: 'lbJade', title: '【波拉岛】萨姆吉尔的五块勾玉', level: 105,
    state: poruRoute(c => {
      const jade = '萨姆吉尔的勾玉';
      if (!c.end(63) && !c.now(63)) return { kind: 'locked', step: { text: '80 级带不可思议的贝壳上波拉岛，接「救孙女」。交龙王后，本转内仍能补领。' } };
      const parts = ['一', '二', '叁', '四', '五'];
      const pieces = (memos:string[]) => parts.map(part => memos.some(m => m.replace('三', '叁').includes('第' + part + '块')));
      // 背包里已齐五种时，额外佩戴、伙伴携带的重复件不影响整套兑换。
      const bag = pieces(c.bagItems?.memo(jade) ?? []);
      const memos = c.memo(jade);
      const fullBag = memos.length >= 5 && bag.every(Boolean);
      const found = fullBag ? bag : pieces(memos);
      const n = found.filter(Boolean).length;
      if (!fullBag && memos.length > n) return { kind: 'doing', step: { text: '勾玉说明不全或有重复，请按说明核对第一至第五块。交任务前务必集齐五种。' } };
      const redeemed = found.map((_,i) => c.end(208+i));
      if (redeemed.every(Boolean)) return { kind:'done', reward:'本转已兑换五块勾玉' };
      const progress = c.jade ?? 0;
      const index = found.findIndex((has,i) => !has && !redeemed[i] && !(progress & (1<<i)));
      if (index < 0) {
        if (found.some((has,i) => !has && !redeemed[i]))
          return { kind:'doing', step:{ text:'还有已领的勾玉不在背包，先检查仓库和伙伴，不能重复领取。' } };
        if (!c.end(63)) return { kind:'doing', step:{ text:'已带齐 5/5 块。见龙王后再找孙女兑换。', where:at(5511,17,12,'龙王') } };
        if (!fullBag && c.equipped?.(jade)) return {kind:'doing',step:{text:'先把萨姆吉尔的勾玉卸到背包，再找孙女兑换',tip:'五种都在背包时才能换首饰和五个祝福。单交只换祝福。'}};
        return { kind:'doing', step:{ text:n===5?'带齐五种勾玉交给孙女，换首饰和五个英雄的祝福':`剩余 ${n} 块交给孙女，单交只换祝福。`, where:at(1013,14,16,'老爷爷的孙女') } };
      }
      const orders = openOrders(progress);
      const missing = orders.filter(o => !(progress >> 16 & o.bit) || !c.has(o.name));
      const menu = missing.map(o=>o.name).join('、');
      const food = orders.find(o => o.bit === 1<<index);
      if (missing.length && (c.floor === 5500 || (food && missing.includes(food)))) {
        const need = shoppingList(missing, c.ownItems?.count ?? c.count);
        const tip = '主角打开道具 → 料理，选会料理的宠物，批量制作每样一份。任务配方必成，交龙王后仍可补领。';
        return { kind:'doing', step:{
          text:'制作' + menu + (need.length ? '，还缺' + need.join('、') : '，材料已齐'),
          where:need.length ? at(...jadeShop) : undefined, tip } };
      }
      const tip = menu ? '可先在避难洞窟（35,8）买齐食材，批量制作' + menu + '。'
        : '每次对话领一块，集齐五种再找孙女。交龙王后本转可补领。';
      return { kind:n || c.end(63) ? 'doing':'todo', step:{
        text:(food ? '带一份'+food.name+'，' : '')+'找萨姆吉尔领第'+(index+1)+'块勾玉',
        where:at(5501,43,5,'萨姆吉尔'), tip:(!food ? '本块补品已备好，不消耗背包物品。' : '')+tip } };
    }),
  },
  // 来源：poru/titan、poru/mary02（65 号：队员接，萨姆吉尔给两份公文，交队员换通行证）
  {
    id: 'lb65', title: '【波拉岛】泰坦部队的通行证（65 号）', level: 105,
    state: poruRoute(c => {
      if (c.end(65)) return { kind: 'done', reward: '泰坦部队的通行证' };
      if (!c.now(64)) return { kind: 'locked', step: { text: '先接 64 号（海底洞窟 玛丽娜丝）' } };
      const soldier = at(500, 438, 407, '泰坦队队员');
      if (!c.now(65)) return { kind: 'todo', step: { text: '找泰坦队队员接取公文委托', where: soldier } };
      const first = c.has('给米兰达队长的公文');
      if (first && c.has('给爱丽儿队长的公文')) return { kind: 'doing', step: { text: '两份公文交泰坦队队员换通行证', where: soldier } };
      const live = liveSpot(c, '萨姆吉尔');
      if (live) return { kind: 'doing', step: {
        text: first ? '带米兰达公文，再找萨姆吉尔拿爱丽儿公文' : '找萨姆吉尔拿米兰达公文',
        where: live, tip: '萨姆吉尔会移动。按最新位置寻找，两份公文都要放在主角身上。',
      } };
      const spot = c.documentSpot ?? documentOrder(first)[0];
      const idx = documentOrder(first).indexOf(spot) + 1 || 1;
      return { kind: 'doing', step: {
        text: first
          ? `带米兰达公文，再找萨姆吉尔拿爱丽儿公文（${idx}/${documentSpots.length} · ${spot.x},${spot.y}）`
          : `找萨姆吉尔拿米兰达公文（${idx}/${documentSpots.length} · ${spot.x},${spot.y}）`,
        where: spot,
        tip: '波拉岛共 7 处位置：' + documentSpots.map(p => p.x + ',' + p.y).join('、') + '。到达后若萨姆吉尔不在会自动切到下一处，再点前往即可。两份公文都要放在主角身上。',
      } };
    }),
  },
  // 来源：poru/team01（泰坦队长 66 接、55 交）、poru/mary04（小队长给鲁乌，EndSetFlg 66）
  {
    id: 'lb55', title: '【波拉岛】泰坦队·岳之圣石（66/55 号）', level: 105,
    state: poruRoute(c => {
      if (c.end(55)) return { kind: 'done', reward: '岳之圣石、米兰达和爱丽儿部队的通行证' };
      if (!c.end(65)) return { kind: 'locked', step: { text: '先做完 65 号（泰坦部队的通行证）' } };
      const pass=titanPass(c); if (pass) return pass;
      if (c.end(66)) {
        const need = stonePetNeed(c, '鲁乌', 720); if (need) return need;
        return { kind: 'doing', step: { text: '把鲁乌交泰坦队长，材料已备好', where: at(5532, 31, 13, '泰坦队长') } };
      }
      if (c.now(66)) return { kind: 'doing', step: { text: '找小队长领鲁乌（30级），直接带回队长处', where: at(5532, 28, 8, '小队长') } };
      return { kind: 'todo', step: { text: '找泰坦队长', where: at(5532, 31, 13, '泰坦队长'), tip: '驻地入口 500(451,391)' } };
    }),
  },
  // 来源：poru/team02（米兰达队长 67 接、56 交）、poru/mary06（小队长给迪欧，EndSetFlg 67）
  {
    id: 'lb56', title: '【波拉岛】米兰达队·涛之圣石（67/56 号）', level: 105,
    state: poruRoute(c => {
      if (c.end(56)) return { kind: 'done', reward: '涛之圣石' };
      if (!c.end(55)) return { kind: 'locked', step: { text: '先做完泰坦队（55 号）' } };
      const pass = campPass(c, '米兰达'); if (pass) return pass;
      if (c.end(67)) {
        const need = stonePetNeed(c, '迪欧', 719); if (need) return need;
        return { kind: 'doing', step: { text: '把迪欧交米兰达队长，材料已备好', where: at(5537, 4, 5, '米兰达队长') } };
      }
      if (c.now(67)) return { kind: 'doing', step: { text: '找小队长领迪欧（30级），直接带回队长处', where: at(5538, 7, 9, '小队长') } };
      return { kind: 'todo', step: { text: '找米兰达队长', where: at(5537, 4, 5, '米兰达队长'), tip: '驻地入口 500(409~411,621)' } };
    }),
  },
  // 来源：poru/team03（爱丽儿队长 68 接、57 交）、poru/mary05（训练师给加美，EndSetFlg 68）
  {
    id: 'lb57', title: '【波拉岛】爱丽儿队·岚之圣石（68/57 号）', level: 105,
    state: poruRoute(c => {
      if (c.end(57)) return { kind: 'done', reward: '岚之圣石、宠物斯天多斯' };
      if (!c.end(55)) return { kind: 'locked', step: { text: '先做完泰坦队（55 号）' } };
      const pass = campPass(c, '爱丽儿'); if (pass) return pass;
      if (c.end(68)) {
        const need = stonePetNeed(c, '加美', 721); if (need) return need;
        return { kind: 'doing', step: { text: '把加美交爱丽儿队长，材料已备好', where: at(5535, 4, 7, '爱丽儿队长') } };
      }
      if (c.now(68)) return { kind: 'doing', step: { text: '找训练师领加美（33级），直接带回队长处', where: at(5533, 38, 41, '训练师') } };
      return { kind: 'todo', step: { text: '找爱丽儿队长', where: at(5535, 4, 7, '爱丽儿队长'), tip: '500(224~226,429) 进驻地，再从 (19~20,33) 进房间' } };
    }),
  },
  // 来源：poru/mary13（龙王的守护换钥匙）、现代波拉岛 5541(44,7) 考古家（钥匙换炎之圣石）；没有事件号
  {
    id: 'lb64b', title: '【波拉岛】炎之圣石（埋龙王的守护）', level: 105,
    state: poruRoute(c => c.end(64) || (c.now(64) && c.has('炎之圣石')) ? { kind: 'done', reward: '炎之圣石' }
      : !c.end(63) ? { kind: 'locked', step: { text: '先做完 63 号（救孙女）' } }
        : c.now(64) && c.has('埋龙王守护的钥匙') ? { kind: 'doing', step: { text: '去现代波拉岛找考古家挖圣石', where: at(5541, 44, 7, '考古家'), tip: '奇努伊 6000(44,81) 坐加美航空到米兰达机场；泰坦洞穴入口 5540(451,391)' } }
          : !c.now(64) ? { kind: 'locked', step: { text: '先接 64 号（海底洞窟 玛丽娜丝）' } }
            : !c.end(65) ? { kind: 'locked', step: { text: '先做完 65 号，拿通行证才能进泰坦部队驻地', subquest: 'lb65' } }
            : c.has('龙王的守护') ? titanPass(c) ?? { kind: 'doing', step: { text: '龙王的守护交泰坦队队员埋起来', where: at(5532, 30, 32, '泰坦队队员'), tip: '交 2 个能挖出 2 块' } }
              : { kind: 'doing', step: { text: '找龙王要龙王的守护', where: at(5511, 17, 12, '龙王') } }),
  },
  // 来源：poru/mary（玛丽娜丝 5530(31,6) 接，ENDEV 63）、poru/mary01（萨姆吉尔 5530(28,8) 交四圣石，EndSetFlg 64）
  {
    id: 'lb64', title: '【波拉岛】四圣石（64 号）', level: 105,
    state: poruRoute(c => {
      if (c.end(64)) return { kind: 'done', reward: '宠物金格萨贝鲁' };
      if (!c.end(63)) return { kind: 'locked', step: { text: '先做完 63 号（救孙女）' } };
      if (!c.now(64)) return { kind: 'todo', step: { text: '海底洞窟找玛丽娜丝', where: at(5530, 31, 6, '玛丽娜丝'), tip: '入口 500(207,309)' } };
      // 总任务沿用分支的物品判断和目的地，交完公文后不再回到桥边。
      const follow = (id: string, label: string): QState => {
        const { step } = LATE_REGION_QUESTS.find(q => q.id === id)!.state(c);
        return { kind: 'doing', step: step && { ...step, text: label + ' · ' + step.text } };
      };
      if (c.end(55) && c.end(56) && c.end(57) && ['岳', '涛', '岚', '炎'].every(n => c.has(n + '之圣石')))
        return { kind: 'doing', step: { text: '四块圣石交萨姆吉尔', where: at(5530, 28, 8, '萨姆吉尔') } };
      if (!c.end(65)) return follow('lb65', '通行证');
      if (!c.end(55)) return follow('lb55', '岳之圣石');
      if (!c.has('岳之圣石')) return titanPass(c) ?? { kind: 'doing', step: { text: '找泰坦队长补领岳之圣石', where: at(5532, 31, 13, '泰坦队长') } };
      const tide = !c.end(56) ? follow('lb56', '涛之圣石') : !c.has('涛之圣石')
        ? campPass(c, '米兰达') ?? { kind: 'doing' as const, step: { text: '找米兰达队长补领涛之圣石', where: at(5537, 4, 5, '米兰达队长') } } : null;
      const wind = !c.end(57) ? follow('lb57', '岚之圣石') : !c.has('岚之圣石')
        ? campPass(c, '爱丽儿') ?? { kind: 'doing' as const, step: { text: '找爱丽儿队长补领岚之圣石', where: at(5535, 4, 7, '爱丽儿队长') } } : null;
      const fire = c.has('炎之圣石') ? null : follow('lb64b', '炎之圣石');
      // 优先继续已接的分支。缺少任务宠时，仍可先做其他分支。
      const steps = c.now(68) || c.end(68) || c.now(57) ? [wind, tide, fire] : [tide, wind, fire];
      return steps.find(s => s?.step?.where) ?? steps.find(s => s)!;
    }),
  },
  // 来源：sa50/dodo（帕加 708(130,137) 接，阿谷拔 60068(27,34) 交飞龙蛋，EndSetFlg 125；布洛多多可直接换库沙达号角）
  {
    id: 'ly125', title: '【伊甸】暴龙布洛多多（125 号）', level: 95,
    state: (c) => {
      if (c.end(125)) {
        if (c.has('库沙达号角')) return { kind: 'done', reward: '布洛多多已换为库沙达号角（魅+5）' };
        const p = c.pets.find((q) => q.petId ? q.petId === 1042 : q.name === '布洛多多');
        if (p) return shellNeed(c) || (c.floor===60077
          ? { kind: 'doing', step: { text: '可选：交出布洛多多换库沙达号角，宠物将被收走', where: at(60077, 40, 40, '库沙达'), tip: '带着不可思议的贝壳和布洛多多' } }
          : { kind: 'doing', step: { text: '可选：找布洛沙达进基地，交宠换库沙达号角', where: at(60072, 44, 48, '布洛沙达'), tip: '带着不可思议的贝壳和布洛多多。山顶可先回记录点，再去塔耳塔城区（71,51）进入库沙达洞窟。' } });
        return { kind: 'done', reward: '带阿谷拔给的布洛多多和贝壳，可找库沙达换号角。' };
      }
      if (!c.end(4) || !c.end(81)) return { kind: 'locked', step: { text: '90 级以上，完成成人仪式和伊甸寻根（81 号）' } };
      if (c.level < 90) return { kind: 'locked', step: { text: '90 级以上才能接' } };
      const shell = shellNeed(c); if (shell) return { ...shell, kind: c.now(125) ? 'doing' : 'todo' };
      if (!c.now(125)) return { kind: 'todo', step: { text: '找帕加', where: at(708, 130, 137, '帕加'), tip: '要带不可思议的贝壳' } };
      if (c.has('飞龙蛋')) return { kind: 'doing', step: eggStep(c) };
      if (c.has('库沙达的签名板')) return { kind: 'doing', step: { text: '回塔耳塔城区找帕加，用库沙达的签名板换巧克力', where: at(708, 130, 137, '帕加') } };
      if (c.has('暴龙秘密基地之钥')) {
        if (c.floor === 60075) return { kind: 'doing', step: { text: '带钥匙找库沙达进基地', where: at(60075, 40, 40, '库沙达'), tip: '硬仗：暴龙 GP 团每场 5 只 120 级怪。最后到四楼找库沙达拿飞龙蛋' } };
        if (c.floor === 60076) return { kind: 'doing', step: gpStep(c) };
        if (c.floor === 60077) return { kind: 'doing', step: { text: '找库沙达拿飞龙蛋', where: at(60077, 40, 40, '库沙达') } };
        const chocolate = itemNeed(c, '帕加的巧克力', at(708,130,137,'帕加'), '带基地钥匙找帕加补领巧克力；进门后保留，拿蛋时才交。'); if (chocolate) return chocolate;
        return { kind: 'doing', step: { text: '带巧克力找布洛沙达', where: at(60072, 44, 48, '布洛沙达'), tip: '库沙达洞窟入口 708(71,51)' } };
      }
      return { kind: 'doing', step: { text: '萨伊洛山洞四楼找阿谷拔', where: at(60066, 52, 49, '阿谷拔'), tip: '入口 705(96,11)，怪 90~95 级' } };
    },
  },
  // 来源：sa50/haidao（特雷金 7209(8,4) 接；骷髅龙/海贼王/幽灵使者三个勾玉；海贼王 60079(23,81) 交，EndSetFlg 126）
  {
    id: 'lh126', title: '【伊甸】海贼王的考验（126 号）', level: 120,
    state: (c) => {
      if (c.end(126)) return { kind: 'done', reward: '海贼王的左手（攻+41）、蓝宝石、20 万石币' };
      if (!c.end(4) || !c.end(81)) return { kind: 'locked', step: { text: '100 级以上，完成成人仪式和伊甸寻根（81 号）' } };
      if (c.level < 100) return { kind: 'locked', step: { text: '100 级以上才能接' } };
      if (!c.now(126)) return { kind: 'todo', step: { text: '找特雷金', where: at(7209, 8, 4, '特雷金') } };
      if (c.floor === 60079) return {kind:'doing',step:{text:'找海贼王领赏并交还三勾玉',where:at(60079,23,81,'海贼王')}};
      if (c.floor === 60035) return { kind: 'doing', step: { text: '打骷髅宝箱，再找海贼王', where: at(60035, 23, 81, '骷髅宝箱'), tip: '硬仗：海贼王 120 级、成长 6，带 4 只 100 级骷髅龙和幽灵' } };
      if (c.has('调和的勾玉') && c.has('力量的勾玉') && c.has('自然的勾玉')) return { kind: 'doing', step: { text: '出示三个勾玉给幽灵使者，战败可再进', where: at(60009, 28, 27, '幽灵使者'), tip: '送你去水龙洞窟之三' } };
      if (!c.has('力量的勾玉') && c.floor === 60078) return { kind: 'doing', step: { text: '再和海贼王对话，领取力量的勾玉', where: at(60078,34,32,'海贼王') } };
      if (!c.has('自然的勾玉') && !c.pets.some(p => p.petId ? p.petId === 785 : p.name === '砂鲨'))
        return { kind:'doing',step:{ text:'到蒙达山海底通道抓一只砂鲨',where:at(60301,51,21,'砂鲨出没处'),tip:'关闭不遇敌并留一个宠物位。稍后交给幽灵使者换自然的勾玉。' } };
      if (!c.has('调和的勾玉')) {
        const gear = ['合成服 8', '合成爪 8', '合成防具 8'];
        const worn = unequipForDelivery(c, gear);
        if (worn) return worn;
        const missing = gear.filter(n=>!c.has(n));
        const stored = missing.find(n=>c.compHas(n));
        if (stored) return itemNeed(c,stored)!;
        if (missing.length) return craftBaseGear(c,missing);
        return { kind: 'doing', step: { text: '合成服8、合成爪8、合成防具8 交骷髅龙', where: at(60009, 10, 104, '骷髅龙'), tip: '三件都带在自己身上；水龙洞窟入口 702(355,109)' } };
      }
      if (!c.has('力量的勾玉')) return { kind: 'doing', step: { text: '打赢海贼王，再和他对话拿力量的勾玉', where: at(60010, 34, 32, '海贼王'), tip: '水龙洞窟 (11,4) 进；海贼王 120 级' } };
      return { kind: 'doing', step: { text: '砂鲨交幽灵使者', where: at(60036, 26, 34, '幽灵使者'), tip: '水龙洞窟 (21,3) 进' } };
    },
  },
  // 来源：sa60/tear（夕姬 200(106,1011) 晚上接/交；817(189,513) 传送点；洛林、杰夫(140 级)、破帽子；EndSetFlg 136）
  // 雷尔（6 转）的前置
  {
    id: 'lh136', title: '【泪之海】夕姬与洛林（136 号）', level: 140,
    state: (c) => {
      if (c.end(136)) return { kind: 'done', reward: '泪之石 ×5（加基础属性）；雷尔 6 转的前置之一' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (c.level < 80) return { kind: 'locked', step: { text: '80 级以上才能接' } };
      const ji = at(200, 106, 1011, '夕姬');
      if (!c.now(136)) return { kind: 'todo', step: { text: '晚上找夕姬', where: ji, tip: '只有晚上才接' } };
      if (c.has('白星男戒') && c.has('洛林的信')) return { kind: 'doing', step: { text: '晚上把男戒和信交夕姬', where: ji } };
      if (c.has('洛林的信')) {
        if (c.floor === 8028) return { kind: 'doing', step: { text: '找洛林去见杰夫', where: at(8028, 10, 7, '洛林') } };
        if (c.floor === 8029) return { kind: 'doing', step: { text: '打赢杰夫', where: at(8029, 5, 11, '杰夫'), tip: '杰夫 140 级，要带不可思议的贝壳' } };
        if (c.floor === 8015) return { kind: 'doing', step: { text: '找破帽子拿白星男戒', where: at(8015, 10, 7, '破帽子') } };
        return { kind: 'doing', step: { text: '带信去泪之海海底传送点', where: at(817, 189, 513, '海底传送点'), tip: '泪之海往南有 130~200 级怪区' } };
      }
      if (c.has('克斯林首饰')) return { kind: 'doing', step: { text: '晚上找夕姬拿洛林的信', where: ji } };
      if (c.floor === 8027) return { kind: 'doing', step: { text: '白星女戒给洛林换首饰', where: at(8027, 10, 7, '洛林') } };
      return { kind: 'doing', step: { text: '带白星女戒去泪之海海底传送点', where: at(817, 189, 513, '海底传送点'), tip: '先找老渔民 200(100,1018) 拿鱼鳃草，吃下后可呼吸 1 小时，缺氧每分钟扣血；下海入口 200(100~104,1021)；往南有 130~200 级怪区' } };
    },
  },
  // 来源：heroic/（萨伊那斯 100(396,186) 进；heroic1 设 Now 151，库克 heroic20 End 151，福恩奇邑 heroic40 清 151 设 Now 152，斯洛伐特 heroic60 End 152）
  // 第61层开始由 activity-hero 接续指引。
  {
    id: 'ly151', title: '【英雄战场】前两段（151/152 号）', level: 120,
    state: (c) => {
      // 第60层胜利后先进入8205，再收到152的完成标记。两次更新都应显示第61层。
      if (c.floor === 8205 || c.end(152) || c.now(153) || c.end(153) || c.now(154) || c.end(154)) return { kind: 'done', reward: '接着看玩法手册「挑战路线」里的英雄战场，打完路普勒斯领流星手套' };
      return heroStep(c);
    },
  },

  // ==== 伊甸大陆：伊甸园、动物园、塔耳塔、尼克斯（npc/eden1、eden2） ====
  // 81 伊甸寻根：npc/eden1/init/eden81.create、eden81_1~9、event81_3f/6f/7f/8f.arg；领赏 eden1 训练所 7016 布鲁斯
  {
    id: 'ld81', title: '【伊甸】伊甸寻根（去伊甸）', level: 85,
    state: (c) => {
      if (c.end(81) && !c.has('飞龙研究报告')) return { kind: 'done' }
      if (c.end(81) && c.floor === 5579) return { kind: 'doing', step: {
        text: '在伊尼机场乘飞龙航空去伊甸园', where: at(5579, 14, 11, '飞龙航空'), tip: '准备 1 万石币，等飞龙停靠后上机。' } }
      if (c.end(81)) return { kind: 'doing', step: c.floor === 7000 || c.floor === 7016
        ? { text: '交飞龙研究报告给布鲁斯，领20万石币（伊甸园 112,62 进门）', where: at(7016, 14, 4, '飞龙总教练布鲁斯') }
        : { text: '训练师住所里的助手送你去伊尼机场，坐飞龙航空（1 万石币）去伊甸园', where: at(5578, 32, 18, '霍特雷敦助手'), tip: '要先有 1 万石币' },
        reward: '20 万石币' }
      if (!c.end(4)) return { kind: 'locked', step: { text: '81 级以上，完成成人仪式' } }
      if (c.level < 81) return { kind: 'locked', step: { text: '81 级以上才能接' } }
      if (c.now(81) && c.has('飞龙研究报告')) return { kind: 'doing', step: {
        text: '已拿到报告，再找霍特雷敦确认任务完成', where: at(c.floor === 5578 ? 5578 : 5577, 30, 24, '霍特雷敦'),
        tip: '保留飞龙研究报告。任务确认后去伊尼机场，抵达伊甸园交报告领奖。' } }
      if (c.now(81) && c.has('PC团老大悔过书')) return { kind: 'doing', step: { text: 'PC团老大悔过书交给霍特雷敦', where: at(5578, 30, 24, '霍特雷敦') } }
      if (c.now(81)) {
        if (c.floor === 5582) return { kind: 'doing', step: { text: '打 PC 团老大（100 级 + 9 个 70~75 级手下）', where: at(5582, 58, 19, 'PC团老大'), tip: '硬仗：10 只敌人，全队准备' } }
        if (c.floor === 5580) return { kind: 'doing', step: { text: '和 PC 团老大说话拿悔过书', where: at(5580, 58, 19, 'PC团老大') } }
        // event81_6f～8f：前两胜仍在 5576，依次送到 (28,88)、(32,88)。
        if (c.floor === 5576 && c.x > 25) {
          const last = c.x > 29
          return { kind: 'doing', step: { text: last ? '挑战第三排盗贼，前往 PC 团老大处' : '挑战第二排盗贼', where: at(5576, last ? 33 : 29, 88, 'PC团盗贼') } }
        }
        return { kind: 'doing', step: { text: '去波拉山谷，闯过三层盗贼金刚阵（每层 2 只 70~75 级）', where: at(5576, 25, 88, 'PC团盗贼（金刚阵）'), tip: '山谷从波拉岛 599,468 的水坝遗迹洞窟一路往北走' } }
      }
      if (c.has('捕捉飞龙证明书')) {
        const dragons = ['帖拉格恩', '洛卡伦恩', '加宝格恩', '朵拉比斯']
        if (c.pets.some(p => p.petId ? p.petId >= 271 && p.petId <= 274 : dragons.includes(p.name)))
          return { kind: 'doing', step: { text: '带飞龙和捕捉飞龙证明书回去找霍特雷敦', where: at(5577, 30, 24, '霍特雷敦'), tip: '交任务会收走一只飞龙，想留的先寄放' } }
        return { kind: 'doing', step: { text: '去吉鲁岛飞龙洞一层，抓一只帖拉格恩或加宝格恩', where: at(30701, 14, 12, '飞龙洞一层遇敌区'), tip: '吉鲁岛 122,170 进洞，开「原地遇敌」抓 80～81 级飞龙。已有洛卡伦恩或朵拉比斯也可交' } }
      }
      if (c.has('打工少年的推荐函') && c.floor === 5577) return { kind: 'doing', step: { text: '把推荐函交给霍特雷敦，领取捕捉飞龙证明书', where: at(5577, 30, 24, '霍特雷敦') } }
      if (c.has('打工少年的推荐函')) return { kind: 'doing', step: { text: '推荐函给波拉岛的霍特雷敦助手，进训练师住所找霍特雷敦', where: at(5540, 501, 647, '霍特雷敦助手') } }
      return { kind: 'todo', step: { text: '米兰达机场找打工名人克拉克拿推荐函', where: at(5543, 37, 31, '打工名人克拉克') } }
    },
  },
  {
    id: 'ld206', title: '【伊甸】战斗号角（焦热之地入口）', level: 140,
    state: (c) => {
      const giver = at(704, 124, 71, '史库森');
      if (c.end(206)) return { kind: 'done', reward: '伊甸园（21,63）进地下通道，踩（6,3），到魔界之门（60088，15,14）打赢后穿过三层洞窟到焦热之地。' };
      if (c.now(206)) {
        if (c.has('包裹')) return { kind: 'doing', step: { text: '把包裹交还史库森', where: giver } };
        if (c.palaceCount ? c.palaceCount(21101) : c.has('钥匙')) return { kind: 'doing', step: { text: '用海盗的钥匙开箱，留一个道具空位', where: at(7461, 12, 10, '海盗的藏宝箱') } };
        return { kind: 'doing', step: { text: '在海盗船上打海盗拿钥匙', where: at(7459, 8, 9, '海盗船'), tip: '从凯拉村海岸（7402，172,80）登船，船舱 7459～7463 都有海盗。' } };
      }
      if ((c.trans ?? 0) < 5 || c.level < 80 || !c.end(4) || !c.end(81))
        return { kind: 'locked', step: { text: '需要五转 80 级，完成成人仪式和伊甸寻根' } };
      return { kind: 'todo', step: { text: '向史库森接下夺回包裹的委托', where: giver, tip: '魔界之门为 300 级首领和 9 只 200 级守卫，建议组队。' } };
    },
  },

  // 82 动物园跑掉的动物：npc/eden1/zoo1/manager82_01（园长 7001(29,8)、布伊太郎 7001(19,46)、饲料筒 7001(43~44,7~9)）；拉斯基只能从 83 号拿
  {
    id: 'ld82', title: '【伊甸】动物园跑掉的动物', level: 90,
    state: (c) => {
      if (c.end(82)) return { kind: 'done', reward: '找动物园看守员（39,5）进入饲养丛林，不限时，转生后仍可进入' }
      if (!c.end(81)) return edenPrerequisite(c)
      if (!c.now(82)) return { kind: 'todo', step: { text: '找动物园的沙利斯园长', where: edenSpot(c, '沙利斯园长') } }
      const [lei, bo, laski] = zooPets(c)
      if (lei && bo && laski) {
        const readyArmor = lastRadish(c)
        return { kind: 'doing', step: readyArmor
          ? { text: '三只齐了，交给沙利斯园长（留一个宠物空位）', where: edenSpot(c, '沙利斯园长') }
          : { text: '三只齐了，交给园长。想拿里拉拉铠，交宠前先跟踪「里拉拉和拉拉」', tip: '带动物园养的拉斯基、贝壳和咬过的白萝卜找里拉拉说“啦啦”，换完最后的白萝卜再交宠；交宠时留一个宠物空位。', where: edenSpot(c, '沙利斯园长') }, reward: '宠物布依胖' }
      }
      if (!lei) return { kind: 'doing', step: c.has('雷尔胖专用饲料')
        ? { text: '带雷尔胖专用饲料去伊甸园砂地（83,177）抓雷尔胖', where: at(7000, 83, 177, '雷尔胖出没处') }
        : { text: '找布伊太郎拿雷尔胖专用饲料', where: edenSpot(c, '布伊太郎') } }
      if (!bo) return { kind: 'doing', step: c.has('肉食性饲料二号')
        ? { text: '带肉食性饲料二号去伊甸园水边（165,173）抓波波顿', where: at(7000, 165, 173, '波波顿出没处'), tip: '水边只用肉食性饲料二号才能遇到可捕捉的波波顿，别带错其他饲料。' }
        : { text: '在动物园库房点（44,8）的饲料筒，拿肉食性饲料二号', where: at(7001, 44, 8, '饲料筒') } }
      if (c.end(83)) return { kind: 'doing', step: { text: '找回席格给的「动物园养的拉斯基」，野生拉斯基不能交' } }
      const { step } = laskiStep(c)
      return { kind: 'doing', step: step && { ...step, subquest: 'ld83', text: '拉斯基·里拉拉和拉拉：' + step.text } }
    },
  },
  // 83 里拉拉和拉拉：npc/eden1/zoo2/event83_1a（里拉拉）、event83_2a（伯特）、event83_17/18/19（地下通道少年、席格）
  {
    id: 'ld83', title: '【伊甸】里拉拉和拉拉', level: 90,
    state: (c) => {
      if (c.end(83) && c.end(82)) {
        if (!lastRadish(c)) {
          const own = c.ownItems ?? c;
          if (c.palaceCount?.(19719) || own.has('里拉拉赠送的铠') || own.has('里拉拉铠'))
            return { kind: 'done', reward: '里拉拉赠送的铠' }
          const holder = c.compHas('白萝卜');
          if (holder) return { kind: 'doing', step: { text: `先从伙伴${holder}身上取回白萝卜，确认说明是“咬过的白萝卜”` } };
          if (c.pure80) return { kind: 'done', reward: '已交宠。兑换里拉拉铠须先换到第 11 段白萝卜，交宠后不能再换萝卜。' }
          return { kind: 'doing', step: { text: '带不可思议的贝壳找里拉拉补领咬过的白萝卜', where: edenSpot(c, '里拉拉'), tip: '普通萝卜不能代替，任务中可补一次。' } };
        }
        const conflict = zooRadishConflict(c); if (conflict) return conflict
        const shell = shellNeed(c); if (shell) return shell;
        return { kind: 'doing', step: { text: '带最后那根白萝卜找里拉拉说“啦啦”', where: edenSpot(c, '里拉拉'), tip: '带着不可思议的贝壳和说明为“咬过的白萝卜”的白萝卜' }, reward: '里拉拉铠' }
      }
      if (c.end(83) && lastRadish(c))
        return { kind: 'doing', step: { text: '保留最后一根咬过的白萝卜，先完成动物园交宠', requires: 'ld82' } }
      if (c.end(83)) {
        const holder = !(c.ownItems ?? c).has('白萝卜') && c.compHas('白萝卜');
        if (holder) return { kind: 'doing', step: { text: `从伙伴${holder}身上取回白萝卜，再确认兑换进度` } };
        const conflict = zooRadishConflict(c); if (conflict) return conflict
        const shell = shellNeed(c); if (shell) return shell;
        return { kind: 'doing', step: { text: '带拉斯基和贝壳找里拉拉说“啦啦”，换完最后的白萝卜后跟踪「动物园跑掉的动物」', where: edenSpot(c, '里拉拉') } }
      }
      return laskiStep(c)
    },
  },
  // 84/85 幻影之界：npc/eden1/saveking/saveking~saveking7、eden1/saveking2pk.arg（要精灵王线 71、72 做完）
  {
    id: 'ld84', title: '【伊甸】幻影之界的黑暗精灵王', level: 100,
    state: (c) => {
      if (c.end(84) && c.end(85)) return { kind: 'done' }
      if (c.pure80 && c.end(84) && !c.has('奇特的石头') && (c.floor < 60011 || c.floor > 60031))
        return { kind: 'doing', step: { text: '再找守门人进幻影之界，捡第二颗石头', where: at(7000, 181, 52, '守门人（幻影界）') } }
      if (c.end(84)) return { kind: 'doing', step: c.has('奇特的石头')
        ? { text: '奇特的石头交给流浪铸造师', where: at(7000, 147, 153, '流浪铸造师') }
        : { text: '再进幻影之界捡一颗奇特的石头', where: edenSpot(c, '奇特的石头') }, reward: '加工投掷石' }
      if (!c.end(82) || !c.end(83) || !c.end(71) || !c.end(72)) return { kind: 'locked', step: { text: '完成动物园和里拉拉（82、83 号），以及天空之岛（71、72 号）' } }
      if (!c.now(84)) return { kind: 'todo', step: { text: '找伊甸园的神秘老人', where: at(7000, 105, 96, '神秘老人') } }
      if (c.pure80 && c.floor === 60034) return { kind: 'doing', step: { text: '和黑暗精灵王对话领奖', where: at(60034, 17, 12, '黑暗精灵王') } }
      if (c.floor >= 60011 && c.floor <= 60034) return { kind: 'doing', step: c.floor >= 60032
        ? { text: '打黑暗精灵王的守卫（佩露夏 100 级领头），再和黑暗精灵王说话', where: at(c.pure80 ? 60033 : 60034, 17, 12, '黑暗精灵王'), tip: '硬仗：阵容还含 120 级黑暗精灵王，成长最高 9、共 10 只' }
        : c.has('奇特的石头')
          ? { text: '石头放到入口的石柱上，传到深处', where: at(60011, 7, 4, '石柱') }
          : { text: '找到奇特的石头捡起来', where: edenSpot(c, '奇特的石头') } }
      if (c.has('园长通行证')) return { kind: 'doing', step: { text: '拿园长通行证找守门人进幻影之界', where: at(7000, 181, 52, '守门人（幻影界）') } }
      if (c.pure80 && !c.pets.some(p => p.petId ? p.petId === 810 : p.name === '塔斯夫'))
        return { kind: 'doing', step: { text: '在伊甸园抓一只塔斯夫', where: at(700, 130, 74, '塔斯夫出没处'), tip: '在伊甸园区野外（130,65～80）抓，任意等级都能交。' } }
      return { kind: 'doing', step: { text: c.pure80 ? '把塔斯夫交给找宠物的小孩换通行证' : '抓一只塔斯夫给找宠物的小孩换通行证', where: edenSpot(c, '找宠物的小孩'), tip: '伊甸园区野外 130,65~80 有 1 级塔斯夫' } }
    },
  },
  // 86/87 塔耳塔盐矿：npc/eden2/salt/salt86_01~04；香草 2401 来自 jaruga/event/event01_2（20105 咍罗山的医生）
  {
    id: 'ld87', title: '【伊甸】塔耳塔盐矿', level: 95,
    state: (c) => {
      if (c.end(86) && c.end(87)) return { kind: 'done' }
      if (!c.end(81)) return { kind: 'locked', step: { text: '91 级以上，完成伊甸寻根' } }
      if (c.level < 91) return { kind: 'locked', step: { text: '91 级以上才能接' } }
      if (!c.end(86)) return { kind: 'todo', step: { text: '找伊甸园民房里的盐商比兹', where: at(7019, 9, 8, '盐商比兹'), tip: '伊甸园 61,60 进门' } }
      if (c.has('哈罗的香草')) return { kind: 'doing', step: { text: '哈罗的香草交给沙尔特', where: at(7109, 14, 12, '沙尔特'), tip: '从咍罗山回程，坐加美航空经奇努伊村转米兰达机场，找霍特雷敦助手回伊尼机场，再搭飞龙航空去伊甸园。单人机票合计 12000 石币。' }, reward: '采盐证（能进盐矿挖岩盐卖钱）' }
      if (c.now(87)) return { kind: 'doing', step: { text: '去咍罗山找医生拿哈罗的香草', where: at(20105, 16, 20, '咍罗山的医生'), tip: '从塔耳塔出发，经伊甸园飞伊尼机场，再从米兰达机场飞奇努伊村。按这条路线单人往返机票共 23000 石币。'  } }
      return { kind: 'todo', step: { text: '找塔耳塔的沙尔特', where: at(7109, 14, 12, '沙尔特') } }
    },
  },
  // 88/89 水怪克拉肯：npc/eden2/kraken/*（邬莉叶 7200(104,27)、卡麦叶 7200(97,26)、巴克 7001(41,4)、ev88_02/05/07.arg）
  {
    id: 'ld88', title: '【伊甸】尼克斯的水怪克拉肯', level: 100,
    state: (c) => {
      if (c.end(88) && c.end(89)) return { kind: 'done' }
      if (!c.end(81)) return { kind: 'locked', step: { text: '91 级以上，完成伊甸寻根' } }
      if (c.level < 91) return { kind: 'locked', step: { text: '91 级以上才能接' } }
      if (c.end(89)) return { kind: 'doing', step: { text: '回尼克斯找近卫长邬莉叶', where: at(7200, 104, 27, '近卫长邬莉叶') }, reward: '双头叉' }
      if (!c.now(88) && !c.end(88)) return { kind: 'todo', step: { text: '找尼克斯的近卫长邬莉叶', where: at(7200, 104, 27, '近卫长邬莉叶'), tip: '两条路线都能拿尤里蛙。先找巴克再见克拉肯，最后回报邬莉叶还可拿双头叉。' } }
      // 战后仓库与战斗房间同名。再与巴克对话才发 1802 并开启 89。
      if (!c.now(89) && (c.floor === 60212 || c.floor === 60210)) {
        return { kind: 'doing', step: { text: !(c.petSpace ?? c.pets.length < 5) ? '先留一个空宠位，再找巴克领小水怪' : '已打赢，再和仓库里的巴克对话领小水怪', where: at(c.floor, 7, 11, '副园长巴克'), tip: '小水怪是莫拉司，领到后带去找克拉肯。' } }
      }
      if (c.now(214) && !c.now(89)) return { kind: 'doing', step: { text: '已打赢巴克，回动物园找他补领小水怪', where: at(7001, 41, 4, '副园长巴克'), tip: '留一个空宠位，无需再战。' } }
      const shell = shellNeed(c); if (shell) return shell;
      if (c.now(89)) {
        if (!c.pets.some(p => p.petId ? p.petId === 908 : p.name === '莫拉司' || p.name === '小水怪')) return { kind: 'doing', step: { text: '已领过小水怪，请把莫拉司带回身上', tip: '检查伙伴和宠物寄放处' } }
        if (c.floor === 60213) return { kind: 'doing', step: { text: '把小水怪交还给克拉肯', where: at(60213, 18, 11, '水怪克拉肯') }, reward: '宠物尤里蛙' }
        return { kind: 'doing', step: c.floor >= 60201 && c.floor <= 60207
          ? { text: '带小水怪走到地下水路 7 层的跳点', where: at(60207, 55, 16, '跳点') }
          : { text: '带小水怪找近卫队员卡麦叶进地下水路', where: at(7200, 97, 26, '近卫队员卡麦叶') }, reward: '宠物尤里蛙' }
      }
      if (c.floor === 60211 || c.floor === 60209) return { kind: 'doing', step: { text: '打副园长巴克（100 级 + 4 个 75 级跟班）', where: at(c.floor, 7, 11, '副园长巴克'), tip: '硬仗：跟班成长 8，共 5 只' } }
      const buck = at(7001, 41, 4, '副园长巴克');
      if (c.end(88)) return { kind:'doing', step:{ text:'找动物园的副园长巴克，打赢拿小水怪', where:buck, tip:'已答应克拉肯找回孩子，送还小水怪可领尤里蛙。' } };
      // 战胜克拉肯后仍能折返。只有在 60213 接受委托才会提前结算 88，失去双头叉。
      const back = at(7001,41,4,'副园长巴克（保留双头叉）');
      const tip = '先找巴克再还小水怪，可领尤里蛙和双头叉。先接受克拉肯的委托只领尤里蛙。';
      if (c.floor>=60201 && c.floor<=60207) return { kind:'doing', step:{
        text:'选做：从地下水路七层的跳点去见克拉肯', where:at(60207,55,16,'跳点'), alternate:back, tip } };
      if (c.floor===60208) return { kind:'doing', step:{
        text:'选做：挑战克拉肯，战后仍可折返找巴克', where:at(60208,18,11,'水怪克拉肯'), alternate:back, tip } };
      if (c.floor===60213) return { kind:'doing', step:{
        text:'回动物园找巴克可保留双头叉。接受克拉肯的委托将放弃双头叉', where:buck,
        alternate:at(60213,18,11,'水怪克拉肯（放弃双头叉）'), tip } };
      return { kind:'doing', step:{ text:'找动物园的副园长巴克，打赢拿小水怪', where:buck,
        alternate:at(7200,97,26,'近卫队员卡麦叶（选做：先见克拉肯）'), tip } };
    },
  },
  // 90~97、107 尼克斯的恋爱：npc/eden2/love/*（喀尔斯 7200(55,51)、莉娜 7200(83,32)、麦特 7207(5,6)、卡蜜儿 7210(3,3)、信 7213(5,6)）
  {
    id: 'ld92', title: '【伊甸】尼克斯的恋爱', level: 100,
    state: (c) => {
      if ((c.end(107) && c.end(91)) || (c.end(97) && c.end(96))) return { kind: 'done', reward: '手环已领取。五转100级起可到探索奖励领取1级萨法莱欧。' }
      if (!c.end(81)) return { kind: 'locked', step: { text: '100 级以上，完成伊甸寻根' } }
      if (c.level < 100) return { kind: 'locked', step: { text: '100 级以上才能接' } }
      const kurs = at(7200, 55, 51, '喀尔斯'), lina = at(7200, 83, 32, '莉娜')
      const matt = at(7207, 5, 6, '麦特'), cam = at(7210, 3, 3, '卡蜜儿')
      if (!c.end(92)) {
        if (c.has('莉娜编的花圈')) return { kind: 'doing', step: { text: '花圈交给喀尔斯（说“莉娜”）', where: kurs } }
        if (c.now(92)) return { kind: 'doing', step: { text: '找莉娜说“喀尔斯”', where: lina } }
        return { kind: 'todo', step: { text: '找尼克斯的喀尔斯', where: kurs } }
      }
      const necklaceNeed = () => {
        const shop = at(1009, 25, 24, '萨姆吉尔便利商店素材屋柜台')
        const buy = '隔着柜台找 (27,24) 的素材屋（牙、皮），草的蔓和柔软的黏土各买 1 个'
        return itemNeed(c, '千年花', at(300, 151, 239, '吉鲁岛恩摩摩出没处'), '主角带元件表，打 82～84 级恩摩摩必掉，拿到一朵后停止')
          || itemNeed(c, '草的蔓', shop, buy)
          || itemNeed(c, '柔软的黏土', shop, buy)
          || itemNeed(c, '圣兽之鳞', at(31203, 40, 40, '没落的矿坑三楼奇拉顿出没处'), '主角带元件表，打 43～45 级奇拉顿必掉，拿到一片后停止')
      }
      const letter = (id:number, name:string) => c.palaceCount ? c.palaceCount(id)>0 : c.has(name);
      // 卡蜜儿线（力之手环）
      if (c.now(93) || c.end(93) || c.now(90) || c.end(90) || c.now(91) || c.end(91)) {
        if (c.end(91)) return { kind: 'doing', step: { text: '找卡蜜儿领谢礼', where: cam }, reward: '力之手环' }
        if (c.has('真心项链')) return { kind: 'doing', step: { text: '真心项链交给麦特', where: matt } }
        if(c.now(91)) return {kind:'doing',step:{text:'回卡蜜儿处补领真心项链',where:cam}};
        if (c.has('心之贝壳') || c.has('力之砂') || (c.end(90) && !letter(20138,'卡蜜儿写的信'))) {
          for (const name of ['心之贝壳', '力之砂']) { const need = itemNeed(c,name,kurs,'喀尔斯可补领缺少的一件'); if (need) return need; }
          return { kind: 'doing', step: { text: '心之贝壳和力之砂交给卡蜜儿', where: cam, tip: '两样都带在自己身上' } }
        }
        if (c.end(90) && letter(20138,'卡蜜儿写的信')) return { kind: 'doing', step: { text: '卡蜜儿的信交给喀尔斯', where: kurs } }
        if (c.now(90) && !c.has('花贝项链')) return { kind:'doing', step:{ text:c.end(93) ? '找喀尔斯补领花贝项链' : '找喀尔斯拿信，再向他补领花贝项链', where:kurs } }
        if (letter(20137,'喀尔斯写的信') && c.has('花贝项链')) return { kind: 'doing', step: { text: '项链和喀尔斯的信交给卡蜜儿', where: cam } }
        if (c.has('花贝项链')) return { kind: 'doing', step: c.now(90) ? { text:c.end(93) ? '找喀尔斯补领他写的信' : '找喀尔斯拿信', where:kurs } : { text: '拿着项链找麦特说“卡蜜儿”', where: matt } }
        if (c.has('花贝项链制作元件表')) {
          const need = necklaceNeed(); if (need) return need
          return { kind: 'doing', step: { text: `带元件表和四种材料找喀尔斯换花贝项链`, where: kurs, tip: '四种材料和元件表都带在自己身上' } }
        }
        return { kind: 'doing', step: { text: '找喀尔斯说“花贝项炼”拿元件表', where: kurs } }
      }
      // 莉娜线（心之手环）
      if (c.now(94) || c.end(94) || c.now(95) || c.end(95) || c.now(96) || c.end(96) || c.now(97)) {
        if (letter(20146,'莉娜写的信')) return { kind: 'doing', step: { text: '莉娜的信交给喀尔斯', where: kurs }, reward: '心之手环' }
        if (c.now(97)) return {kind:'doing',step:{text:'找莉娜补领她写的信',where:lina}}
        if (letter(20144,'喀尔斯写的信')) return { kind: 'doing', step: { text: '喀尔斯的信交给莉娜', where: lina } }
        if (c.end(94)) return {kind:'doing',step:{text:'找喀尔斯补领他写的信',where:kurs}}
        if (letter(20143,'卡蜜儿写的信')) return { kind: 'doing', step: { text: '卡蜜儿的信交给喀尔斯', where: kurs } }
        if (c.end(96)) return {kind:'doing',step:{text:'找卡蜜儿补领她写的信',where:cam}}
        if (c.has('花贝项链')) return { kind: 'doing', step: c.now(96)
          ? { text: '项链交给卡蜜儿', where: cam }
          : { text: '拿着项链去看民房桌上的信', where: at(7213, 5, 6, '信') } }
        if (c.end(95)) return {kind:'doing',step:{text:'找莉娜补领花贝项链',where:lina}}
        if (c.now(95) && !c.has('花贝项链制作元件表')) return {kind:'doing',step:{text:'找莉娜补领花贝项链制作元件表',where:lina}}
        if (c.has('花贝项链制作元件表')) {
          const need = necklaceNeed(); if (need) return need
          return { kind: 'doing', step: { text: `带元件表和四种材料找莉娜换花贝项链`, where: lina, tip: '四种材料和元件表都带在自己身上' } }
        }
        return { kind: 'doing', step: { text: '找莉娜说“卡蜜儿”领元件表、草的蔓和黏土', tip: '留 3 个空位。带表去打千年花和圣兽之鳞', where: lina } }
      }
      return { kind: 'doing', step: { text: '二选一：找莉娜说“卡蜜儿”（拿力之手环），或先找麦特说“卡蜜儿”（拿心之手环）', tip: '莉娜提供草的蔓和黏土，力之手环路线留 2 格，心之手环路线连表留 3 格。带表打千年花和圣兽之鳞。两条路线共用一次专属宠奖励', where: lina, alternate:matt } }
    },
  },
  // 98~105 塔耳塔战士团：npc/eden2/fight/*（古瓜 7130(14,6)、汉斯 7129(34,16)、卡尔夫 7129(35,21)、伊吉欧 7000(155,147)、
  // 欧司马 3008(24,13)、姆罗伊 810/830/850(23,14)、雅修 2009(18,45)、席巴恩 7134(33,5)、英嘉 7133(12,11)）、eden2/sin.arg
  {
    id: 'ld98', title: '【伊甸】塔耳塔战士团和古瓜', level: 105,
    state: (c) => {
      if (c.end(105)) {
        const held = c.ownItems ?? c;
        return { kind: 'done', reward: '战士铠或战士枪。可选：尼斯特产交给塔耳塔餐厅的古瓜换五样料理。',
          step: held.has('尼斯特产') ? { text: '把尼斯特产交给古瓜换五样料理', where: edenSpot(c, '古瓜'), tip: '下线会失去尼斯特产。先留五个道具空位，再和塔耳塔餐厅的古瓜对话。' } : undefined }
      }
      if (c.level < 101) return { kind: 'locked', step: { text: '101 级以上，完成伊甸寻根、精灵王线和幻影之界' } }
      if (!c.end(81) || !c.end(72) || !c.end(84)) return { kind: 'locked', step: { text: '要先做完伊甸寻根、精灵王线和幻影之界' } }
      const hans = at(7129, 34, 16, '汉斯'), eig = at(7000, 155, 147, '伊吉欧'), eng = at(7133, 12, 11, '英嘉')
      if (!c.end(98)) {
        if (c.now(98)) for (const name of ['香味浓厚的香草', '新米', '毛蟹', '深海鱼', '新鲜的贝']) {
          const shop = name === '香味浓厚的香草' ? at(7409, 20, 14, '料理商人') : name === '新米' ? at(7409, 23, 14, '料理商人') : at(7202, 11, 7, '尼克斯鱼店');
          const need = itemNeed(c, name, shop, '商店可重复购买；五样食材都带齐再交给古瓜'); if (need) return need;
        }
        return { kind: c.now(98) ? 'doing' : 'todo', step: { text: c.now(98) ? '五样食材交给餐厅的古瓜' : '找塔耳塔餐厅的古瓜接委托', where: edenSpot(c, '古瓜'), tip: '交付时五样食材都要带在自己身上' } }
      }
      if (c.end(102) && !c.end(104)) return { kind: 'doing', step: { text: '找英嘉领地魔法戒指3', where: eng } }
      if (c.end(102)) return { kind: 'doing', step: { text: '找汉斯领战士铠或卡尔夫领战士枪', where: hans, alternate: at(7129,35,21,'卡尔夫'), tip: '战士铠和战士枪只能选一样。卡尔夫在（35,21）。可选：带尼斯特产找塔耳塔餐厅的古瓜换五样料理。' }, reward: '战士铠或战士枪' }
      if (c.has('千年枪铠')) return { kind: 'doing', step: { text: '千年枪铠和姆罗伊给的古瓜交给汉斯', where: hans, tip: '千年枪铠下线消失。丢失后，回英嘉房间找她补领。' } }
      if (c.now(101) && c.floor === 7135) return { kind: 'doing', step: { text: '打败席思，进入英嘉房间', where: at(7135, 9, 7, '席思') } }
      if ((c.now(101) && c.floor === 7133) || c.end(101)) return { kind: 'doing', step: { text: '带古瓜找英嘉拿千年枪铠', where: eng } }
      if (c.end(100) && !c.now(101)) { const need = itemNeed(c, '尼斯特产', at(2009, 18, 45, '雅修'), '带着古瓜找雅修购买；100 号完成后丢了可再次购买'); if (need) return need; }
      if (c.end(100)) return { kind: 'doing', step: c.now(101)
        ? { text: '找贫民窟的席巴恩，打赢席思进英嘉房间', where: at(7134, 33, 5, '席巴恩'), tip: '席思 + 9 个不良少年，都是 70~80 级' }
        : { text: '带着尼斯特产和姆罗伊给的古瓜找伊吉欧', where: eig, tip: '尼斯特产下线消失。出便利店后可在玛丽娜丝渔村用已解锁的旅行点去伊甸园，跨区需 10 万石币。' } }
      if (c.end(99) && !c.pets.some(p=>p.petId ? p.petId===914 : p.name==='古瓜') && c.floor!==830) {
        const route=towerRoute(c);
        if(route) return {...route,kind:'doing'};
      }
      const coupon=(c.floor===810||c.floor===850)&&(c.ownItems??c).has('道具交换卷');
      if (c.end(99)) return { kind: 'doing', step: c.pets.some(p => p.petId ? p.petId === 914 : p.name === '古瓜')
        ? { text: coupon?'离塔前可找兹奇换随机奖品，再带古瓜找雅修':'带着姆罗伊给的古瓜找玛丽娜丝的雅修，付 10 万石币换尼斯特产',
            where: at(2009, 18, 45, '雅修'), alternate:coupon?at(c.floor,27,16,'兹奇'):undefined,
            tip:(coupon?'道具交换卷下线消失，点「兹奇」可先兑换。':'')+'尼斯特产下线消失，补买仍需 10 万石币。买好后直接去伊甸园找伊吉欧。' }
        : { text: '猜谜三兄弟的家 12 楼找姆罗伊领回古瓜', where: at([810,830,850].includes(c.floor)?c.floor:850, 23, 14, '姆罗伊') } }
      if (c.now(99) && c.floor!==3008 && c.pets.some(p => p.petId ? p.petId===913 : p.name==='古瓜')) {
        if (c.floor!==3021) return {kind:'doing',step:{text:'带古瓜到加加村道场柜台，付费进百人道场',where:at(3020,18,12,'道场的柜台'),tip:'单人入场，费用为等级 × 5 石币。战胜一百名弟子后才能进入欧司马的房间。'}};
        const column=Math.round((400-c.x)/44),row=Math.round((128-c.y)/12);
        const n=column*10+row+1;
        return {kind:'doing',step:{text:'挑战第 '+n+'/100 个弟子，带古瓜去见欧司马',where:at(3021,400-44*column,124-12*row,'第 '+n+' 个弟子'),tip:'每胜一场自动送到下一位。不要踩旁边的医务室出口。'}};
      }
      if (c.pets.some(p => p.petId ? p.petId === 913 : p.name === '古瓜')) return { kind: 'doing', step: c.now(99)
        ? { text: '把古瓜带去加加村交给欧司马', where: at(3008, 24, 13, '欧司马') }
        : { text: '带着古瓜找伊甸园的伊吉欧', where: eig } }
      return { kind: 'doing', step: { text: '找战士团的汉斯拿 1 级古瓜', where: hans } }
    },
  },

  // ==== 伊甸大陆：五城支线（npc/eden3） ====
  // 出处：npc/eden3/offer/druve、offer/larfart（拉法特给火把、收肉）；四种肉怪 group1.txt 995~998 只在带着圣火火把 20173 时出（encount 842~845 → 60338~60341）
  {
    id: 'lf110', title: '【伊甸·弗烈顿】火灵祭的祭品（110 号）', level: 100,
    state: (c) => {
      if (c.end(110)) return { kind: 'done', reward: '熔岩斧（攻 +81，火属性）' };
      if (!c.end(4) || !c.end(81)) return { kind: 'locked', step: { text: '先做完成人仪式（4 号）和伊甸主线（81 号）' } };
      const dove = at(7303, 13, 10, '德夫'), larf = at(7302, 22, 21, '拉法特');
      if (!c.now(110)) return { kind: 'todo', step: { text: '找德夫，答应替他送祭品', where: dove, tip: '91 级以上才接' } };
      const meats: [string, Where][] = [
        ['火山拉斯基的肉', at(60338, 7, 29, '火山洞窟 1 楼遇敌区')],
        ['火山瑞德宝的肉', at(60339, 27, 15, '火山洞窟 2 楼遇敌区')],
        ['火山耶普鲁的肉', at(60340, 38, 31, '火山洞窟 3 楼遇敌区')],
        ['火山贝洛波波的肉', at(60341, 24, 5, '火山洞窟 4 楼遇敌区')],
      ];
      const miss = meats.filter(([m]) => !c.has(m));
      if (!miss.length) return { kind: 'doing', step: !c.pure80 && c.has('圣火火把')
        ? { text: '四种肉给拉法特看一眼（收走火把）', where: larf }
        : { text: '四种肉交给德夫', where: dove } };
      const torch = c.memo('圣火火把');
      if (!torch.length) return { kind: 'doing', step: { text: '找祭司拉法特拿圣火火把', where: larf } };
      if (torch.every((m) => m.includes('熄灭'))) return { kind: 'doing', step: { text: '火把灭了，回拉法特换一个', where: larf, tip: '换火把保留已打的肉' } };
      const [m, w] = miss[0];
      const monster = m.replace('的肉', '');
      const text = c.floor === w.floor ? `原地遇敌（Shift+F）打120级${monster}` : `带火把去${w.floor - 60337}楼打${monster}（缺${miss.length}种）`;
      return { kind: 'doing', step: { text, where: w, tip: '队长带点燃的圣火火把，在本层反复遇敌。打赢对应120级火山怪必得该层祭品肉，拿到即停。' } };
    },
  },
  // 出处：npc/eden3/warrior/zingclear（接）、warppoint.arg（60337(11,8) → 60336）、warrior20.arg（第二十队勇士 enemy 1858~1863，100 级）、hokenhow（授予火灵勇士资格）、guard（柯亚传火精灵）、saramanda（火魔法戒指3）
  {
    id: 'lf111', title: '【伊甸·弗烈顿】成为火灵勇士（111 号）', level: 105,
    state: (c) => {
      if (c.end(111)) return ringReward(c, true);
      if (!c.end(110)) return { kind: 'locked', step: { text: '先做完火灵祭的祭品（110 号）' } };
      if (c.now(111)) {
        if (c.floor === 60342) return { kind: 'doing', step: { text: '找国王赫肯豪取得火灵勇士资格', where: at(60342, 11, 11, '赫肯豪') } };
        if (c.pure80) {
          const room = c.floor >= 60317 && c.floor <= 60336;
          const n = room ? c.floor-60316 : 1;
          const number = '一 二 三 四 五 六 七 八 九 十 十一 十二 十三 十四 十五 十六 十七 十八 十九 二十'.split(' ')[n-1];
          return { kind:'doing', step:{
            text:room ? `挑战道场第 ${n}/20 队勇士` : '进道场，依次挑战二十队勇士',
            where:at(60316+n,10,11,`第${number}队勇士`),
            tip:'从柜台旁（11,8）进入。每次打赢进入下一层，战胜第二十队后找国王。' } };
        }
        return { kind: 'doing', step: { text: '进道场第 20 层，打赢第二十队勇士', where: c.floor === 60336 ? at(60336, 10, 11, '第二十队勇士') : at(60337, 11, 8, '道场入口（柜台旁）'), tip: '硬仗：5 个 100 级火灵勇士团员、成长 6。打赢送到国王那层' } };
      }
      return { kind: 'todo', step: { text: '找团长辛克莱尔报名火灵勇士比赛', where: at(60337, 16, 8, '辛克莱尔'), tip: '101 级以上才接' } };
    },
  },
  // 出处：npc/eden3/karo/（weinan 给缎带、chara 黑豹放行、weina 接 112、sardon.arg/sardonf.arg 萨登两战、karo2 精神结晶、warppoint.arg、weina12、weinah 合成咒语、karo3 交）；咒语片段 group1.txt 1011~1014（拿着上一段才出下一段的怪）
  {
    id: 'lf112', title: '【伊甸·蒙达村】卡罗的回忆（112 号）', level: 95,
    state: (c) => {
      if (c.end(112)) return { kind: 'done', reward: '宠物萨格鲁' };
      if (!c.end(4) || !c.end(81)) return { kind: 'locked', step: { text: '先做完成人仪式（4 号）和伊甸主线（81 号）' } };
      if (c.level < 90) return { kind: 'locked', step: { text: '达到 90 级才能找葳娜拿缎带' } };
      // 同一扇门按咒语分流，目标要放在门内，否则站到传送格旁就会停。
      const shop = at(c.has('神圣驱魔咒语') ? 60312 : 60306, 22, 21, '萨登');
      if (!c.now(112) && c.floor === 60305 && c.has('葳娜的缎带'))
        return { kind:'todo', step:{ text:'找兽化的葳娜，答应帮她', where:at(60305,15,15,'葳娜') } };
      if (!c.now(112)) return c.has('葳娜的缎带')
        ? { kind: 'todo', step: { text: '晚上带着缎带找黑豹查拉，进洞找葳娜', where: at(60303, 6, 24, '黑豹查拉'), tip: '等到晚上或点日月钟切到夜晚，等查拉出现再点前往。进洞后答应兽化的葳娜就能接任务。' } }
        : { kind: 'todo', step: { text: '白天去蒙达山洞窟找葳娜拿缎带', where: at(60302, 15, 15, '葳娜') } };
      if (c.floor === 60343) return { kind: 'doing', step: { text: '找卡罗领谢礼', where: at(60343, 21, 22, '卡罗') } };
      if ((c.floor === 7351 || (c.floor >= 60308 && c.floor <= 60311)) && !c.has('精神结晶'))
        return { kind: 'doing', step: { text: '缺少精神结晶，无法直接返回蒙达山', tip: '先检查队伍背包。结晶丢失可回记录点，再进伊塔工作室打萨登，找卡罗补领。' } };
      if (c.has('神圣驱魔咒语') && (c.floor === 7351 || (c.floor >= 60307 && c.floor <= 60311))) {
        if (!c.has('精神结晶')) return { kind: 'doing', step: { text: '找回精神结晶，或回记录点再去蒙达山' } };
        return { kind: 'doing', step: { text: '点前往，用精神结晶回蒙达山', useCrystal: true,
          tip: '也可以由队长双击背包里的精神结晶，全队回到（85,36）。往（86,36）走一步进工作室。' } };
      }
      if (c.has('神圣驱魔咒语') && c.floor === 7352) return { kind: 'doing', step: { text: '踩（86,36）进伊塔工作室，战斗中对萨登用咒语', where: shop } };
      if (c.has('神圣驱魔咒语')) return { kind: 'doing', step: { text: '带着咒语再进工作室，打萨登（战斗中用咒语）', where: shop, tip: '硬仗：萨登 100 级、成长 7。打赢送到卡罗那里' } };
      if (c.has('精神结晶')) {
        const frag = ['咒语片段1', '咒语片段2', '咒语片段3', '咒语片段4'];
        const n = frag.findIndex((f) => !c.has(f));
        if (n < 0) return { kind: 'doing', step: { text: '四段咒语交给 12 年前的葳娜', where: at(60308, 40, 44, '葳娜（试炼洞窟 1 楼）') } };
        if (c.floor >= 60308 && c.floor <= 60311) {
          const [x,y] = [[25,21],[24,26],[25,25],[28,29]][n];
          return { kind: 'doing', step: { text: `去试炼洞窟 ${n + 1} 楼打怪拿${frag[n]}`, where: at(60308 + n, x, y, `试炼洞窟 ${n + 1} 楼`), tip: '拿着上一段，下一层才出掉下一段的怪' } };
        }
        if (c.floor === 7351 || c.floor === 60307) return { kind: 'doing', step: { text: '找 12 年前的葳娜，进试炼洞窟', where: at(7351, 39, 46, '葳娜'), tip:'踩卡罗身后的光（15,14）回 12 年前。' } };
        if (c.floor === 60306) return { kind: 'doing', step: { text: '再打一次萨登，回精神结界', where: at(60306, 22, 21, '萨登') } };
        return { kind: 'doing', step: { text: '凑齐四段咒语', tip: '人不在 12 年前：再打一次工作室的萨登进精神结界，从 (15,14) 回 12 年前', where: shop } };
      }
      if (c.floor === 60307) return { kind: 'doing', step: { text: '听卡罗讲故事，拿精神结晶', where: at(60307, 15, 16, '卡罗') } };
      return { kind: 'doing', step: { text: '进伊塔工作室打萨登', where: shop, tip: '硬仗：萨登 100 级、成长 7，打赢会被送进卡罗的精神结界' } };
    },
  },
  // 出处：npc/eden3/pig/（oody 接/交、bess 接 121、raido 给莱比、ken 小猪传送兵要变身 BBI 100821 + 贝壳 2414）、karo/etar（伊塔变小猪）
  {
    id: 'lf113', title: '【伊甸·亚伊欧】欧弟的小猪莱比（113、121 号）', level: 90,
    state: (c) => {
      if (c.end(113)) return { kind: 'done', reward: '宠物乌力莱德' };
      if (!c.end(112)) return { kind: 'locked', step: { text: '先做完卡罗的回忆（112 号）' } };
      const oody = at(7404, 18, 11, '欧弟');
      if (!c.now(113)) return { kind: 'todo', step: { text: '找欧弟，答应帮他找小猪', where: oody } };
      if (c.end(121) && c.pets.some(p => p.petId ? p.petId === 966 : p.name === '莱比'))
        return { kind: 'doing', step: { text: '莱比带回给欧弟', where: oody } };
      if (c.end(121) && ((c.sidequest ?? 0) & 1024)) return { kind: 'doing', step: { text:'莱比已补领过，请先从伙伴或寄存处取回' } };
      const shell = shellNeed(c); if (shell) return shell;
      if (c.floor === 7452 && c.end(121)) return { kind: 'doing', step: { text:'先取回莱比，已遗失可带贝壳找莱多补领一次',where:at(7452,30,46,'莱多') } };
      if (c.floor === 7452) return c.now(121)
        ? { kind: 'doing', step: { text: '找猪爸爸莱多领莱比', where: at(7452, 30, 46, '莱多'), tip: '带着不可思议的贝壳' } }
        : { kind: 'doing', step: { text: '先找猪妈妈比丝', where: at(7452, 29, 46, '比丝'), tip: '带着不可思议的贝壳' } };
      if (c.gfx !== 100821) return { kind: 'doing', step: { text: '去伊塔工作室，找伊塔变成小猪', where: at(60343, 22, 21, '伊塔'), tip: '从蒙达山（86,36）进入工作室，和伊塔对话变身' } };
      return { kind: 'doing', step: { text: '找小猪肯尔进入小猪森林', where: at(703, 73, 189, '小猪肯尔'), tip: '保持小猪造型，带着不可思议的贝壳' } };
    },
  },
  // 出处：npc/eden3/prince/（guardian 王宫守卫队长、buders 委托书、black/begis/jones 三封信、bekai 王子伪装的守卫、frecos.arg 王子战斗 enemy 1885 100 级、king 交）
  {
    id: 'lf114', title: '【伊甸·亚伊欧】寻找王子（114 号）', level: 95,
    state: (c) => {
      if (c.end(114)) return { kind: 'done', reward: '亚伊欧之铠（防 +54，加魔法抗性）' };
      if (!c.end(112) || !c.end(113)) return { kind: 'locked', step: { text: '完成卡罗的回忆（112 号）和欧弟的小猪莱比（113 号）' } };
      if (!c.now(114)) return { kind: 'todo', step: { text: '进王宫找老臣布得耳斯', where: at(7401, 27, 10, '布得耳斯'), tip: '王宫门口找守卫队长 (86,134) 说话才进得去' } };
      if (c.floor === 7020) return { kind: 'doing', step: { text: '打赢王子福列克斯', where: at(7020, 7, 2, '福列克斯'), tip: '100 级，打赢他就跟你回王宫' } };
      if (c.floor === 7411) return { kind: 'doing', step: { text: '找新国王福列克斯领谢礼', where: at(7411, 24, 8, '福列克斯') } };
      if (c.has('裘恩斯的信')) return { kind: 'doing', step: { text: '带裘恩斯的信找比凯进王子房间', where: at(7000, 122, 135, '守卫比凯'), tip: '离开房间后仍可带信找比凯再次进入，领奖时才收信。' } };
      if (c.has('比吉斯的信')) return { kind: 'doing', step: { text: '去弗烈顿武器店找裘恩斯', where: at(7304, 16, 14, '裘恩斯') } };
      if (c.has('布列克的信')) return { kind: 'doing', step: { text: '去塔耳塔旅馆找比吉斯', where: at(7119, 24, 14, '比吉斯') } };
      return { kind: 'doing', step: { text: '去尼克斯找王子的朋友布列克', where: at(7200, 76, 68, '布列克') } };
    },
  },
  // 出处：npc/eden3/lumberjack/（windy 风精灵接/交、warppoint3/bluestrong.arg 工头战斗、bluestrong 给命令书、warppoint1/2 + koberoll.arg 局长战斗、kobe 给悔过书）；工人、工头、局长 enemy 1887~1889 都 100 级
  {
    id: 'lf115', title: '【伊甸·亚伊欧】风森林的砍伐（115 号）', level: 100,
    state: (c) => {
      if (c.end(115)) return { kind: 'done', reward: '风魔法戒指3' };
      if (!c.end(114)) return { kind: 'locked', step: { text: '先做完寻找王子（114 号）' } };
      const windy = at(c.pure80 ? 7450 : 7449, 62, 27, '风精灵弗斯温蒂');
      if (!c.now(115)) return { kind: 'todo', step: { text: '去迷雾森林见风精灵', where: windy } };
      if (c.has('林务局长悔过书')) return { kind: 'doing', step: { text: '悔过书交给风精灵', where: windy } };
      if (c.has('伐木命令书')) {
        if (c.floor === 7015) return { kind: 'doing', step: { text: '找局长柯比罗尔拿悔过书', where: at(7015, 16, 3, '柯比罗尔') } };
        return { kind: 'doing', step: { text: '带着命令书进林务局，打赢局长', where: at(7024, 16, 3, '柯比罗尔'), tip: '局长带 9 个工人，都 100 级' } };
      }
      if (c.floor === 7453) return { kind: 'doing', step: { text: '找工头布鲁斯壮拿伐木命令书', where: at(7453, 10, 8, '布鲁斯壮') } };
      return { kind: 'doing', step: { text: '进伐木工头的小屋，打赢工头', where: at(7454, 10, 8, '布鲁斯壮'), tip: '工头带 4 个工人，都 100 级' } };
    },
  },
  // 出处：npc/eden3/princess/（naris 接 124、tori 接 116 + 给公主伊蕾丝、aqua 水魔法戒指3）、karo/kidd（吉德收伊蕾丝，EndSetFlg 116）
  {
    id: 'lf116', title: '【伊甸·尼克斯】公主的婚事（124、116 号）', level: 90,
    state: (c) => {
      if (c.end(116)) return ringReward(c, false);
      if (!c.end(112)) return { kind: 'locked', step: { text: '先做完卡罗的回忆（112 号）' } };
      const tori = at(7215, 24, 5, '奶妈多莉');
      if (!c.now(124) && !c.end(124)) return { kind: 'todo', step: { text: '进尼克斯王宫找女王娜丽斯', where: at(7215, 45, 18, '娜丽斯') } };
      if (!c.now(116)) return { kind: 'doing', step: { text: '找奶妈多莉', where: tori } };
      if (c.now(124)) return { kind: 'doing', step: { text: '再找多莉，领 50 级公主伊蕾丝', where: tori } };
      const p = c.pets.find((q) => q.petId ? q.petId === 946 : q.name === '伊蕾丝');
      if (!p && ((c.sidequest ?? 0) & 2048)) return { kind: 'doing', step: { text:'伊蕾丝已补领过，请先从伙伴或寄存处取回' } };
      if (!p) return { kind: 'doing', step: { text:'先取回伊蕾丝，已遗失可找多莉补领一次',where:tori } };
      return { kind: 'doing', step: { text: '公主带去伊塔工作室给吉德', where: at(60343, 23, 23, '吉德'), tip: '蒙达山 (86,36) 进工作室' } };
    },
  },
  // 出处：npc/eden3/earth/earth7107_12_13（171）、eden2/fight/fight-hans（172 启动石）、seimu/event/event01_2（173 梦见的仙人）、earth/earth708_229_253 + earth60101_10_25~41（巨石像机关）+ earth60101_22_5（传送机关）、
  //       earth60101_47_32（大地精灵 174、收威灵石）、eden2/fight/fight-engua + eden1/zoo2/event83_19（战士团卷轴）、earth700_103_127（汉斯进监牢）、earth60082/60083_13_10（团长亚克 / 英嘉）
  {
    id: 'lf171', title: '【伊甸·塔耳塔】团长和地精灵的威灵石（171~174 号）', level: 100,
    state: (c) => {
      const spirit = at(60101, 47, 32, '大地精灵'), hans = at(7129, 34, 16, '汉斯（塔耳塔战士团）');
      if (c.end(171) && c.end(172) && c.end(173) && c.end(174)) {
        if (c.has('威灵石') && c.floor !== 60101) { const need = itemNeed(c, '启动石', hans, '汉斯可补发启动石；带着启动石进巨石像，威灵石带去归还'); if (need) return need; }
        if (c.has('威灵石')) return { kind: 'doing', step: earthCaveStep(c) ?? { text: '威灵石还给大地精灵', where: spirit } };
        if (c.floor === 60082 || c.floor === 60083) return { kind: 'doing', step: { text: '离开前再对话一次领取威灵石', where: at(c.floor, 13, 10, c.floor === 60082 ? '团长亚克' : '英嘉') } };
        return { kind: 'done', reward: '战士装备或光/镜/石随机一件；威灵石换光、镜或石（以后带珍珠能换硬壳之石）' };
      }
      if (!c.end(171)) {
        if (!c.end(81) || !c.end(86) || !c.end(87) || !c.end(105)) return { kind: 'locked', step: { text: '先做完塔耳塔盐矿和战士团（81、86、87、105 号）' } };
        const ele = c.pets.find((p) => p.petId ? p.petId === 264 : p.name === '玛恩摩洛斯');
        if (!c.now(171)) return { kind: 'todo', step: { text: '找沙尔特的助手', where: at(7107, 12, 13, '沙尔特的助手') } };
        return ele ? { kind: 'doing', step: { text: '玛恩摩洛斯交给沙尔特的助手', where: at(7107, 12, 13, '沙尔特的助手') } }
          : { kind: 'doing', step: { text: '去吉鲁岛西北捕捉玛恩摩洛斯（大象）', where: giiruNorthWest(c, '玛恩摩洛斯出没处'), tip: '等级不限，交出去会收走' } };
      }
      if (!c.now(172) && !c.end(172)) return { kind: 'doing', step: { text: '找战士团的汉斯拿启动石', where: hans } };
      if ((!c.now(173) && !c.end(173) || !c.now(174) && !c.end(174) && c.floor !== 60101) && !c.has('启动石')) return itemNeed(c, '启动石', hans, '汉斯可补发启动石；进巨石像会收走，已进地精灵洞窟时不需要再拿')!;
      if (!c.now(173) && !c.end(173) && !c.end(34)) {
        const step=LATE_REGION_QUESTS.find(q=>q.id==='ls32')?.state(c).step;
        return {kind:'doing',step:{...step,subquest:'ls32',text:'先完成梦幻洞窟 · '+(step?.text??'先见之光')}};
      }
      if (!c.now(173) && !c.end(173)) return { kind: 'doing', step: dreamStep(c, '带启动石找梦见的仙人') };
      if (!c.now(174) && !c.end(174)) {
        return { kind: 'doing', step: earthCaveStep(c) ?? { text: '找大地精灵接任务', where: spirit } };
      }
      if (c.now(174)) {
        if (c.has('战士团卷轴')) return c.end(172)
          ? { kind: 'doing', step: { text: '卷轴送给席格', where: at(60045, 8, 7, '席格（伊甸地下通道 5 层）') } }
          : { kind: 'doing', step: { text: '卷轴送给英嘉', where: at(7133, 12, 11, '英嘉') } };
        return { kind: 'doing', step: { text: '找英嘉，帮战士团传话', where: at(7133, 12, 11, '英嘉') } };
      }
      if (c.floor === 60080 || c.floor === 60081) return { kind:'doing', step:{ text:'打败监牢警卫，进牢房救团长', where:at(c.floor,20,5,'监牢警卫') } };
      if (c.floor === 60082 || c.floor === 60083) return { kind: 'doing', step: { text: c.floor === 60082 ? '找团长亚克领奖，再对话领威灵石' : '找英嘉领威灵石', where: c.floor === 60082 ? at(60082, 13, 10, '团长亚克') : at(60083, 13, 10, '英嘉') } };
      return { kind: 'doing', step: { text: '找汉斯进监牢救团长', where: at(700, 103, 127, '汉斯（伊甸园区）'), tip: '硬仗：5 个 80~120 级警卫、成长 8。白天去；晚上来晚了，只拿得到威灵石' } };
    },
  },

];
