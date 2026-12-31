import regions from '../data/quest_regions.json' with { type: 'json' };
import icons from '../data/quest_icons.json' with { type: 'json' };
import { HD_QUERY } from '../sprites.ts';
import { meatPlan } from './five_meat.ts';
import { maleyProgress } from './maley.ts';
import { phoenixSpots } from '../world/phoenix.ts';
import { preparation, prepStarts } from './quest_prep.ts';
import { rebirthRoute, scoreEvents } from './rebirth_route.ts';
import { HANDBOOK, pureChapters } from './quest_handbook.ts';
import { ACTIVITY_QUESTS, orderAccess } from './quest_activities.ts';
import { PetOrders, freshOrderPet, nearbyStarterHunt, orderZones, starterHunts } from './pet_orders.ts';
import type { PokedexPet, PokedexZone } from './auto_catch.ts';
import { areaItems, teamInventory, observeItems, neededAt } from './quest_inventory.ts';
import { SideRewards, serviceNames } from './side_rewards.ts';
import { craftBook, weaponMaterials } from './craft_book.ts';
import { itemId, matchesQuestItem, QUEST_ITEM_IDS } from './quest_items_auto.ts';
import { onceOnly, QuestHistory } from './quest_history.ts';
import { itemNeed, shellMerchant, shellNeed, unequipForDelivery } from './quest_item_need.ts';
// 任务面板（按 Q）：已接的任务、现在这一步做什么、去哪里（地图名 + 坐标），点“带路”自动走过去。
// 进度从服务端的事件标记读（补丁 0019：说 "@quest" 服务端只回给自己 ENDEV/NOWEV 两组标记），
// 标记里看不出的细节（三兄弟打了几个）看身上的道具。
// 任务内容照 第一个岛事件攻略.md、第二个岛事件攻略.md（标题带【加鲁卡】）手工整理；地图名由素材服务给（world.floorName）。
import { claimSlot } from './skin.ts';
import { EQUIP_SLOTS, type StatusStore } from '../net/status.ts';
// 建议等级：tools/quest_levels.mjs 算路上遇敌区；固定战只在任务说明里展示。
import { explorationQuests, explorationState, milestones } from './quest_exploration.ts';
import { questReward } from './quest_rewards.ts';
import QUEST_LV from '../data/quest_levels.json' with { type: 'json' };
import { LATE_ISLAND_QUESTS } from './quest_late_island.ts';
import { zooPets, documentTarget, edenTarget, liveSpot, falseSummit, LATE_REGION_QUESTS } from './quest_late_region.ts';
import { LATE_TRANS6_QUESTS } from './quest_late_trans6.ts';
import { JOB_GUILDS, LATE_TRANS_QUESTS, darkGate, lateGuides } from './quest_late_trans.ts';
import { MISSING_QUESTS, ridingTrainer } from './quest_missing.ts';
import { PURE_EARLY_QUESTS } from './quest_pure_early.ts';
import { PURE_FESTIVAL_QUESTS } from './quest_pure_festivals.ts';
import { PURE_OLE_QUESTS } from './quest_pure_ole.ts';
import { PURE_SHRINE_QUESTS } from './quest_pure_shrine.ts';
import { PURE_REGION_QUESTS } from './quest_pure_region.ts';
import { PURE_EVOLUTION_QUESTS } from './quest_pure_evolution.ts';

export interface Where { floor: number; x: number; y: number; who: string }
export function restingQuestPets(s: StatusStore) {
  // 空格留给任务发宠时判断容量，忙碌的宠物仍然占格。
  return s.pets.filter((p, i) => !p || (i !== s.battlePet && i !== s.player.ridePetNo && !s.petState?.[i]));
}

type PetWithHolder = NonNullable<StatusStore['pets'][number]> & { holder?: string; orderOk?: boolean };
interface Step { weapons?: string[]; weaponCopies?: number; alternate?: Where; subquest?: string; text: string; useFeather?:boolean; useCrystal?: boolean; requires?: string; where?: Where; tip?: string; /** 练级点的短名（“先在村外练到 10 级”） */ place?: string }
type Kind = 'doing' | 'todo' | 'done' | 'locked';
export interface QState { kind: Kind; step?: Step; reward?: string }
export interface Ctx { bagFree?: number; tamLimit?: number; angelDone?: boolean; movingSpot?: (name: string) => Where; pure80?: boolean; gearLookup?: boolean; wreckDone?: boolean; woodGoal?: number; birdPaid?: boolean; scout?: boolean; waterFill?: number; sideSpots?: number[]; sidequest?: number; wreckBoxes?: number[]; meatPlan?: ReturnType<typeof meatPlan>; ocean?: number; palace?: number; palaceCount?: (id: number) => number; seaweed?: number; bess?: boolean; pirate?: number; village?: number; hunter?: number; moonDone?: boolean; banquet?: boolean; kitchen?: boolean; coral?: boolean; jade?: number; maley?: number[]; inParty?: boolean; partyLeader?: string; phoenixIndex?: number; bagItems?: ReturnType<typeof teamInventory>; ownItems?: ReturnType<typeof teamInventory>; angel?: number[]; gear?: number; guildGear?: number; profLevel?: number; petSpace?: boolean; gfx?: number; dragonGuard?: number; documentSpot?: Where; habitats?: number; equipped: (name: string) => boolean; end: (n: number) => boolean; now: (n: number) => boolean; has: (name: string) => boolean; count: (name: string) => number; carriedPets?: Ctx['pets']; ownPets?: Ctx['pets']; pets: { holder?: string; orderOk?: boolean; petId?: number; name: string; shown: string; level: number; trans?: number }[]; memo: (name: string) => string[]; level: number; floor: number; x: number; y: number; hp: number; maxHp: number; learnride: number; gold: number; name: string; companion: { name: string; joined: boolean; floor: number; x: number; y: number } | null; seen: (who: string) => boolean; /** 哪个伙伴身上有这件道具（名字），都没有给 '' */ compHas: (name: string) => string; /** 人物转数 0~6 */ trans?: number; /** 职业 1 白狼勇士 2 暗灵法师 3 追猎者，0 没就职 */ prof?: number }
export interface QuestDef { id: string; title: string; level: number; state: (c: Ctx) => QState }

const woodPay = [0,400,1600,2400,3200,4000,4800,5600,6400,7200,8000,10000,12000,16000,20000];
const woodReward = (n: number) => woodPay[n] + ' 石币' + (n === 14 ? '＋杉的手环' : '');

// 旧版八卦对话会清掉 18 号。凭本人保留的书或证和造斧记录补登记，不能重复领奖。
function woodRegistration(c: Ctx): QState | undefined {
  if (!c.pure80 || c.end(18)) return;
  const own = c.ownItems ?? c;
  if (!c.end(19)) {
    if (!c.now(18) && !c.now(19) && own.has('巴尔的推荐书')) return { kind:'locked', step:{
      text:'先把旧推荐书交给伙伴保管，再找巴尔重新接造斧委托',
      tip:'没有哈恩的造斧记录，不能补登记。寄放店不收这封信。转交后仍要接单、装水、造斧并交给巴尔，才能继续打工。' } };
    return;
  }
  const proof = ['巴尔的推荐书','采伐许可证'].find(n => own.has(n));
  if (proof) return { kind:'doing', step:{ text:'带' + proof + '找巴尔补登记', where:at(3300,60,75,'樵夫巴尔'),
    tip:'造斧已完成，不用重做。补登记保留原凭证，不会重发推荐书或断斧。' } };
}

// 未收录地图按地图号区分，不能把所有未知地点当成同一地区。


/** 出生村 0~3（萨姆吉尔、玛丽娜丝、加加、卡鲁它那），建角色时记在本机（session.ts createChar）；不知道给 -1 */
function homeOf(c: Ctx): number {
  // event02 的 SP 是已记录村庄位图。旧服缺字段时沿用本地记录，多位时优先保留仍有效的出生村。
  const mask = (c.village ?? 0) & 15;
  try {
    const v = localStorage.getItem(`sa.hometown.${c.name}`);
    if (v != null && (!mask || (mask & (1 << +v)))) return +v;
  } catch { /* 无痕模式也能从服务端确定可接方向 */ }
  return [0, 3, 1, 2].find(i => mask & (1 << i)) ?? -1;
}
const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });
export function repeatDestination(id:string) {
  if (id==='ldance') return at(1000,63,43,'莉儿');
  if (id==='lbeers') return at(1000,117,101,'阿喇吉');
  if (id==='lholy') return at(20105,25,20,'光之圣石');
  if (id==='lcollect') return at(2000,67,93,'史比');
}

// 里奥捉迷藏：里奥按固定顺序换地方（位置记在 NPC 身上，服务端重启会从头来）
// 里奥躲的地方：服务端 sainasu/event/rion 的 NpcWarp 表，按顺序轮（npc_exchangeman.c NPC_EventWarpNpc：每被找到一次挪到下一个，
// 15 个转一圈）。一开始在 100(167,398)，第 1 次被找到后去第 1 个，所以“已找到 n 次”时他在第 n 个。
// 服务端重启会让他回到 167,398、从头轮（12-11 老板：第二次找到了地方没人——原来少了 5 个位置、序号还错了一位）
// 12-15 又没人：那晚服务端重启了好几次，里奥回了原位。现在服务端数据（tools/server_build/fix_data_text.py fix_rion）
// 让他每次被找到只去固定的第 n 个地方，重启后也一样；只有“刚重启还没被找过”时他在原位——
// 走到第 n 个地方附近看不到他，就改指原位（rionGone 记下是第几次时没找到，找到次数变了就作废）。
let rionGone = -1;
// 12-17 老板：做完 2 次还一直挂着。原版领奖不记完成（sainasu/event/rion 的 EventNo:-1，娃娃交掉、里奥回原位，能无限重复），
// 追踪这边看不到娃娃就当没开始。改成：看到过娃娃到 2/10 以后娃娃没了，记一笔“领过奖”
const rionKey = (c: Ctx) => `sa.rion.${c.name}`;
function rionGet(c: Ctx): string | null { try { return localStorage.getItem(rionKey(c)); } catch { return null; } }
function rionSet(c: Ctx, v: string) { try { localStorage.setItem(rionKey(c), v); } catch { /* 无痕窗口 */ } }
// 12-15 老板：只是找人，改成找到 3 次就领奖（fix_data_text.py fix_rion 把领奖那段改成交 2/10 的娃娃）
const RION: Where[] = [
  at(100, 215, 91, '里奥'), at(100, 581, 332, '里奥'), at(1000, 126, 63, '里奥'), at(100, 454, 120, '里奥'), at(100, 656, 628, '里奥'),
  at(100, 661, 627, '里奥'), at(100, 536, 117, '里奥'), at(100, 117, 639, '里奥'), at(100, 562, 357, '里奥'), at(1200, 35, 61, '里奥'),
  at(100, 349, 343, '里奥'), at(100, 154, 383, '里奥'), at(100, 416, 474, '里奥'), at(100, 651, 686, '里奥'), at(100, 167, 398, '里奥'),
];

export const QUESTS: QuestDef[] = [
  {
    id: 'e2', title: '送花送贝壳（2 号）', level: 1,
    // 萨姆吉尔/卡鲁它那出生：日美子给花 → 交弥生换贝壳；玛丽娜丝/加加出生反过来：弥生给贝壳 → 交日美子换花（event02_1/02_2 的 SP 条件）
    state: (c) => {
      const home = homeOf(c), reverse = home === 1 || home === 2;
      if (c.end(2)) return { kind: 'done', reward: reverse ? '仙尼亚的花' : '不可思议的贝壳' };
      const yumi = at(1000, 57, 124, '日美子'), yayoi = at(2000, 55, 92, '弥生');
      if (c.now(2)) {
        if (c.has('不可思议的贝壳') && !c.has('仙尼亚的花')) return { kind: 'doing', step: { text: '把贝壳交给日美子', where: yumi, tip: '带着不可思议的贝壳；别再点弥生，会丢贝壳' } };
        if (c.has('仙尼亚的花')) return { kind: 'doing', step: { text: '把仙尼亚的花交给弥生', where: yayoi, tip: '带着仙尼亚的花；别再点日美子，会丢花' } };
        const mate = ['仙尼亚的花', '不可思议的贝壳'].find(n => c.compHas(n));
        if (mate) return itemNeed(c, mate)!;
        return itemNeed(c, reverse ? '不可思议的贝壳' : '仙尼亚的花', reverse ? yayoi : yumi,
          home < 0 ? '出生村记录未知：萨姆吉尔/卡鲁它那出生找日美子领花；玛丽娜丝/加加出生找弥生领贝壳' : '再次答应帮忙可重领；带在自己身上再去交付')!;
      }
      return reverse
        ? { kind: 'todo', step: { text: '找弥生，答应帮忙', where: yayoi, tip: '玛丽娜丝、加加出生的从弥生开始' } }
        : { kind: 'todo', step: { text: '找日美子，答应帮忙', where: yumi, tip: home < 0 ? '她只说天气就是出生村不对，改找玛丽娜丝的弥生' : undefined } };
    },
  },
  {
    id: 'e3', title: '亚姆亚姆的斧头（3、5 号）', level: 1,
    state: (c) => c.end(5) ? { kind: 'done', reward: '改良的亚姆亚姆的斧头（攻 +35，25 级才能装）' }
      : c.now(5) ? itemNeed(c, '马提的信', at(1300, 18, 42, '马提'), '遗失后先取消送信，再和马提说话领信。') || { kind: 'doing', step: { text: '把马提的信交给亚姆亚姆', where: at(1400, 69, 89, '亚姆亚姆'), tip: '带着马提的信' } }
        : c.end(3) ? { kind: 'doing', step: { text: '再和马提说话', where: at(1300, 18, 42, '马提') } }
          : c.now(3) ? unequipForDelivery(c, ['亚姆亚姆的斧头']) || itemNeed(c, '亚姆亚姆的斧头', at(1400, 69, 89, '亚姆亚姆'), '原斧遗失后，先取消委托，再找亚姆亚姆重领。改良斧不能交。') || { kind: 'doing', step: { text: '把斧头送给马提', where: at(1300, 18, 42, '马提'), tip: '把原斧放在背包里，改良斧不能交。往霍特尔的路上会遇到成群的特洛昆，先在医院备好耐久力回复药。' } }
            : { kind: 'todo', step: { text: '找亚姆亚姆', where: at(1400, 69, 89, '亚姆亚姆'), tip: c.level < 25 ? '过桥要打愿藏和呼拔吉。建议穿好兜和铠，带战宠，补满体力再出发。单人可先练到20级。' : undefined } },
  },
  {
    id: 'e15', title: '恐龙博士的鲁尼帖斯（15 号）', level: 10,
    state: (c) => c.end(15) ? { kind: 'done', reward: '随机获得一件小首饰、阿西美拉护身符1、小的石、芙雷雅Lv1服1或芙雷雅Lv1服3' }
      : c.now(15) && !c.pets.some(p => p.petId ? p.petId === 74 : p.name === '鲁尼帖斯')
        ? { kind: 'doing', step: { text: '捕捉鲁尼帖斯，设为休息', where: at(100, 526, 312, '鲁尼帖斯出没区'), tip: '过桥要打愿藏。野怪 11～14 级，备好防具和补血物品，削弱后再捕捉。已有鲁尼帖斯可直接设为休息。' } }
      : c.now(15) ? { kind: 'doing', step: { text: '交一只鲁尼帖斯（等级不限）', where: at(11006, 11, 11, '恐龙博士哈鲁'), tip: '只收休息中的宠物，保留骑宠和战宠。多只休息时按顺序收取。' } }
        : { kind: 'todo', step: { text: '找恐龙博士哈鲁', where: at(11006, 11, 11, '恐龙博士哈鲁') } },
  },
  {
    id: 'e13', title: '萨顿的传家宝（13 号，盗贼三兄弟）', level: 16,
    state: (c) => {
      if (c.end(13)) return { kind: 'done', reward: '萨顿家的秘药' };
      const advice = '三兄弟各带一只战宠。单人带宠可先在洞内练到 46 级左右，补满人和宠的体力再挑战。战败后足迹和已拿到的传家宝会保留。';
      if (!c.now(13)) return { kind: 'todo', step: { text: '找老人萨顿，答应帮忙', where: at(1112, 16, 15, '老人萨顿'), tip: advice } };
      const boss: [string, Step][] = [
        ['萨顿家的衣服', { text: '打赢怪力的小马', where: at(10701, 23, 51, '怪力的小马') }],
        ['萨顿家的斧头', { text: '打赢铁壁的小守', where: at(10703, 6, 63, '铁壁的小守'), tip: '战斗中叫「铁壁的小玛摩」。' }],
        ['萨顿家的头盔', { text: '打赢疾风的咪雅', where: at(10705, 44, 41, '疾风的咪雅'), tip: '战斗中叫「疾风的小秒」。' }],
      ];
      // 12-16 老板：打赢咪雅后指引不动——三个首领掉的传家宝（enemy.txt 513/514/515 必掉 2428~2430）会随机落到队伍里某个人身上，
      // 头盔掉给了伙伴。萨顿（sainasu/event/event13_1）只看老板自己身上有没有三件，所以落在伙伴身上的要先取回来
      for (const [item, step] of boss) {
        if (c.has(item)) continue;
        const who = c.compHas(item);
        if (who) return { kind: 'doing', step: { text: `从${who}身上取回${item}`, tip: `道具窗切到${who}，选中${item}点“取回道具”。萨顿只认你自己身上的` } };
        return itemNeed(c, '盗贼们的足迹', at(1112, 16, 15, '老人萨顿'), '带着足迹才能向三兄弟挑战。') || { kind: 'doing', step: { ...step, tip: (step.tip ?? '') + advice } };
      }
      // 盗贼的洞窟地下 5 楼没有回头路也不怕：(39,28) 和 (10,47) 两个传送点都直接送到洞外（genout/10701d.create line 18/19 → 100,153,361）
      return unequipForDelivery(c, boss.map(([name]) => name), '三件传家宝都要放在背包里。装备着去找萨顿会被问要不要取消任务。')
        || { kind: 'doing', step: { text: '传家宝交给萨顿', where: at(1112, 16, 15, '老人萨顿'), tip: c.floor === 10705 ? '地下 5 楼的 (39,28) 或 (10,47) 传送点直接出洞' : undefined } };
    },
  },
  {
    id: 'e16', title: '恐龙博士的贝鲁卡（16 号）', level: 16,
    state: (c) => c.end(16) ? { kind: 'done', reward: '宠物布克布克' }
      : !c.end(15) ? { kind: 'locked', step: { text: '先完成恐龙博士的鲁尼帖斯（15 号）' } }
        : c.companion && !c.companion.joined && !c.pets.some(p => p.petId ? p.petId === 191 : p.name === '贝鲁卡') ? { kind: 'doing', step: { text: `去萨姆吉尔村广场找${c.companion.name}`, where: at(c.companion.floor, c.companion.x, c.companion.y, c.companion.name), tip: '和他说话邀请入队，一起去抓贝鲁卡' } }
          : c.now(16) && !c.pets.some(p => p.petId ? p.petId === 191 : p.name === '贝鲁卡')
            ? { kind: 'doing', step: { text: '捕捉贝鲁卡，设为休息', where: at(200, 197, 831, '贝鲁卡出没区'), tip: '已有贝鲁卡可直接切换为休息，再交给博士。' } }
          : c.now(16) ? { kind: 'doing', step: { text: '交一只贝鲁卡（等级不限）', where: at(11006, 11, 11, '恐龙博士哈鲁'), tip: '只收休息中的宠物，保留骑宠和战宠。多只休息时按顺序收取。' } }
            : { kind: 'todo', step: { text: '再找博士接委托', where: at(11006, 11, 11, '恐龙博士哈鲁') } },
  },
  {
    id: 'e4', title: '成人仪式（4 号）', level: 30,
    state: (c) => c.end(4) ? { kind: 'done', reward: '仪之兜（防 +15，30 级装）' }
      : c.now(4) ? (c.count('仪的玉') >= 15
        ? { kind: 'doing', step: { text: `带 15 个仪的玉见审判（${c.count('仪的玉')}/15）`, where: at(10204, 14, 6, '仪式的审判'), tip: '15 个仪的玉都要带在自己身上，交给审判前别下线，下线会消失' } }
        : itemNeed(c, '仪的玉', at(10204, 188, 13, '仪式审判的差使'), c.pure80
          ? '找差使领齐仪玉，缺几个就空出几格背包。领齐直接交给审判，下线仪玉会消失。'
          : '空出 15 格背包。身上有剩余的仪玉时差使不会补发，少于 15 个可等下次上线清空后再领。领齐后请直接交付，不要下线。', 15)!)
        : c.floor === 10204 ? { kind: 'todo', step: { text: '找仪式的审判，接下成人考验', where: at(10204, 14, 6, '仪式的审判') } }
        : { kind: 'todo', step: { text: '找仪的值班者', where: at(10202, 31, 13, '仪的值班者') } },
  },
  {
    id: 'e9', title: '三村的守护石（9～12 号）', level: 30,
    state: (c) => {
      if (c.end(9)) return { kind: 'done', reward: '黄色大首饰、芙雷雅Lv1铠6、勾玉，魅力 +1' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (!c.now(9)) return { kind: 'todo', step: { text: '找柯尔克村的村姑', where: at(1200, 97, 75, '柯尔克村的村姑') } };
      if (c.end(10) && c.end(11) && c.end(12)) return { kind: 'doing', step: { text: '回去找村姑领谢礼', where: at(1200, 97, 75, '柯尔克村的村姑') } };
      if (!c.now(10) && !c.end(10)) return { kind: 'doing', step: { text: '找霍特尔村的村姑', where: at(1300, 65, 65, '霍特尔村的村姑') } };
      if (!c.now(11) && !c.end(11)) return { kind: 'doing', step: { text: '找卡坦的年轻人', where: at(1400, 71, 76, '卡坦的年轻人') } };
      const katan = c.has('卡坦的保护石'), hotel = c.has('霍特尔的保护石');
      if (!c.end(11) && katan && (c.end(10) || hotel)) return { kind: 'doing', step: { text: '卡坦保护石交出去', tip: '先交卡坦的，反了霍特尔不收', where: at(1400, 71, 76, '卡坦的年轻人') } };
      if (!c.end(10) && c.end(11) && hotel) return { kind: 'doing', step: { text: '霍特尔保护石交出去', where: at(1300, 65, 65, '霍特尔村的村姑') } };
      const missing = !c.end(11) && !katan ? '卡坦的保护石' : '霍特尔的保护石';
      if (!c.end(11) && !katan && c.compHas?.('卡坦的保护石')) return itemNeed(c, '卡坦的保护石')!;
      if (!c.end(10) && !hotel && c.compHas?.('霍特尔的保护石')) return itemNeed(c, '霍特尔的保护石')!;
      if (c.floor === 11107 && c.x >= 17 && c.x <= 29 && c.y >= 41) return { kind: 'doing', step: { text: '打赢守路的悟或唐，进内间找梦德', where: at(11107, 23, 41, '唐') } };
      return { kind: 'doing', step: { text: katan || hotel || c.end(10) || c.end(11) ? '找梦德族长补领' + missing : '去盗贼基地最底层找梦德族长取保护石', where: at(11107, 24, 6, '梦德族长'), tip: '入口在萨伊那斯（443,127），暗号“在卡坦有梦德”；硬仗：最底层悟、唐一场 4 只，最高 61 级' } };
    },
  },
  {
    id: 'rion', title: '里奥捉迷藏', level: 1,
    state: (c) => {
      // 里奥是全服共用的移动 NPC。另一位玩家也能让他换位置，娃娃只表示本人的次数。
      const [floor,x,y] = c.sideSpots?.slice(57,60) ?? [];
      const live = c.pure80 && floor > 0 && x >= 0 && y >= 0 ? at(floor,x,y,'里奥') : undefined;
      const memos = c.memo('里奥的愿藏娃娃');
      if (!memos.length) {
        const st = rionGet(c);
        if (st !== null && +st >= 2) rionSet(c, 'done');   // 上次看到 2/10 以上，现在娃娃没了：领过奖了
        if (rionGet(c) === 'done')
          return { kind: 'done', reward: '随机奖励（可再找里奥重复挑战）' };
        return { kind: 'todo', step: { text: '找里奥，陪他捉迷藏', where: live ?? at(100, 167, 398, '里奥') } };
      }
      let n = 0; for (const m of memos) { const k = /(\d+)\s*\/\s*10/.exec(m); if (k) n = Math.max(n, +k[1]); }
      if (rionGet(c) !== 'done' || n > 0) rionSet(c, String(n));
      const w = RION[(n + RION.length - 1) % RION.length];
      const left = n >= 2 ? '再找到一次就领奖' : `第 3 次领奖`;
      if (live) return { kind: 'doing', step: { text: `再找里奥（已找到 ${n} 次，${left}）`, where: live } };
      const home = at(100, 167, 398, '里奥');
      if (rionGone !== n && c.floor === w.floor && Math.max(Math.abs(c.x - w.x), Math.abs(c.y - w.y)) <= 6 && !c.seen('里奥')) rionGone = n;
      if (rionGone === n && !(w.floor === home.floor && w.x === home.x && w.y === home.y))
        return { kind: 'doing', step: { text: `再找里奥（已找到 ${n} 次，${left}）：他不在这，回原位了`, where: home, tip: '服务端重启过，里奥回到萨伊那斯 167,398 原位；在那找到他一次以后又会照顺序躲' } };
      return { kind: 'doing', step: { text: `再找里奥（已找到 ${n} 次，${left}）`, where: w } };
    },
  },
  {
    // 学骑宠（12-11 老板要引导）：官服没有这个任务，是骑乘训练师按顺序缴费升班（server npc_riderman.c；
    // 4 个训练师 萨姆吉尔庄园 1040(61,45)、玛丽娜丝 2030(55,16)、加加 3030(50,21)、卡鲁它那 4030(16,35)，family/riderman.create）。
    // 初级 5000 → 能骑 40 级以下，中级 10000 → 80，高级 15000 → 120，特级 20000 → 全部。骑的时候宠物忠诚要 100、等级不超过人物 +5
    id: 'ride', title: '学骑宠（骑乘训练师）', level: 15,
    state: (c) => {
      const T = ridingTrainer(c);
      const cls: [number, string, number, number][] = [[0, '初级班', 5000, 40], [40, '中级班', 10000, 80], [80, '高级班', 15000, 120], [120, '特级班', 20000, 200]];
      const k = cls.find(([lr]) => c.learnride <= lr);
      if (!k) return { kind: 'done', reward: '骑乘全部学完' };
      const [, name, cost, cap] = k;
      if (c.gold < cost) return { kind: 'locked', step: { text: `学${name}需 ${cost} 石币，还差 ${cost - c.gold}` } };
      return { kind: 'todo', step: { text: `学${name}（${cost} 石币，能骑 ${cap >= 200 ? '所有' : cap + ' 级以下'}）`, where: T, tip: '按顺序缴费就能升班。骑乘时宠物忠诚要 100，等级不超过你 +5。' } };
    },
  },
];

// ---- 第二个岛加鲁卡（第二个岛事件攻略.md）----
const G = '【加鲁卡】';
QUESTS.push(
  {
    id: 'g1', title: G + '哈罗山的草药（1 号）', level: 1,
    state: (c) => c.end(1) ? { kind: 'done', reward: '老爷爷的护身符（全部异常耐性 +2）' }
      : c.now(1) && c.has('哈罗的香草') ? { kind: 'doing', step: { text: '香草交给小姑娘', where: at(3110, 16, 15, '村庄小姑娘') } }
        : c.now(1) ? { kind: 'doing', step: { text: '找山顶的医生拿草药', where: at(20105, 16, 20, '咍罗山的医生') } }
          : { kind: 'todo', step: { text: '帮小姑娘找草药', where: at(3110, 16, 15, '村庄小姑娘') } },
  },
  {
    id: 'g6', title: G + '不可思议的贝壳和乌力的情书（6、7、8 号）', level: 10,
    state: (c) => {
      // 自带贝壳就能先送情书。年青人的宠物与乌力斯凯的手环分别看 6、8 号。
      if (c.end(6) && c.end(8)) return { kind: 'done', reward: '特洛昆或呼拔拔、红玉的手环' };
      const yo = at(20401, 14, 10, '乌力斯凯');
      if (!c.end(8) && (c.end(6) || c.now(7) || c.end(7) || c.now(8))) {
        const need = shellNeed(c); if (need) return need;
        if (c.now(8) && c.has('乌力美的信')) return { kind: 'doing', step: { text: '回信交给乌力斯凯', where: yo, tip: '带着乌力美的信和不可思议的贝壳' } };
        if (c.end(7)) return { kind: 'doing', step: { text: '再和乌力美说话', where: at(20406, 36, 34, '乌力美'), tip: '带着不可思议的贝壳' } };
        if (c.now(7) && c.has('乌力斯凯的信')) return c.has('月光花')
          ? { kind: 'doing', step: { text: '信和月光花给乌力美', where: at(20406, 36, 34, '乌力美'), tip: '信、月光花和不可思议的贝壳都带着' } }
          : { kind: 'doing', step: { text: '先去花店拿月光花', where: at(20404, 44, 13, '乌力花店') } };
        return { kind: 'doing', step: { text: '帮乌力斯凯送信', where: yo, tip: '身上没贝壳听不懂乌力说话' } };
      }
      const n = c.count('不可思议的贝壳');
      // 商人要等接了 6 号才给贝壳（没接时点他没反应，M8 实测），所以先去接
      if (!c.now(6)) return { kind: c.end(8) ? 'doing' : 'todo', step: { text: c.end(8) ? '情书已送达，找年青人接贝壳委托' : '找年青人，答应帮忙', where: at(20401, 12, 13, '年青人') } };
      if (n >= 2) return { kind: 'doing', step: { text: '带两个贝壳，交一个给年青人', where: at(20401, 12, 13, '年青人'), tip: '可得特洛昆，留下的贝壳用来听懂乌力说话。' } };
      return { kind: 'doing', step: { text: n ? '去卡鲁它那村再领一个贝壳' : '去卡鲁它那村领两个贝壳', where: shellMerchant,
        tip: n ? '带两枚找年青人可领特洛昆，保留一枚贝壳。只带一枚直接交会领呼拔拔，并用掉最后一枚贝壳。' : undefined } };
    },
  },
  {
    id: 'g17', title: G + '龙的巢穴（17 号）', level: 40,
    state: (c) => {
      if (c.end(17)) return { kind: 'done', reward: '龙之衣 / 龙之枪 / 龙之铠 选一件' };
      const jade: [string, string, Where][] = [
        ['疾速的龙的玉', '疾速之龙', at(20804, 33, 5, '龙的巢穴 4 楼')],
        ['刚气的龙的玉', '刚气之龙', at(20805, 36, 4, '龙的巢穴 5 楼')],
        ['钢格的龙的玉', '钢格之龙', at(20806, 46, 13, '龙的巢穴 6 楼')],
      ];
      const miss = jade.filter(([j]) => !c.has(j));
      // 12-17 老板：守卫只查三颗龙玉、放你进去，不给东西；换装备是跟里面三条龙之一说话（npc/jaruga/event/event17_1~3）
      if (!c.now(17)) return { kind: 'todo', step: { text: '找守护者接任务，领龙的魅力之笛', where: at(20801, 13, 63, '守护者'), tip: '身上有上轮的笛子时先寄存，没接任务不能换装备。' } };
      if (!c.has('龙的魅力之笛')) return itemNeed(c, '龙的魅力之笛', at(20801, 13, 63, '守护者'), '笛子丢了可找守护者再领；三颗龙玉和笛子都带齐再换装备')!;
      // 遇敌能识别装备中的笛子，换装备时三条龙只查背包。
      const worn = !miss.length && unequipForDelivery(c, ['龙的魅力之笛']);
      if (worn) return worn;
      if (!miss.length && c.floor === 20807 && c.x <= 12 && c.y >= 36)
        return { kind: 'doing', step: { text: '带齐三颗龙玉，请守卫放行', where: at(20807, 11, 37, '守卫'), tip: '由队长和守卫交谈。进门后避开（11,35）和（12,36），踩到会退回门外。' } };
      if (!miss.length) return { kind: 'doing', step: { text: c.floor === 20807 ? '找一条龙换装备' : '进 7 楼过守卫，找一条龙换装备', where: at(20807, 23, 6, '刚气龙（龙的巢穴 7 楼里面）'), tip: '疾速龙（左）给龙之衣、刚气龙（中）给龙之枪、钢格龙（右）给龙之铠，三选一；笛子和三颗龙玉都会收走，背包留一格空位' } };
      const [j, dragon, w] = miss[0];
      return { kind: 'doing', step: { text: `打赢${dragon}（还差 ${miss.length} 颗）`, where: w, tip: '带着笛子在这层打怪，龙才会出' } };
    },
  },
  {
    id: 'g18', title: G + '樵夫巴尔的斧头（18、19 号）', level: 15,
    state: (c) => {
      const haan = at(20508, 12, 11, '造斧专家哈恩'), baru = at(3300, 60, 75, '樵夫巴尔');
      if (c.end(18)) return { kind: 'done', reward: '巴尔的推荐书（去加加村打工）、折断的斧头（可找哈恩改造）' };
      const repair = woodRegistration(c); if (repair) return repair;
      if (!c.now(18) && !c.now(19) && !c.end(19)) return { kind: 'todo', step: { text: '巴尔要一把好斧头', where: baru } };
      if (c.end(19) && c.has('哈恩的斧头')) return unequipForDelivery(c, ['哈恩的斧头']) || { kind: 'doing', step: { text: '斧头交给樵夫巴尔', where: baru } };
      const pot = c.memo('哈恩的壶');
      if (pot.length) { const need = itemNeed(c, '斧头制作依赖书', baru, '巴尔在 18 号未完成时可再给依赖书'); if (need) return need; }
      if (pot.some((m) => m.includes('水满'))) return { kind: 'doing', step: { text: '满壶交给哈恩', where: haan, tip: '哈恩的壶（水满）和斧头制作依赖书都带着' } };
      if (pot.length) return { kind: 'doing', step: { text: '去洞窟最底层装水', where: at(20507, 32, 29, '看守用水的科巴尔特') } };
      if (c.has('斧头制作依赖书')) return { kind: 'doing', step: { text: '找锻冶场的哈恩', where: haan } };
      return { kind: 'todo', step: { text: '巴尔要一把好斧头', where: baru } };
    },
  },
  {
    id: 'gwood', title: G + '木材商的打工', level: 15,   // 12-17：推荐书只给一次、交木材时连许可证一起收走（jaruga/event/20501ev3、20501ev5），做不了第二次
    state: (c) => {
      const sai = at(3000, 114, 69, '木材商人赛尚');
      if (!c.end(18)) return woodRegistration(c) ?? { kind: 'locked', step: { text: '先做樵夫巴尔的斧头' } };
      if (c.has('采伐许可证')) {
        const n = c.count('良质的木材'), goal = c.woodGoal ?? 14;
        return { kind: 'doing', step: {
          text: n >= goal ? '交 ' + Math.min(n,14) + ' 根木材，领 ' + woodReward(Math.min(n,14)) : '在加加村东边收集良质的木材（' + n + '/' + goal + '）',
          where: n >= goal ? sai : at(200, 700, 420, '加加村东边的森林'),
          tip: '打够自动停止。可以提前找赛尚结算，仅此一次。收满14根得2万石币和杉的手环，手环一转起可戴。',
        } };
      }
      if (c.has('巴尔的推荐书')) return { kind: 'todo', step: { text: '把推荐书交给赛尚，领取采伐许可证后开始打工', where: sai } };
      return { kind: 'done', reward: '木材换过石币了（推荐书交一次就收走）' };
    },
  },
  {
    id: 'g20', title: G + '奇喀喀村长的女儿（20、21、22 号）', level: 35,
    state: (c) => {
      const jide = at(3406, 27, 14, '吉德'), qiang = at(20607, 68, 5, '强恩'), sala = at(20608, 9, 3, '沙拉');
      if (c.end(21)) return { kind: 'done', reward: '强恩随机送一件山贼装备（羽饰、手环、投掷斧头、爪或小棍棒），吉德送卡娜的木笛（复活精灵 Lv2）' };
      if (c.end(22) && c.now(21) && c.has('给双亲的信')) return { kind: 'doing', step: { text: '信交给吉德', where: jide, tip: '回程在山贼窝仍可能遇到三人组。战败后信还在，补好体力再点「前往」。' } };
      if (c.end(22)) return { kind: 'doing', step: { text: '再找沙拉拿信', where: sala } };
      if (c.now(21)) return { kind: 'doing', step: { text: '把沙拉的决定告诉强恩', where: qiang, tip: '找强恩本人领取谢礼，再回去找沙拉拿信。' } };
      if ((c.now(20) || c.end(20)) && c.equipped('母亲的发饰') && c.count('母亲的发饰') === 1)
        return { kind:'doing', step:{ text:'先把母亲的发饰从饰品栏卸到背包', tip:'强恩和沙拉都只认背包里的发饰。' } };
      if (c.end(20)) return itemNeed(c, '母亲的发饰', at(3406, 28, 17, '吉德的儿子'), '没交给沙拉前，丢失可回吉德家补领。') || { kind: 'doing', step: { text: '发饰交给沙拉', where: sala, tip: '带着母亲的发饰' } };
      if (c.now(20) && c.floor === 20607 && c.x < 30 && c.has('母亲的发饰'))
        return { kind: 'doing', step: { text: '打赢山贼三人组，再找强恩', where: at(20607, 29, 31, '玛裘菈'), tip: '先补满人和宠的体力。玛裘菈在战斗中叫「玛琼拉」，战败后留在原地，可以补给后再挑战。' } };
      if (c.now(20)) return c.has('母亲的发饰')
        ? { kind: 'doing', step: { text: '去山贼窝找强恩', where: qiang, tip: '单人先练好人和宠，在奇喀喀村医院备足回复药，带上气绝回复药。4 楼起连续遇敌，7 楼要打山贼三人组，最高 46 级。' } }
        : { kind: 'doing', step: { text: '找吉德的儿子拿发饰', where: at(3406, 28, 17, '吉德的儿子') } };
      if (c.has('开在奇喀喀的花')) return { kind: 'doing', step: { text: '带花找吉德', where: jide, tip: '别再点凯伊，花会被收回' } };
      return { kind: 'todo', step: { text: '帮凯伊劝吉德', where: at(3400, 59, 66, '吉德的朋友凯伊') } };
    },
  },
  {
    id: 'gjba', title: G + 'JBA 认定证（考饲育员）', level: 35,
    state: (c) => c.has('JBA认定证') || c.compHas('JBA认定证') ? { kind: 'done', reward: 'JBA认定证（魅 +3），本人带证可从 3 楼直达本部' }
      // 12-17 老板：打赢审查员（审查室 20711）被传到他身后 (23,4)，从 (12,29) 进 JBA本部（20712）找受理柜台小姐领证（jaruga/event/20700_1）。
      // 原来这里一直写“打一场”，打赢后点前往会踩审查员身后那排回头格 (21,3~5) 被送回他前面，只能再打一次
      : c.floor === 20711 && c.x < 21 && c.y < 10
        ? { kind: 'doing', step: { text: '找审查员接受挑战', where: at(20711, 19, 4, 'ＪＢＡ审查员') } }
      : c.floor === 20712 || c.floor === 20711
        ? { kind: 'doing', step: { text: '审查过了：去 JBA本部找受理柜台小姐领认定证', where: at(20712, 27, 24, 'ＪＢＡ受理柜台小姐') } }
      : { kind: 'todo', step: { text: '找 8 楼 JBA 人员进入审查室', where: at(20710, 6, 3, 'JBA人员'), tip: '硬仗：审查员最高 42 级。打赢后当场从审查员身后进 JBA本部找柜台小姐领证；服务端不记打赢过，离开审查室再回来要重打（12-17）' } },
  },
  {
    id: 'gpara', title: G + '麻痹解药（能反复做）', level: 20,
    state: (c) => {
      const miner = c.now(177) && !c.end(177);
      if (c.has('麻痹解药')) return { kind: 'doing', step: { text: miner ? '水晶洞窟正在找麻痹解药，先留给矿工沃夫伊' : '解药交给小孩的父亲', where: miner ? at(5100, 25, 31, '矿工沃夫伊') : at(3305, 15, 14, '小孩的父亲') } };
      const bones = c.count('逃走呼拔拔的骨');
      // 12-15 老板：10 根改 3 根（fix_errands）
      if (bones >= 3) return { kind: 'doing', step: { text: '找药剂师做解药', where: at(3305, 12, 14, '乌鲁力的药剂师') } };
      if (c.has('克萨拉奇的竖琴')) return { kind: 'doing', step: { text: `打逃走呼拔拔攒骨（${bones}/3）`, where: at(200, 650, 670, '多多和乌鲁力之间的悬崖') } };
      if (!c.pure80 && !miner && c.has('阿萨Lv3鸣子')) return { kind: 'done', reward: '阿萨Lv3鸣子（魅 +3、大地精灵 Lv3）。给父亲交过解药后，村庄医院可批量配制。' };
      return { kind: 'todo', step: { text: '对吉萨拉奇说“果实鸡尾酒”', tip: '宠物二转的水晶洞窟也需要解药。首交给父亲后，进村庄医院在探索奖励中配制，每瓶仍要3根骨头。', where: at(3200, 85, 53, '吉萨拉奇') } };
    },
  },
  {
    id: 'gmaren', title: G + '马伦的卡特利奴（能反复做）', level: 15,
    state: (c) => {
      const maren = at(3412, 15, 15, '大哭特哭的马伦');
      // 捕获会消耗食物。马伦交付只检查宠物，改名会改发毒蘑菇（kikukuev）。
      const pet = c.pets.find(q => q.petId ? q.petId === 524 : q.name === '卡特利奴');
      if (pet) return { kind: 'doing', step: { text: '卡特利奴交给马伦', where: maren, tip: '设为休息并卸装，留三格换三份随机葡萄。改名只给毒蘑菇，交付前请恢复原名卡特利奴。' } };
      if (c.has('加特利奴喜爱的食物')) return { kind: 'doing', step: { text: '带着食物去花田抓卡特利奴', where: at(200, 276, 922, '奇喀喀北边的花田') } };
      if (c.has('马伦的葡萄') || c.has('马伦的毒蘑菇')) return { kind: 'done', reward: c.has('马伦的葡萄') ? '马伦的葡萄 ×3（战斗中用）' : '马伦的毒蘑菇（交付改名宠物）' };
      return { kind: 'todo', step: { text: '马伦的加特力奴跑了', where: maren } };
    },
  },
);

// ---- 50 级以后到满级 140（12-17 老板：都补；三个子任务各写一份，这里合并、去重）----
// 第一二岛后期支线（后期事件攻略-第一二岛.md）、其他地区（后期事件攻略-其他地区.md）、就职转生（后期事件攻略-就职转生练级.md）。
// 去重：四个精灵任务 39/40/41·42/46 用就职转生那份（l39、l41、l46 不要）；猜谜 44、47 用第一二岛那份（lq44 不要）；
//       夕姬 136 用第一二岛那份（lh136 不要）；迪克的特效药用其他地区那份（ltrue 不要）。
const LATE_DUP = new Set(['l39', 'l41', 'l46', 'lq44', 'lh136', 'ltrue']);
QUESTS.push(...[...LATE_ISLAND_QUESTS, ...LATE_REGION_QUESTS, ...LATE_TRANS_QUESTS, ...LATE_TRANS6_QUESTS].filter((q) => !LATE_DUP.has(q.id)) as QuestDef[]);
QUESTS.push(...MISSING_QUESTS, ...ACTIVITY_QUESTS);
const pureQuests = [...PURE_EARLY_QUESTS, ...PURE_FESTIVAL_QUESTS, ...PURE_OLE_QUESTS, ...PURE_SHRINE_QUESTS, ...PURE_REGION_QUESTS, ...PURE_EVOLUTION_QUESTS];
const questItemIds: Record<number,number> = {"20761": 29200, "20762": 29201, "20869": 29202, "20870": 29203, "20871": 29204, "20872": 29205, "20873": 29206, "20874": 29207, "21121": 29208, "21139": 29209, "21140": 29210, "21141": 29211, "21142": 29212, "21143": 29213, "21144": 29214, "21145": 29215, "21146": 29216, "21147": 29217, "21148": 29218, "21149": 29219, "21150": 29220, "21151": 29221, "21152": 29222, "21153": 29223};
const pureOnly = new Set(pureQuests.map(q => q.id));
QUESTS.push(...pureQuests);
const retiredTasks = new Set([...pureOnly, 'gear-4','gear-5','gear-6','gear-7','activity-moon','lm107','lm200']);

// 纯净端缺少这些任务的入口或后续脚本，部分事件号还有其他用途。保留旧档追踪和探索位。
export const unavailablePureQuests = new Set([
  'gear-4', 'gear-5', 'gear-6', 'gear-7', 'activity-moon',
  'ld206',
  'lr184', 'lrBird', 'lr185', 'lr186', 'lr187', 'lr188', 'lr189', 'lr191', 'lm107', 'lm200',
]);

const beastTrials: [string, number, number][] = [
  ['青龙·凯恩', 37, 15], ['白虎·佩露夏', 39, 17], ['玄武·美拉', 41, 19], ['朱雀·菲奇亚', 43, 21],
];
QUESTS.push({ id: 'beast-trials', title: '四圣兽挑战 · 白虎骑乘', level: 140, state(c) {
  const left = beastTrials.filter((_, i) => !c.end(216 + i));
  if (!left.length) return { kind: 'done', reward: '永久解锁白虎骑乘，仍需学会骑乘。六转积分池开放白虎装备，六转110级起可在集市遇到其他三套' };
  const [name, x, y] = left[0];
  const locked = (c.trans ?? 0) < 5 || c.level < 140;
  if (!locked) {
    const gate = darkGate(c);
    if (gate) return { kind:'locked', step:gate };
  }
  return { kind: locked ? 'locked' : left.length < 4 ? 'doing' : 'todo',
    step: { where: at(32021, x, y, name),
      text: (locked ? '五转140级开放 · ' : '') + '已胜 ' + (4 - left.length) + '/4 · 待挑战 ' + left.map(([n]) => n.split('·')[0]).join('、'),
      tip: '精灵王的使者旁，顺序不限。每战胜一只，单独取得该套装备的抽取或摆摊资格。建议组满队，带好复活和群疗。五转及以上、达到140级且留在战斗中的队员记胜。四战全胜永久解锁白虎骑乘，仍需学会骑乘。六转积分池开放白虎装备，六转110级起可在集市遇到其他三套。' } };
} });

// 顺序对应 tools/server_build/gear_trials.py 的永久存档位。
const gearTrials: [number, string, number, number, number, number, number, number, string][] = [
  [4, '魔王的挑战一', 147, 14, 5, 75, 0, 0, '魔魂枪、铠、兜'],
  [5, '魔王的挑战二', 154, 14, 5, 80, 0, 16, '魔魂手环 B，4 转可选莫奇爪或手环 A'],
  [6, '魔王的挑战三', 155, 14, 5, 90, 0, 32, '莫奇服、魔魂戒指 A，6 转可选 B'],
  [7, '魔王的挑战四', 156, 14, 5, 100, 0, 64, '莫奇防具、魔魂鞋 A 或 B'],
];
gearTrials.forEach(([i, title, floor, x, y, level, , requires, reward]) => {
  const need = explorationQuests.find(row => row.id === 'gear-' + i)!.turn;
  QUESTS.push({ id: 'gear-' + i, title, level, state(c) {
    const flags = c.gear ?? 0;
    const pending = flags & (1 << i);
    const early = (c.trans ?? 0) < need;
    const gated = ((flags >>> 16) & requires) !== requires;
    const previous = gearTrials.find(([n]) => (requires & (1 << n)) && !(flags & (1 << (n + 16))));
    const action = early ? need + ' 转开放' : pending ? '再对话领奖' : previous ? '先完成并领奖 · ' + previous[1] : '挑战';
    return {
      kind: early || gated || c.level < level ? 'locked' : pending ? 'doing' : 'todo',
      step: { where: at(floor, x, y, title),
        text: action + ' · ' + reward,
        tip: '萨姆吉尔村（76,78）进场，右侧通往下一关。队长达到' + need + '转、' + level + '级。胜后再对话选一件，可重复挑战，未开放选项不扣奖励。' },
    };
  } });
});
// 职业等级从 1 起算，学习技能会花掉可用点数，不影响满级资格。
for (const { name, event, mentor } of JOB_GUILDS) {
  const job = event - 144;
  const first = job === 1 ? 8 : 7;
  const total = first + 7;
  const early = ['', '天狼', '梦魔', '青藤'][job];
  const late = ['', '巨石（斧另掉落）', '碧晶', '硬甲'][job];
  const sets = '4转职业13级领' + early + '、5转职业26级领' + late;
  QUESTS.push({ id:'gear-mastery-' + job, title:name + ' · 进阶装备', level:80, state(c) {
    const count = Math.min(total, ((c.guildGear ?? 0) >>> (4 + 6*(job-1))) & 63);
    const mine = c.prof === job, level = c.profLevel ?? 0;
    if (count >= total && !c.companion?.joined) return { kind:'done', reward:sets + '已领齐' };
    const required = count < first ? 13 : 26;
    const turn = count < first ? 4 : 5;
    if (mine && ((c.guildGear ?? 0) & (1 << (21 + job)))) {
      const ready = (c.trans ?? 0) >= 3;
      return {kind:ready ? 'doing' : 'locked', step:{where:mentor,
        text:'入门装备已保留，3转起找' + mentor.who + '补领。',
        tip:'留出' + (job === 1 ? 6 : 5) + '格背包，选择本人，再点「领取进阶装备」。' + sets + '。'}};
    }
    const ready = mine && level >= required && count < total && (c.trans ?? 0) >= turn;
    const progress = (mine ? '职业等级 ' + level + '/26，' : '') + '本人已领 ' + count + '/' + total + ' 件。';
    const next = count < first ? early : late;
    const action = count >= total ? '本人已领齐。' : ready ? '找' + mentor.who + '领取' + next + '。' : turn + '转、本职业' + required + '级可领' + next + '。';
    return {kind: !c.end(event) || (!ready && !c.companion?.joined) ? 'locked' : ready ? 'doing' : 'todo', step:{
      text: (!c.end(event) ? '先完成本公会就职任务。' : '') + progress + action,
      where: mentor, tip: sets + '。选本人或同行伙伴，再选「领取进阶装备」。按所选角色的职业等级发放，背包满可补领，每人每职业每档限领一次。'
    }};
  } });
}
const circuitSets = ['星光（1转，爪2转）','月光（2转）','白虎（6转）'];
// 泪之海及其洞窟、沉船。8008 是动物园，8016 起是新手村。
function inTearSea(f: number) {
  return f === 817 || f>=8000 && f<=8007 || f>=8009 && f<=8015 ||
    f>=8027 && f<=8029 || f>=8100 && f<=8105 || f===8113 || f===8114;
}
// 吃过草后背包也为空，服务端不下发剩余时间。任务和练级都保留直接前往的主目标。
function seaPreparation(step: Step, c: Ctx) {
  if (!c.pure80 || !step.where || step.alternate || !inTearSea(step.where.floor) ||
      inTearSea(c.floor) || (c.ownItems??c).has('鱼鳃草')) return step;
  return {...step,alternate:at(200,100,1018,'老渔民（领鱼鳃草）')};
}
// 只替换当前步骤，追踪 ID、奖励和完成记录始终属于原任务。取物推演也走同一条路线。
export function questState(q: QuestDef, c: Ctx, parents: string[] = []): QState {
  const state = q.state(c);
  // 每层前置都要检查接取等级。已接取的步骤仍可继续。
  const min = minLevel[q.id];
  if (min && c.level < min && (state.kind === 'todo' || state.kind === 'locked')) {
    const other = state.kind === 'locked' && state.step ? '，' + state.step.text : '';
    return { kind: 'locked', step: { text: `需 ${min} 级${other}` } };
  }
  const step=state.step;
  if (step && (state.kind==='todo'||state.kind==='doing')) {
    const prepared=seaPreparation(step,c);
    if (prepared!==step) return {...state,step:prepared};
  }
  const id = state.step?.requires;
  if (!id || id === q.id || parents.includes(id)) return state;
  const prerequisite = QUESTS.find(p => p.id === id);
  if (!prerequisite) return state;
  const next = questState(prerequisite, c, [...parents,q.id]);
  if (!next.step) return id === 'tpet'
    ? { ...state, step: { text: '准备一只 80 级以上、未转生的宠物，由主角带去找精灵王' } }
    : state;
  const title = id === 'tpet' ? '宠物转生' : shortTitle(prerequisite.title);
  return { ...state, step: { ...next.step, requires:id, text: '先做' + title + '：' + next.step.text } };
}

// 前置可走时保留当前任务的追踪和取物逻辑，原任务仍显示未解锁。
const canGuide = (s: QState) => s.kind === 'doing' || s.kind === 'todo' ||
  (s.kind === 'locked' && !!s.step?.requires && !!s.step.where);
// 这几项先记完成，再由玩家另行领取。重开任务、免费进矿山不属于待领奖励。
const canFollow = ({q,s}: Row) => !!s.step && (canGuide(s) || (s.kind === 'done' && !!s.step.where &&
  ['l44','lf111','lf116','lb63','ld98'].includes(q.id)));

function starterHunt(c: Ctx) {
  return nearbyStarterHunt(c) ?? starterHunts[homeOf(c)] ?? starterHunts[0];
}

/** 不靠事件标记的指引：练级去哪、怎么去第二个岛 */
export function guides(c: Ctx): Step[] {
  const out: Step[] = [];
  const lv = c.level;
  if (lv < 15) {
    const {floor,x,y,who}=starterHunt(c);
    out.push({ text: '带战宠在村外练级', place: '村外', where: at(floor,x,y,who), tip: '出发前带上肉。不到10级时可到村里医院找护士免费治疗自己和战宠。' });
  }
  else if (lv < 20) out.push({ text: '去柯奥山小洞窟 5 楼练', place: '柯奥山小洞窟 5 楼', where: at(11005, 45, 30, '柯奥山的小洞窟 5 楼') });
  else if (lv < 23) out.push({ text: '去海底通路地下 2 楼练', place: '海底通路 2 楼', where: at(10202, 9, 7, '海底通路地下 2 楼入口'), tip: '没带宠物打不过' });
  else if (lv < 25) out.push({ text: '去往柯尔克的道路 2 楼练', place: '往柯尔克的道路 2 楼', where: at(10102, 46, 44, '往柯尔克的道路 2 楼入口') });
  else if (lv < 27) out.push({ text: '去往柯尔克的道路 3 楼练', place: '往柯尔克的道路 3 楼', where: at(10103, 13, 8, '往柯尔克的道路 3 楼入口') });
  else if (lv < 30) out.push({ text: '去阿布的洞窟地下 5 楼练', place: '阿布的洞窟 5 楼', where: at(10005, 47, 23, '阿布的洞窟地下 5 楼入口'), tip: '入口在萨伊那斯 (191,365)；(153,360) 是盗贼的洞窟地下 5 楼单向出口，无法进入' });
  // 30~50 级在第二个岛（第二个岛事件攻略.md 第 13 节，M8 实测：同级宠物 + 仪之兜、重的铠、杉的手环）
  else if (lv < 38) out.push({ text: '去龙的巢穴 2 楼练', place: '龙的巢穴 2 楼', where: at(20802, 10, 3, '龙的巢穴 2 楼入口') });
  else if (lv < 45) out.push({ text: '去龙的巢穴 3 楼练', place: '龙的巢穴 3 楼', where: at(20803, 21, 7, '龙的巢穴 3 楼入口') });
  else if (lv < 50) out.push({ text: '留在龙的巢穴 3 楼练', place: '龙的巢穴 3 楼', where: at(20803, 21, 7, '龙的巢穴 3 楼入口') });
  // 50 级以后到满级 140（quest_late_trans.ts lateGuides，按遇敌表算的怪等级）
  else out.push(...lateGuides(lv, { eden: c.end(81), dark: [39, 40, 42, 46].every(c.end), trans: c.trans ?? 0,
    pure80: c.pure80, adult: c.end(4), fire: c.now(40) || c.end(40) }));
  if (lv >= 15) {
    if (c.floor === 200 || (c.floor >= 3000 && c.floor < 5000)) out.push({ text: '回第一个岛：走海底通路' });
    else if (c.has('通行证')) out.push({ text: '去第二个岛：出示通行证', where: at(10202, 22, 28, '海底洞窟关卡') });
    else out.push({ text: '买通行证去第二个岛', where: at(1100, 86, 107, '贩卖通行证') });
  }
  return out.map(step=>seaPreparation(step,c));
}

/** 能反复做的、活动类的，不当主线推荐 */
const routine = (id: string) => /^activity-(pet-|glove-|forge-|guild$|ticket$|reception$)|^gear-\d+$/.test(id);
const REPEATABLE = new Set(QUESTS.filter(q => routine(q.id) ||
  ['tshards','lsyao','lsgai','activity-hero','activity-angel','pure139'].includes(q.id) ||
  (onceOnly(q) && !['gjba','lsdia','lj165','gwood'].includes(q.id))).map(q => q.id));
interface Rec { title: string; step: Step; qid?: string }
const LV = QUEST_LV as Record<string, { avg: number }>;
const bossLevels: Record<string, number> = {
  t175: 140, t176: 200, lr185: 300, lrBird: 300, lr191: 300, lm107: 200,
  m53: 110, // 到 16 楼必过 10 楼守护兽：洛克斯 110 级 + 四只 100 级；npc/300/sb_skr.arg → enemy1.txt 1399～1403
  m133: 150, // 沙瓦克 130 级、贝克 150 级，均单只；npc/sa60/hidao2/hidao21pk.arg、hidao2pk.arg → enemy1.txt 2179/2176
  e13: 40, // 盗贼三兄弟，最高 40 级、成长 5、每场 2 只；npc/100/sb_nusu1~3.arg
  e9: 61, // 梦德前的悟、唐，最高 61 级、成长 5、4 只；npc/100/sb_go.arg、sb_dan.arg
  g17: 47, // 三颗龙玉的必打龙（带笛子才遇到），最高 47 级；group1.txt 404~406 → enemy1.txt 559/560/562
  g20: 46, // 山贼三人决斗，最高 46 级、成长 5、3 只；npc/200/sb_jan1~3.arg
  gjba: 42, // JBA 审查员，最高 42 级、成长 5、2 只；npc/100/sb_jba.arg
  tearth: 73, // 大地守护兽，73 级、成长 5、10 只；npc/200/sb_dtp.arg、sb_dbt.arg
  tfire: 75, // 火守护兽，最高 75 级、成长 5、10 只；npc/300/sb_hba7.arg、sb_hba9.arg、sb_hpa.arg
  twind: 75, // 风守护兽，最高 75 级、成长 5、10 只；npc/100/sb_kbu.arg、sb_kgi.arg
  twater: 75, // 水守护兽，最高 75 级、成长 5、10 只；npc/200/sb_mzl.arg、sb_mzn.arg
  ttrans: 120, // 漆黑门卫最高 120 级，含随从共 10 只；六转还要魔界之门 200 级、成长 8；npc/300/sb_skt.arg、sa75/ler/lerpk5.arg
  tmaley: 90, // 黑蛙王 90 级 + 黑蛙 50 级×9、成长 8；npc/king/event69_5.arg
  tpet: 120, // 去精灵王必过帖拉所伊朵，120 级、成长 5、10 只；npc/300/sb_skr.arg、sb_skt.arg
  tpet2: 120, // 黑暗精灵王/柯黑穆肯，120 级、成长 9、9 只；npc/king/event69_13.arg、event69_15~23.arg
  ljpot: 75, // 深红三道火守护兽，最高 75 级、成长 5、10 只；npc/300/sb_hba7.arg、sb_hba9.arg、sb_hpa.arg
  ls32: 56, // 梦幻洞窟独眼守卫，最高 56 级、成长 5、10 只；npc/400/sb_muge1.arg、sb_muge2.arg
  lj27: 61, // 矿工巴卡斯，最高 61 级、成长 5、1 只；npc/300/sb_bac.arg
  lj28: 68, // 五兄弟任选其一，最高 68 级、成长 5、1 只；npc/300/sb_5b1~5.arg
  lj165: 120, // 三墀大蛇，120 级、成长 5、3 只；npc/sa70/snake/snake
  lb63: 120, // 龙王守卫，120 级红暴成长 6 + 9 只随从；npc/poru/boss.arg
  ly125: 120, // 暴龙 GP 团，120 级、成长最高 5、5 只；npc/sa50/dodo/dodopk*.arg
  lh126: 120, // 海贼王，120 级、成长 6、5 只；npc/sa50/haidao/hijba.arg、hijna.arg
  l136: 140, // 杰夫，140 级、成长 6、1 只，按满级准备；npc/sa60/tear/tear2.arg
  ly151: 120, // 第二段斯洛伐特与宠物，120 级、成长最高 8、2 只；npc/heroic/heroic60.arg
  ld81: 100, // PC 团老大，100 级、成长 5、10 只；npc/eden1/init/event81_3f.arg
  ld83: 80, // 席格，最高 80 级、成长 9、10 只；npc/eden1/zoo2/event83_18.arg
  ld84: 120, // 幻影之界混有 120 级黑暗精灵王、成长 9、10 只；npc/eden1/saveking2pk.arg
  ld88: 100, // 巴克，100 级 + 成长 8 的跟班，共 5 只；npc/eden2/kraken/ev88_05.arg、ev88_07.arg
  lf111: 100, // 火灵勇士团，100 级、成长 6、5 只；npc/eden3/warrior/warrior20.arg
  lf112: 100, // 萨登，100 级、成长 7、单挑两次；npc/eden3/karo/sardon.arg、sardonf.arg
  lf114: 100, // 福列克斯，100 级、成长 8、1 只；npc/eden3/prince/frecos.arg
  lf115: 100, // 布鲁斯壮/局长，100 级、成长最高 8、5/10 只；npc/eden3/lumberjack/bluestrong.arg、koberoll.arg
  lf171: 120, // 牢狱卫士，最高 120 级、成长 8、5 只；npc/eden3/earth/earth60080_20_5、earth60081_20_5
};
// 未采到普通遇敌时保留任务原有参考等级，不把它标成沿途平均。
export const suggestLv = (q: QuestDef) => Math.max(minLevel[q.id] ?? 0, LV[q.id]?.avg || q.level);

function jobBoss(event: number) {
  return event === 145 ? 80 : event === 146 ? 100 : 0;
}

const KIND_NAME: Record<Kind, string> = { doing: '进行中', todo: '可以接', done: '做完了', locked: '还不能接' };
const TRACK_KEY = 'sa.quest.track';

// 仅补充 state 未判断的人物接取门槛。level 和路线怪物等级只用于建议与排序。
const minLevel: Record<string, number> = {
  e15: 10, e13: 16, e16: 16, e4: 30, e9: 30, g18: 15,
  twind: 70, twater: 65, tjob: 80, lf110: 91, lf111: 101, lf112: 90, lf113: 90, lf116: 90, lf171: 91,
};

interface Row { q: QuestDef; s: QState; collection?: string; prep?: string; historyAction?: 'mark' | 'restore' }

// 仅用于展示。四精灵的奖励同时也是换弓信物。
const spirits: Record<string, string> = {
  tearth: '大地的羁绊[地]', tfire: '火的羽毛饰品[火]', twind: '风的锁 [风]', twater: '水的戒指[水]',
};
const itemIcons: Record<string, number> = icons;

export class QuestPanel {
  private box: HTMLDivElement;
  private regional = true;
  private regionOpen = new Map<string, boolean>();
  private progress = el('div', 'qprogress');
  private actions = el('div', 'qactions');
  private footer = el('div', 'qfooter');
  private list = el('div', 'qlist');
  private detail = el('div', 'qdetail');
  private selected = '';
  private bar: HTMLDivElement;          // 小地图下面的追踪条
  private end: number[] = [];
  private now: number[] = [];
  private habitats?: number;
  private angel: number[] = [];
  private gear = 0;
  private guildGear = 0;
  private circuitGear = 0;
  private points?: number;
  private pirate = 0;
  private village?: number;
  private hunter = 0;
  private moonDone = false;
  private rebirth?: number;
  rate: () => number | null = () => null;
  private paceKey = '';
  private paceAt = 0;
  private minutes = 0;

  private tickPace() {
    const player = this.status.player;
    const now = performance.now();
    if (!player.name || !this.got || this.rate() == null) { this.paceAt = 0; return; }
    const key = 'sa.rebirth.time.' + player.name + '.' + player.transmigration;
    try {
      const saved = Number(localStorage.getItem(key)) || 0;
      const elapsed = now - this.paceAt;
      const ms = saved + (key === this.paceKey && this.paceAt && elapsed < 90000 ? elapsed : 0);
      this.paceAt = now;
      this.paceKey = key;
      localStorage.setItem(key, String(Math.floor(ms)));
      const minutes = Math.floor(ms / 60000);
      if (this.minutes !== minutes) {
        this.minutes = minutes;
        if (this.open && this.areaOpen.get('转生计分任务')) this.render();
      }
    } catch { /* 无痕模式 */ }
  }
  private daily = 0;
  private dailyDate = 0;
  private got = false;
  private askedAt = 0;
  private status: StatusStore;
  private trackedId: string | null = null;  // 玩家点了“追踪”的任务；没点就跟随主线。每个角色分开存
  private trackedFor = '';
  pure80 = false;
  private get hiddenQuests() { return this.pure80 ? unavailablePureQuests : retiredTasks; }
  private get tracked(): string | null {
    const who = this.status.player.name ?? '';
    if (who !== this.trackedFor) { this.trackedFor = who; try { this.trackedId = localStorage.getItem(`${TRACK_KEY}.${who}`); } catch { this.trackedId = null; } }
    if (this.trackedId && this.hiddenQuests?.has(this.trackedId)) return null;
    if (this.trackedId === 'perfect' || this.trackedId === 'checkin' || this.trackedId === 'gear-bank') return null;
    return this.trackedId?.startsWith('tjob:') ? 'tjob' : this.trackedId;
  }
  private lastKey = '';
  private trackerView = '';
  private history = new QuestHistory();
  reloadProfile() {
    this.selected = '';
    this.regionOpen.clear();
    this.filter = this.search.value = '';
    this.trackedFor = '';
    this.history = new QuestHistory();
    if (this.open) this.render(); else this.updateTracker();
  }

  // 这些交换不留事件标记，按交付地点和服务端的结算提示识别。
  onExchange(text: string) {
    const cat=this.pure80 && text==='交出道具贝壳碎片3';
    const wine=this.pure80 && /^收下了(威士忌|白兰地|高梁酒|伏特加)$/.test(text);
    const given=/^交出(?:1个)?(白熊的牙|发酵完成的水果|巴那姆的水壶)。?$/.exec(text)?.[1];
    if (!cat && !wine && !given && text !== '拿到朵拉比斯。') return;
    const c = this.ctx();
    const history = this.history.forPlayer(c.name);
    if (c.floor === 4000 && given === '白熊的牙') history.set('lfeast', '全队人物回满气力');
    if (cat && c.floor===2000) history.set('pureCat','美丽的盐');
    if (wine && c.floor===3016) history.set('pureGan',text.slice(3));
    if (c.floor === 1000 && given === '发酵完成的水果') history.set('lbeers', '魅力橘子 ×3');
    // 同一层伊拉也会收壶换火的守护，只有火的使者这里算交壶领奖。
    if (c.floor === 30016 && given === '巴那姆的水壶' && Math.max(Math.abs(c.x-29),Math.abs(c.y-36))<=2)
      history.set('ljpot', '火的使者的随机装备');
    if (c.floor === 100 && c.end(35) && Math.max(Math.abs(c.x - 230), Math.abs(c.y - 180)) <= 3 &&
        text === '拿到朵拉比斯。') history.set('m35repeat', '朵拉比斯');
  }
  /** 要标记（发 "@quest"） */
  onPreparation: (message: string) => void = () => {};
  private maley?: number[];
  onMaleyFeed?: (gen: number, batch: boolean) => void;
  setMaley(v: number[]) {
    if (v.length !== 5 || v.every((n,i) => n === this.maley?.[i])) return;
    this.maley = v;
    if (this.got) { if (this.open) this.render(); else this.updateTracker(); }
  }
  onRequest: () => void = () => {};
  /** 点了“前往” */
  onFeather: () => void = () => {};
  onCrystal: () => void = () => {};
  onGuide: (floor: number, x: number, y: number, label: string, id?: string, talk?: boolean) => void = () => {};
  /** 追踪的目标变了（小地图上闪的点） */
  onGoal: (g: { floor: number; x: number; y: number; label: string } | null) => void = () => {};
  floorName: (floor: number) => string = (f) => `地图 ${f}`;
  currentFloor: () => number = () => 0;
  currentPos: () => { x: number; y: number; gfx?: number } = () => ({ x: 0, y: 0 });
  /** 身边看得到叫这个名字的人吗（里奥捉迷藏用） */
  seen: (who: string, spot?: { x: number; y: number }) => boolean = () => true;
  /** 伙伴 1 信息（M9：在 e16 交贝鲁卡前插入“去萨姆吉尔村广场找伙伴”一步，入队后消失） */
  companionInfo: () => { name: string; joined: boolean; floor: number; x: number; y: number } | null = () => null;
  /** 哪个伙伴身上有这件道具（给伙伴名字，没有给 ''） */
  partyPets: () => (PetWithHolder | null)[] = () => [];
  partyItems: () => StatusStore['items'] = () => [];
  companionHolding: (name: string) => string = () => '';


  constructor(host: HTMLElement, status: StatusStore) {
    this.status = status;
    this.box = document.createElement('div');
    this.box.className = 'panel'; this.box.id = 'quests'; this.box.hidden = true;
    const head = el('div', 'qhead', '任務');
    const close = el('button', 'noskin qclose', '×');
    close.setAttribute('aria-label', '关闭任务');
    close.onclick = () => this.toggle();
    this.manual.onclick = () => this.changePage(this.book ? '' : '宠物获取');
    const header = el('div', 'qheader');
    this.search.type = 'search';
    this.search.placeholder = '搜索村庄、任务、NPC';
    this.search.setAttribute('aria-label', this.search.placeholder);
    this.search.oninput = () => this.refreshFilter();
    header.append(head, close);
    const side = el('div','qtools');
    const follow = el('button','noskin qfollow','跟随主线');
    follow.onclick = () => {
      this.filter = this.search.value = '';
      this.selected = '@main';
      if (this.book) this.changePage('');
      this.track(null);
      this.detail.scrollTop = 0;
    };
    const mode = el('button','noskin qmode','地区任务目录');
    mode.onclick = () => {
      this.regional = !this.regional;
      mode.textContent = this.regional ? '地区任务目录' : '主线与支线';
      this.refreshFilter();
    };
    mode.title = '切换地区目录和主支线分组';
    const fold = el('button','noskin qfold','全部收起');
    fold.onclick = () => {
      const open = !this.list.querySelector('details[open]');
      for (const group of this.list.querySelectorAll('details')) group.open = open;
      fold.textContent = open ? '全部收起' : '全部展开';
    };
    side.append(this.search,follow,this.manual,mode,fold);
    this.box.append(side,this.progress,this.actions,this.footer);
    const filters = el('div', 'qfilters');
    for (const [kind, label] of Object.entries({ '':'全部', todo:'可接', doing:'进行中', done:'已完成' })) {
      const button = el('button', 'noskin qfilter', label);
      button.value = kind;
      button.onclick = () => { this.filter = kind; this.refreshFilter(); };
      this.filterButtons.push(button);
      filters.append(button);
    }
    const legend = el('div','qlegend');
    for (const [icon,label] of [['!','可接取'],['…','进行中'],['✓','已完成'],['×','未解锁']]) {
      const item = el('span');
      item.append(el('b','',icon),label);
      legend.append(item);
    }
    this.box.append(filters,legend);
    this.box.append(header, this.list, this.detail);
    host.append(this.box);
    this.bar = document.createElement('div');
    this.bar.id = 'qtrack'; this.bar.hidden = true;
    // 进游戏后还没拿到标记就隔几秒要一次（追踪条不开面板也要有内容）
    setInterval(() => { if ((!this.got || (this.dailyDate !== this.chinaDay())) && this.currentFloor()) this.ask(); }, 4000);
    // 走动、换图以后“离得近”的推荐会变，隔几秒重算一次（不发包）
    setInterval(() => { this.tickPace(); if (this.got) this.updateTracker(); }, 3000);
  }
  /** 追踪条的格子（挂在小地图下面） */
  get trackerEl() { return this.bar; }
  private lastSpots?: number[];
  // 别人把老鼠赶进牢房、捡走宣传文件时，服务器会单独推送位置，等候者的物品和标记都不变。
  syncSpots() {
    const prev = this.lastSpots, next = this.status.sideSpots;
    if (prev === next) return;
    this.lastSpots = next;
    if (!this.got || !this.pure80 || !next.length || (prev?.length === next.length && next.every((n,i) => n === prev[i]))) return;
    if (this.open) this.render(); else this.updateTracker();
  }
  onOpenChange: (open: boolean) => void = () => {};
  get open() { return !this.box.hidden; }
  toggle() {
    if (this.box.hidden) claimSlot('left', this.box, () => this.toggle());
    this.box.hidden = !this.box.hidden;
    this.onOpenChange(this.open);
    if (this.box.hidden && this.book) this.changePage('');
    if (!this.box.hidden) { this.ask(); this.render(); }
  }
  private ask() { const t = performance.now(); if (t - this.askedAt < 1200) return; this.askedAt = t; try { this.onRequest(); } catch { /* 还没连上 */ } }
  /** 服务端回了标记 */
  private chinaDay() { return Math.floor((Date.now() + 8 * 3600000) / 86400000); }
  setFlags(end: number[], now: number[], habitats?: number, daily = 0, gear = 0, angel: number[] = [], circuitGear = 0, guildGear = 0, points?: number, rebirth?: number, cardState = 0, pirate = 0, explore: number[] = [], village?: number) {
    const prevExplore = this.exploration;
    this.exploreBits = explore.length === 7 ? explore : undefined;
    this.exploration = this.exploreBits && explorationState(this.exploreBits, this.status.player.transmigration ?? 0, this.status.player.level ?? 1, this.hiddenQuests);
    if (prevExplore && this.exploration) {
      for (const p of this.exploration.pets) if (p.done && !prevExplore.pets.find(o => o.key === p.key)?.done)
        this.onPreparation('【探索奖励】' + p.quest + '已完成，' + p.turn + '转100级起可在玩法手册的探索奖励领取' + p.name + '。');
    }
    this.pirate = pirate;
    this.village = village;
    this.hunter = (cardState >> 14) & 3;
    this.moonDone = (cardState & 12288) === 12288;
    this.rebirth = rebirth;
    this.angel = angel;
    this.gear = gear;
    this.guildGear = guildGear;
    this.circuitGear = circuitGear;
    this.points = points;
    // 旧三岛当天完成任意一岛也算已签到。
    this.daily = daily & 7;
    const today = this.chinaDay();
    if (this.got && this.dailyDate !== today && !this.daily) {
      if (this.book) this.taskScroll = 0;
      else this.list.scrollTop = 0;
    }
    this.dailyDate = today;
    const previous = this.got ? this.now : null;
    // 只在本次对话新完成事件时提示，登录和重复同步不重播，也不改变追踪目标。
    if (this.got) {
      const finished = (n: number) => (end[n >> 5] & ~this.end[n >> 5]) & (1 << (n & 31));
      const hint = (text: string) => this.onPreparation('【可选奖励】' + text);
      if ((finished(172) || finished(173)) && this.currentFloor() === 60082)
        this.onPreparation('【威灵石】离开牢房后无法再进，请先和团长亚克再对话一次，拿到威灵石再走。');
      if (finished(44) && this.status?.items.some(i => i?.name === '道具交换卷')) hint('交换卷下线会消失，可在进入认定场前找兹奇（27,16）换随机奖品。');
      if (finished(63)) hint('再找龙王对话，可领两个龙王的守护。');
      if (finished(83) && !(end[2] & (1 << (82 & 31)))) hint('想拿里拉拉铠，交宠前带动物园拉斯基、贝壳和白萝卜找里拉拉说“啦啦”，换到 11/11 再交宠。');
      if (finished(82)) hint('若已备好最后的白萝卜和不可思议的贝壳，可跟踪「里拉拉和拉拉」，找里拉拉说“啦啦”换铠甲。');
      if (finished(102)) hint('带尼斯特产找塔耳塔餐厅的古瓜（14,6），可换五样料理。');
      if (finished(111)) hint('从国王身后的门去找沙拉曼达（29,15）领火魔法戒指3。已离开道场可找柜台柯亚传送。');
      if (finished(116)) hint('从水灵神殿（15,13）进洞，找阿葵丽雅（13,11）领水魔法戒指3。');
    }
    this.habitats = habitats; this.end = end; this.now = now; this.got = true;
    if (previous) {
      for (const [event, initial] of Object.entries(prepStarts)) {
        const n = Number(event), mask = 1 << (n & 31);
        if (!(now[n >> 5] & mask) || (previous[n >> 5] & mask) || (end[n >> 5] & mask)) continue;
        const id = this.pure80 && n === 189 ? 'pure187' : initial;
        if (this.hiddenQuests.has(id)) continue;
        const prep = preparation(id, this.ctx());
        if (prep) {
          const title=shortTitle(QUESTS.find(q => q.id === id)!.title);
          this.onPreparation((title.startsWith('【') ? title+' ' : '【'+title+'】') + prep.replaceAll('\n',' '));
        }
      }
    }
    const go = this.afterFlags;
    this.afterFlags = undefined;
    if (this.dialogTimer) { clearTimeout(this.dialogTimer); this.dialogTimer = 0; }
    if (this.open) this.render(); else this.updateTracker();
    go?.();
  }
  private dialogTimer = 0;
  private afterFlags?: () => void;
  afterDialog() {
    // 对话窗先关闭再发选择。把查询排在回复之后，别把先到的扣物、扣宠包当作又要去收集。
    if (this.refreshTimer) { clearTimeout(this.refreshTimer); this.refreshTimer = 0; }
    if (this.dialogTimer) clearTimeout(this.dialogTimer);
    this.afterFlags = undefined;
    const timer = this.dialogTimer = window.setTimeout(() => {
      this.dialogTimer = 0;
      if (this.afterFlags) this.onPreparation('任务进度还没同步，请稍后再点前往。');
      this.afterFlags = undefined;
      this.refresh(true);
    }, 1500);
    queueMicrotask(() => {
      if (this.dialogTimer !== timer) return;
      this.askedAt = -Infinity;
      this.ask();
    });
  }
  /** 道具变了、战斗结束等，重新读取任务进度。 */
  refresh(urgent = false) {
    if (this.orders?.active) this.orders.reconcile();
    if (this.dialogTimer) return;
    // 道具、身上东西是本机就有的，先马上重算一遍追踪条（12-18 老板：追踪条要等 5 秒才变）
    if (this.got) { if (this.open) this.render(); else this.updateTracker(); }
    // 战斗结束等情况等服务端结算后再要标记。
    if (urgent) {
      if (this.refreshTimer) { clearTimeout(this.refreshTimer); this.refreshTimer = 0; }
      window.setTimeout(() => { this.askedAt = 0; this.ask(); }, 300);
      return;
    }
    // 12-15：挂机时道具变得勤，每变一次就发 "@quest"，被服务端当刷屏禁言（补丁 0086 已去掉禁言）。这里再攒一攒，5 秒最多要一次
    if (this.refreshTimer) return;
    const wait = Math.max(0, 5000 - (performance.now() - this.askedAt));
    this.refreshTimer = window.setTimeout(() => { this.refreshTimer = 0; this.ask(); }, wait);
  }
  private refreshTimer = 0;

  private phoenixSearch?: { player: string; index: number };
  private dragonSearch?: { player: string; guard: number; retry: boolean };
  private edenSearch?: { player: string; spots: Map<string, Where> };
  private documentSearch?: { player: string; second: boolean; spot: Where };
  orderPartners: () => StatusStore[] = () => [];
  onOrderCatch: (pet:PokedexPet,zone:PokedexZone) => void = () => {};
  private orderOpen=false;
  private ordersUnlocked() {
    return (this.status.player.transmigration??0)>=2 && !!this.explorationTask('m35repeat')?.done;
  }
  readonly orders=new PetOrders(()=>this.ordersUnlocked(),()=>[this.status,...this.orderPartners()]);
  private woodGoal = 14;
  private woodStoppedFor?: number;
  woodStop(floor:number,x:number,y:number) {
    if (floor !== 200 || !areaItems(floor,x,y).includes('采伐许可证')) return '';
    const items = teamInventory([...this.status.items, ...this.partyItems()]);
    const goal = this.woodGoal ?? 14;
    if (!items.has('采伐许可证') || items.count('良质的木材') < goal) {
      this.woodStoppedFor = undefined;
      return '';
    }
    if (this.woodStoppedFor === goal) return '';
    this.woodStoppedFor = goal;
    return '木材已达到目标，回加加村找赛尚结算。';
  }
  private ctx(): Ctx {
    const ownBag = this.status.items.slice(EQUIP_SLOTS);
    const bit = (arr: number[], n: number) => ((arr[n >> 5] ?? 0) >>> (n & 31) & 1) === 1;
    const items = teamInventory([...this.status.items, ...this.partyItems()]);
    const player = this.status.player.name ?? '', floor = this.currentFloor(), pos = this.currentPos();
    const seeking = bit(this.now, 40) && !bit(this.end, 40) && !items.has('不死鸟的羽毛[火]');
    if (!seeking || this.phoenixSearch?.player !== player) this.phoenixSearch = undefined;
    if (seeking && floor === 20309) {
      const visible = phoenixSpots.findIndex(p => this.seen('不死鸟', p));
      const here = phoenixSpots.findIndex(p => Math.max(Math.abs(p.x - pos.x), Math.abs(p.y - pos.y)) <= 1);
      const landing = phoenixSpots.findIndex(p => Math.max(Math.abs(p.landing[0] - pos.x), Math.abs(p.landing[1] - pos.y)) <= 2);
      if (visible >= 0) this.phoenixSearch = { player, index: visible };
      else if (here >= 0) this.phoenixSearch = { player, index: (here + 1) % phoenixSpots.length };
      else if (landing >= 0 && !this.phoenixSearch) this.phoenixSearch = { player, index: landing };
    }
    if (!bit(this.now, 65) || bit(this.end, 65)) this.documentSearch = undefined;
    else if (floor === 500) {
      const second = items.has('给米兰达队长的公文'), last = this.documentSearch;
      const prev = last?.player === player && last.second === second ? last.spot : undefined;
      this.documentSearch = { player, second, spot: documentTarget(prev, second, pos, (name, spot) => this.seen(name, spot)) };
    }
    if (!items.has('飞龙蛋') || bit(this.end, 125)) this.dragonSearch = undefined;
    else if (floor && pos.x && pos.y) {
      const retry = falseSummit(floor, pos.x, pos.y);
      const last = this.dragonSearch?.player === player ? this.dragonSearch : undefined;
      const guard = (last?.guard ?? 0) + (retry && !last?.retry ? 1 : 0);
      this.dragonSearch = { player, guard, retry };
    }
    const petList = (list: (PetWithHolder | null)[]) => list.filter(Boolean).map((p) => ({ holder: p!.holder, orderOk:p!.orderOk ?? freshOrderPet(this.status,p!), name: p!.name, shown: p!.freeName || p!.name, petId: p!.petId, level: p!.level, trans: p!.transmigration ?? 0 }));
    const carriedPets = petList(this.status.pets);
    const ownPets = petList(restingQuestPets(this.status));
    const partnerPets = this.partyPets?.() ?? [];
    return {
      tamLimit:this.status.tamLimit, scout:this.status.scout, waterFill:this.status.waterFill,
      woodGoal:this.woodGoal, birdPaid:this.exploreBits ? !!(this.exploreBits[6] & 512) : undefined,
      movingSpot: this.pure80 ? name => {
        if (this.edenSearch?.player !== player) this.edenSearch = { player, spots: new Map() };
        const spots = this.edenSearch.spots;
        const target = liveSpot({ pure80:this.pure80, sideSpots:this.status.sideSpots }, name) ?? edenTarget(name, spots.get(name), floor, pos, (npc, point) => this.seen(npc, point));
        spots.set(name, target);
        return target;
      } : undefined,
      pure80: this.pure80, gearLookup:this.status.gearLookup, wreckDone: this.explorationTask('ltreasure')?.done,
      sideSpots: this.status.sideSpots, sidequest: this.status.sidequest, wreckBoxes: this.status.wreckBoxes,
      maley: this.maley, jade: this.status.jade, banquet: this.status.banquet, kitchen: this.status.kitchen, coral: this.status.coral, moonDone: this.moonDone, hunter: this.hunter, meatPlan: meatPlan(this.status.items), ocean: this.status.ocean, seaweed: this.status.seaweed, bess: this.status.bess, pirate: this.pirate, village: this.village,
      phoenixIndex: this.phoenixSearch?.index,
      dragonGuard: this.dragonSearch?.guard,
      documentSpot: liveSpot({ pure80:this.pure80, sideSpots:this.status.sideSpots }, '萨姆吉尔') ?? (this.documentSearch?.player === player ? this.documentSearch.spot : undefined),
      end: (n) => bit(this.end, n), now: (n) => bit(this.now, n),
      equipped: name => this.status.items.slice(0, EQUIP_SLOTS).some(i => matchesQuestItem(i, name)),
      ...items,
      palace: this.status.palace,
      palaceCount: id => this.status.items.reduce((n,i) => n + (i && itemId(i) === (questItemIds[id] ?? id) ? i.pile || 1 : 0), 0),
      ownItems: teamInventory(this.status.items),
      bagItems: teamInventory(ownBag),
      bagFree: Math.max(15, ownBag.length) - ownBag.filter(Boolean).length,
      carriedPets, petSpace: carriedPets.length < 5 || partnerPets.some(p => !p),
      ownPets, pets: [...ownPets, ...petList(partnerPets)],
      level: this.status.player.level ?? 1, floor, ...pos, seen: (who) => this.seen(who),
      hp: this.status.player.hp ?? 0, maxHp: this.status.player.maxHp ?? 0,
      learnride: this.status.player.learnride ?? 0, gold: this.status.player.gold ?? 0, name: player,
      partyLeader: this.status.party?.[0]?.name,
      inParty: (this.status.party?.filter(Boolean).length ?? 0) > 1,
      companion: this.companionInfo(), compHas: (name) => this.companionHolding(name),
      angelDone: this.status.angelHero ?? this.explorationTask('activity-angel')?.done, angel: this.angel, gear: this.gear, guildGear: this.guildGear, profLevel: this.status.prof?.level ?? 0, habitats: this.habitats, trans: this.status.player.transmigration ?? 0, prof: this.status.prof?.cls ?? 0,
    };
  }
  /** 追踪、列表前往、直接点击 NPC 以及特殊遇敌都使用同一套任务条件。 */
  supplies(floor: number, x: number, y: number, id?: string, encounterOnly = false) {
    const c = this.ctx();
    if (!encounterOnly && floor===3000 && x===114 && y===69 && c.has('采伐许可证')) {
      const need = new Map([['采伐许可证',1]]);
      const n = c.count('良质的木材');
      if (n) need.set('良质的木材', Math.min(14,n));
      return need;
    }
    const target = ((c.sidequest ?? 0) >>> 14) & 7;
    if (target && ((floor===1000 && x===117 && y===101) ||
        (floor===300 && areaItems(floor,x,y).includes('花卉用小铲子')))) {
      const need = new Map<string,number>();
      if (c.has('花卉用小铲子')) need.set('花卉用小铲子',1);
      const flowers = Math.min(target,c.count('香味扑鼻的花'));
      if (flowers) need.set('香味扑鼻的花',flowers);
      return need;
    }
    if (!encounterOnly && floor===3100 && x===56 && y===34) {
      const fragment = '光之圣石的碎片';
      const bag = this.status.items.slice(EQUIP_SLOTS);
      const own = c.ownItems?.count(fragment) ?? 0;
      const empty = Math.max(15,bag.length) - bag.filter(Boolean).length;
      // A borrowed fragment takes one slot until payment. Each stone then needs its own.
      const qty = Math.min(c.count(fragment),Math.max(own,Math.floor((empty+own)/3)));
      return qty ? new Map([[fragment,qty]]) : new Map<string,number>();
    }
    // 猜谜塔三条路线各十关。导航和直接对话都按当前关卡取一张通用券。
    const stage = (floor - 800) % 20;
    if (!encounterOnly && floor >= 800 && floor <= 849 && stage < 10 &&
        y === 19 && x === (stage % 2 ? 18 : 29)) {
      const tickets = ['猜拳的参加券', '猜谜的参加票'];
      const ticket = tickets.find(n => c.ownItems?.has(n)) ?? tickets.find(n => c.has(n));
      return ticket ? new Map([[ticket, 1]]) : new Map<string, number>();
    }
    const rows = this.got ? this.rows(c) : [];
    const active = encounterOnly && this.got ? this.current(rows, c).qid : id;
    const steps = rows.filter(({ q, s }) => {
      if (!s.step || !canGuide(s)) return false;
      if (encounterOnly || id) return q.id === active;
      const w = s.step.where;
      return w?.floor === floor && w.x === x && w.y === y;
    }).map(({ q, s }) => {
      const items = observeItems(c, view => questState(q, view));
      // 龙王不收勾玉。只有交给孙女兑换时才需要从队友背包取齐。
      if (q.id === 'lb63' || (q.id === 'lbJade' && floor !== 1013)) items.delete('萨姆吉尔的勾玉');
      if (q.id === 'rion') return items; // 里奥会将娃娃消失写成已领奖，不能模拟移除。
      // 跨任务 NPC 会顺带检查其他任务的物品。去掉它后步骤仍相同，就不从伙伴那里拿。
      for (const name of items.keys()) {
        const without = questState(q, { ...c, has: n => n !== name && c.has(n),
          count: n => n === name ? 0 : c.count(n), memo: n => n === name ? [] : c.memo(n) });
        if (JSON.stringify(without) === JSON.stringify(s)) items.delete(name);
      }
      return items;
    });
    return neededAt(c, floor, x, y, steps, encounterOnly);
  }
  /** 给自动化检查用：每个任务现在的状态 */
  debugStates() { const c = this.ctx(); return this.rows(c).map(({ q, s }) => ({ id: q.id, ...s, lv: suggestLv(q) })); }
  debugTracked() { const c = this.ctx(); return this.current(this.rows(c), c); }
  /** 没有手动选择时沿用转生推荐路线。 */
  private routeTarget(rows: Row[], c: Ctx): Rec {
    const plan = rebirthRoute(c);
    const { id, level, label } = plan.current;
    const row = rows.find(r => r.q.id === id)!;
    const status = id === 'g20' ? (row.s.kind === 'doing' ? '继续 · ' : row.s.kind === 'todo' ? '可接 · ' : '') : '';
    const title = label || status + shortTitle(row.q.title);
    const held = c.ownItems ?? c;
    const hero = held.count('英雄的祝福'), tears = held.count('泪之石');
    if ((c.trans ?? 0) >= 6) {
      if (hero + tears) return { title: '六转养成', step: { text: '把保留的英雄祝福和泪之石用在主角身上' } };
      if (c.level < 140) return { title: '六转练级', step: guides(c)[0] };
      return { title: '已完成', step: { text: '六转满级，可继续做支线。' } };
    }
    if (c.level < level) {
      const train = guides(c)[0];
      return { title, step: { ...train, text: train.text + '，到' + level + '级继续主线' } };
    }
    // 加加、卡村的新号要先过海。仅调整默认推荐，手动选任务仍可直接出发。
    if (id==='e2' && c.pure80 && !c.trans && c.level<40 && !c.now(2) && (c.floor===200 || c.floor>=3000 && c.floor<5000)) {
      if ((c.gold??0)<2000) {
        const camp=starterHunt(c);
        const shop=c.has('加村宠物委托书Ａ') ? 3009 : c.has('卡村宠物委托书Ａ') ? 4009 : camp.village+9;
        const order=rows.find(r=>r.q.id==='activity-pet-'+shop);
        const step=order?.s.step;
        if (step && order) {
          if (step.where?.who!=='委托书贩售员') return {title:'跨岛路费 · 宠物委托',qid:order.q.id,step};
          if ((c.gold??0)<40) return {title:'跨岛路费',step:{text:'在村外打怪攒40石币买委托书',where:at(camp.floor,camp.x,camp.y,camp.who)}};
          return {title:'跨岛路费 · 宠物委托',qid:order.q.id,step:{...step,text:'买Ａ单（40石币），交宠得6000'}};
        }
      } else if (row.s.step) return {title,qid:id,step:{...row.s.step,text:'卡村经奇努伊飞玛村，每人2000石币'}};
    }
    // 新号从两村去卡坦要过愿藏桥。已经过桥或手选斧头任务的角色继续走原路线。
    if (id==='e3' && row.s.kind==='todo' && c.pure80 && !c.trans && c.level<16 &&
        ((c.floor===100 && c.y>=298) || (c.floor>=1000 && c.floor<=1049) || (c.floor>=2000 && c.floor<=2049))) {
      return {title,step:{text:'愿藏桥南练到16级，备药补满再过桥',where:at(100,472,299,'愿藏桥南练级区'),tip:row.s.step?.tip}};
    }
    if (id === 'ttrans') {
      if (this.rebirth == null) return { title, step: { text: '未收到转生记录，请检查服务端版本再转生' } };
      if (this.status.skillUpPoints > 0) return { title, step: { text: '先分配完剩余的' + this.status.skillUpPoints + '点，保留两种奖励到转生后使用' } };
      if ((hero < 5 || tears < 5) && row.s.step) {
        const step = row.s.step;
        return { title, qid: id, step: { ...step, text: step.text + '（奖励未带齐）',
          tip: '英雄的祝福、泪之石未带齐各5个。先检查伙伴和仓库，提前使用的点数会被折算。' + (step.tip ?? '') } };
      }
    }
    if (c.trans === 5 && (id === 'tpet' || id === 'tpet2') && row.s.kind === 'done')
      return { title, step: { text: '主角带上出生宠（乌力乌力、凯比、克克尔或威伯），练到 80 级再转宠。已有二转出生宠可直接带上。' } };
    if (id === 'lbJade' && c.end(63) && row.s.kind === 'done')
      return { title, step: { text: '本轮没有完整的兑换记录。旧首饰不能证明本轮领齐，请核对勾玉和祝福。' } };
    return { title, qid: id, step: row.s.step ?? { text: '请先核对任务进度' } };
  }

  private followed(rows: Row[]) {
    const id = this.tracked;
    const mine = rows.find(r => r.q.id === id);
    if (mine?.s.kind !== 'done') return mine;
    // 同一段剧情拆成两条任务。只有下一段已开始才接着带路，不替玩家接其他支线。
    const next = id === 'ly151' ? 'activity-hero' : id === 't175' ? 't176' : id === 'm170' ? 'm170claim'
      : id === 'tpet' ? 'tpet2' : id === 'pure191' ? 'pure193' : id === 'pure199' ? 'pure200' : null;
    return next ? rows.find(r => r.q.id === next && r.s.kind === 'doing') ?? mine : mine;
  }
  private current(rows: Row[], c: Ctx): Rec {
    const mine = this.followed(rows);
    if (mine?.q.id === 'tjob' && mine.s.kind === 'todo') {
      const guild = JOB_GUILDS.find(g => this.trackedId === 'tjob:' + g.where.floor);
      if (guild) {
        const open = c.end(guild.event);
        const where = open ? guild.mentor : guild.where;
        return { title: '就职 · ' + guild.name, qid: mine.q.id,
          step: { text: open ? '找' + where.who + '办理全队就职' : '找' + where.who + '接' + guild.name + '试炼', where } };
      }
    }
    if (mine && canFollow(mine) && mine.s.step) return { title: mine.q.title, step: mine.s.step, qid: mine.q.id };
    return this.routeTarget(rows, c);
  }

  /** 排好序：同一类里按等级从低到高；人在第二个岛时加鲁卡的排前面 */
  private rows(c: Ctx): Row[] {
    const onG = c.floor === 200 || c.floor === 201 || (c.floor >= 3000 && c.floor < 5000) || c.floor >= 20000;
    const isG = (q: QuestDef) => Number(q.id.startsWith('g'));
    // 12-16 老板：能反复做的排后面
    const rep = (q: QuestDef) => Number(REPEATABLE.has(q.id));
    const history = this.history.forPlayer(c.name);
    return QUESTS.filter(q => !this.hiddenQuests?.has(q.id)).map((q): Row => {
      if (q.id === 'gwood' && c.pure80 && this.explorationTask('gwood')?.done)
        return { q, s: { kind: 'done', reward: '木材工钱已结算，只能领取一次。' } };
      // 糖果可消耗，交付后按探索记录确认首通，重接仍保留本轮步骤。
      if (q.id === 'ldance' && this.explorationTask(q.id)?.done && !((c.sidequest ?? 0) & 8))
        return { q, s: { kind: 'done', reward: '爱心糖果三份，解除异常。再找莉儿可重做。' } };
      const s = questState(q, c);
      // 鸣子可以买，琴在交药后仍保留。首交通关只认服务器记录，攒了新骨头或替矿工制药则继续带路。
      if (q.id==='gpara' && c.pure80 && this.explorationTask(q.id)) {
        if (this.explorationTask(q.id)?.done && !(c.now(177)&&!c.end(177)) && !c.has('麻痹解药') && !c.count('逃走呼拔拔的骨'))
          return {q,s:{kind:'done',reward:'已交解药，获得阿萨Lv3鸣子。村庄医院可批量配制。',step:s.step&&{...s.step,text:'再次制药 · '+s.step.text}}};
        return {q,s};
      }
      if (q.id === 'ld82' && s.kind === 'doing' && c.now(82)) {
        const pets = zooPets(c);
        const labels = ['雷尔胖', '波波顿', '动物园养的拉斯基'];
        const collection = labels.map((name, i) =>
          name + '（' + (pets[i] ? pets[i]?.holder || '自己' : '缺') + '）').join('　');
        return { q, s, collection };
      }
      // 已经重新接取的任务始终显示当前步骤。只有能改变本机记录时才显示操作。
      if (!onceOnly(q) || s.kind === 'doing' || q.id === 'lsleep' ||
          (q.id === 'lfeast' && c.has('白熊的牙')) || (q.id === 'lromance' && !c.coral)) return { q, s };
      if (s.kind === 'done' && s.reward) history.set(q.id, s.reward);
      // 眼泪用掉后，旧服靠本机领奖记录，新服也能从华雷斯的永久解锁确认交付。
      if (q.id === 'lsdia' && questReward(q.id, c.trans ?? 0, this.habitats)?.style === 'unlocked')
        return { q, s: { kind: 'done', reward: '真诚的眼泪（复活光精灵）' } };
      const reward = history.get(q.id);
      if (reward === undefined) return { q, s, historyAction: s.kind === 'todo' ? 'mark' : undefined };
      // 首次交壶只开一种。旧档有首轮记录但未解锁的委托也要能继续做。
      if (q.id !== 'lsdia' && reward && this.habitats != null && s.kind !== 'done') {
        const hint = questReward(q.id, c.trans ?? 0, this.habitats);
        if (hint && hint.style !== 'unlocked') return { q, s, historyAction: s.kind === 'todo' ? 'mark' : undefined };
      }
      const holder = q.id === 'gjba' && !c.has('JBA认定证') && c.compHas('JBA认定证');
      return { q, historyAction: s.kind !== 'done' || q.id === 'rion' ? 'restore' : undefined, s: { kind: 'done', reward: holder ? 'JBA认定证在' + holder + '身上，去本部走捷径请先取回' : reward } };
    })
      .sort((a, b) => rep(a.q) - rep(b.q) || (onG ? isG(b.q) - isG(a.q) : 0) || suggestLv(a.q) - suggestLv(b.q));
  }
  private track(id: string | null) {
    void this.tracked;   // 先按当前角色读一次
    this.trackedId = id;
    const k = `${TRACK_KEY}.${this.trackedFor}`;
    try { if (id) localStorage.setItem(k, id); else localStorage.removeItem(k); } catch { /* 无痕窗口 */ }
    if (this.open) this.render(); else this.updateTracker();
  }

  private navText = '';
  /** 带路的进展（world.onNav）：只在追踪条里显示当前这一段 */
  setNav(t: string) { if (t === this.navText) return; this.navText = t; this.updateTracker(); }
  /** 小地图下面那条：追踪的任务现在这一步，做完自动换下一步 */
  updateTracker(context?: Ctx, rows?: Row[]) {
    if (!this.got || this.dialogTimer) return;
    const c = context ?? this.ctx();
    rows ??= this.rows(c);
    const r = this.current(rows, c);
    const step = r.step, w = step.where;
    const key = `${r.qid ?? ''}|${step.text}`;
    const changed = key !== this.lastKey && this.lastKey !== '';
    this.lastKey = key;
    this.onGoal(w ? { floor: w.floor, x: w.x, y: w.y, label: w.who } : null);
    const mine = !!r.qid && r.qid === this.followed(rows)?.q.id;
    // 状态包和定时检查常得到同一步。保留现有按钮和焦点，目标坐标、提示或追踪状态改变才重画。
    const hint = this.navText.startsWith('加美航空：') || this.navText.startsWith('带路：等') ? this.navText : step.text;
    const view = JSON.stringify([key, r.title, mine, w, w?.floor === c.floor, hint]);
    if (this.trackerView === view && !this.bar.hidden) return;
    this.trackerView = view;
    this.bar.replaceChildren();
    this.bar.hidden = false;
    this.bar.classList.toggle('rec', !mine);
    const head = el('div', 'qthead');
    head.append(el('span', 'qtname', shortTitle(r.title)));
    head.title = '点一下打开任务面板（Q）';
    head.onclick = () => this.toggle();
    this.bar.append(head, el('div', 'qttext', hint));
    // 12-11 老板：追踪条只要 标题 + 一句话 + 前往（带路进展那行也不要了）；12-18 老板：前往旁边加「任务」，常切任务不用找 Q
    const row = el('div', 'qwhere');
    this.appendGuide(row, step, true, r.qid);
    const all = el('button', '', '任务');
    all.title = '打开任务总览（Q），切换要追踪的任务';
    all.onclick = () => this.toggle();
    row.append(all);
    this.bar.append(row);
    if (changed) { this.bar.classList.remove('qtnew'); void this.bar.offsetWidth; this.bar.classList.add('qtnew'); }
  }

  private appendGuide(row: HTMLElement, step: Step & { talk?: boolean }, compact: boolean, id?: string, main = false) {
    const { where: w } = step;
    if (!w && !step.useCrystal && !step.useFeather) return;
    const go = el('button', compact ? '' : 'noskin', '前往');
    go.title = step.useFeather ? '使用结界之羽去黄泉之路' : step.useCrystal ? '使用精神结晶回蒙达山'
      : w?.floor === this.currentFloor() ? '在这张图上，直接走过去' : '跨地图：按传送门一段段走过去（中间有要道具或等级的关卡会停下来提示）';
    // 手册里没有任务编号的按钮也能找人，足迹和练级仍只到地点。
    const talk = step.talk;
    const start = (step: Step, id?: string) => {
      const w = step.where;
      if (main && this.tracked && this.tracked !== id) this.track(null);
      if (step.useFeather) this.onFeather();
      else if (step.useCrystal) this.onCrystal();
      else if (w) {
        let dest = w;
        if (this.pure80 && id) {
          // 追捕者会在 8117～8120 移动，取足迹的同名 NPC 始终在 8119 内室。
          const name=w.who?.split('（')[0]??'';
          const thief=id==='pure198' && name==='窃贼贝特汉';
          const footprint=thief && w.floor===8119 && w.x===48 && w.y===52;
          const live=footprint?undefined:liveSpot({pure80:true,sideSpots:this.status?.sideSpots},name);
          const roamingMouse=name==='老鼠' && w.floor>=8505 && w.floor<=8512 && live && live.floor>=8505 && live.floor<=8512;
          if (live && (live.floor===w.floor || id==='rion' || name==='宣传文件' || roamingMouse || (thief && live.floor>=8117 && live.floor<=8120)) &&
              (live.x>0 && live.y>0 || name==='里奥' || name==='宣传文件') &&
              (name!=='不死鸟'||phoenixSpots.some(p=>p.x===live.x&&p.y===live.y))) {
            dest={...live,who:w.who};
          }
        }
        if (this.pure80 && this.edenSearch?.spots.has(w.who)) dest = this.ctx().movingSpot!(w.who);
        if ((id === 'lb64' || id === 'lb65') && w.floor === 500 && w.who === '萨姆吉尔') {
          const fresh = this.ctx().documentSpot;
          if (fresh) {
            dest = fresh;
            if (fresh.x !== w.x || fresh.y !== w.y) {
              if (this.open) this.render(); else this.updateTracker();
            }
          }
        }
        const place = this.floorName(dest.floor);
        const who = dest.who?.trim() || `${dest.x},${dest.y}`;
        const includesPlace = who.normalize('NFKC').replace(/\s/g,'').includes(place.normalize('NFKC').replace(/\s/g,''));
        const label = includesPlace ? who : `${who}（${place}）`;
        if (talk) this.onGuide(dest.floor, dest.x, dest.y, label, id, true);
        else this.onGuide(dest.floor, dest.x, dest.y, label, id);
      }
    };
    go.onclick = () => {
      if (!this.dialogTimer || !id) return start(step, id);
      // 连点只执行一次。收到交付结果后可接着走原任务或其后续，不能跳去无关的推荐任务。
      const tracked = this.tracked;
      this.afterFlags = () => {
        const c = this.ctx(), rows = this.rows(c);
        const next = this.current(rows, c);
        const follow = tracked === id && this.tracked === id && this.followed(rows)?.q.id === next.qid;
        const fresh = next.qid === id || follow ? next : { qid: id, step: rows.find(r => r.q.id === id)?.s.step };
        if (fresh.step?.where || fresh.step?.useFeather || fresh.step?.useCrystal) start(fresh.step, fresh.qid);
        else this.onPreparation(fresh.step?.text || '任务进度已更新，请查看任务详情。');
      };
    };
    row.append(go);
  }

  /** 12-16/12-17 老板：往下滚到底又自动往上跑。任务进度一刷就整个重画，原来等下一帧才放回滚动位置，
   *  中间那一帧被夹回顶上、触控板惯性也断了。改成先画到一个空盒子里：内容没变就不动；变了就整体换掉、马上放回滚动位置 */
  render() {
    if (this.service) return;
    const list = el('div'), detail = el('div');
    this.renderBody(list, detail);
    const journal = this.got && this.book !== '探索奖励';
    this.box.classList.toggle('journal', journal);
    this.box.classList.toggle('reading', !!this.book);
    this.box.querySelector('.qfold')!.textContent = list.querySelector('details[open]') ? '全部收起' : '全部展开';
    this.box.querySelector('.qhead')!.textContent = journal ? (this.book ? '玩家手册' : '世界任务手册') : this.book || '任務';
    this.manual.textContent = this.book ? '返回任务' : '玩家手册';
    if (!journal) this.box.querySelector('.qheader')!.append(this.manual);
    else if (this.manual.parentElement?.className !== 'qtools') this.box.querySelector('.qmode')!.before(this.manual);
    const controls = detail.querySelector('.qjournal-actions');
    if (controls) {
      for (const button of controls.querySelectorAll('button')) {
        if (button.textContent === '前往') button.textContent = '自动寻路';
        if (button.textContent === '收起') button.textContent = '收起提示';
      }
    }
    this.actions.replaceChildren(...(controls?.childElementCount ? [controls] : []));
    this.box.querySelector('.qfollow')!.setAttribute('aria-pressed',String(!this.book && !this.tracked && !this.filter && !this.search.value && (!this.selected || this.selected === '@main')));
    for (const [pane, next] of [[this.list, list], [this.detail, detail]]) {
      if (pane.innerHTML === next.innerHTML) continue;
      const keep = pane.scrollTop;
      pane.replaceChildren(...Array.from(next.childNodes));
      pane.scrollTop = keep;
    }
  }

  onHandbookDex: (source: string) => void = () => {};
  private filterButtons: HTMLButtonElement[] = [];
  private search = el('input', 'qsearch');
  private filter = '';
  private refreshFilter() {
    this.render();
    this.list.scrollTop = this.detail.scrollTop = 0;
  }
  private manual = el('button', 'noskin qmanual', '玩法手册');
  private book = '';
  private chapter = -1;
  private taskScroll = 0;
  private bookScroll = 0;
  escape() {
    if (this.service) { this.leaveService(); return; }
    if (this.chapter >= 0) this.changePage(this.book);
    else if (this.book) this.changePage('');
    else this.toggle();
  }
  private changePage(book: string, chapter = -1) {
    this.service?.close();
    this.service = undefined;
    if (!this.book) this.taskScroll = this.detail.scrollTop;
    if (chapter >= 0) this.bookScroll = this.detail.scrollTop;
    const back = book === this.book && this.chapter >= 0;
    this.book = book;
    this.chapter = chapter;
    this.render();
    this.detail.scrollTop = !book ? this.taskScroll : back ? this.bookScroll : 0;
  }
  private exploreBits?: number[];
  private exploration?: ReturnType<typeof explorationState>;
  private explorePage = 1;
  private exploreRules = false;
  onExplore: (reward: '129' | '118') => void = () => {};
  onService: (text:string)=>void = () => {};
  confirmService: (text:string)=>Promise<boolean> = async () => false;
  private service?: SideRewards;
  receiveService(text:string) { this.service?.receive(text); }
  leaveService() {
    if (!this.service) return;
    this.service.close();
    this.service = undefined;
    this.render();
    this.list.scrollTop = 0;
  }
  private exploreCard(full = false) {
    const state = this.exploration!;
    const card = el('div', 'qcard qexplore ' + (full ? 'qexplore-full' : 'qexplore-compact'));
    const row = el('div', 'qact');
    row.append(el('span', 'qname', '支线 ' + state.quests.filter(q => q.done).length + '/' + state.quests.length + ' · 足迹 ' + state.visited + '/' + state.places.length));
    if (!full) {
      const open = el('button', 'noskin', '探索奖励');
      open.onclick = () => {
        this.explorePage = Math.max(1, Math.min(6, this.ctx().trans ?? 0));
        this.changePage('探索奖励');
      };
      open.title = row.textContent || '';
      const tips = state.pets.filter(p => p.ready).map(p => p.name);
      if (tips.length) {
        open.title += ' · 可领 ' + tips.join('、');
        open.classList.add('claimable');
      }
      row.append(open);
    }
    card.append(row);
    if (!full) return card;
    const services=el('div','qact qservices');
    const done=(prefix:string)=>state.quests.some(q=>q.done && q.id.startsWith(prefix));
    const enabled=[this.status.scout,done('gpara'),done('activity-pet-'),this.status.guildMade || done('activity-guild'),done('activity-forge-'),this.status.gearLookup];
    serviceNames.forEach((name,mode)=>{
      if (!enabled[mode]) return;
      const btn=el('button','noskin',name);
      btn.onclick=()=>{
        this.service=new SideRewards(mode,this.list,this.onService,this.floorName,(f,x,y,who)=>{
          this.toggle();
          this.onGuide(f,x,y,who);
        },this.confirmService,()=>this.leaveService(),this.pure80);
      };
      services.append(btn);
    });
    if (this.ordersUnlocked()) {
      const open=el('button','noskin',this.orderOpen?'收起清单':'合并捕捉');
      open.setAttribute('aria-expanded',String(this.orderOpen));
      open.onclick=()=>{ this.orderOpen=!this.orderOpen; this.render(); };
      services.append(open);
    }
    card.append(services);
    if (this.orderOpen && this.ordersUnlocked()) this.orderList(card);
    for (const pet of state.pets) {
      const claim = el('div', 'qact');
      const status = pet.paid ? '已领取' : pet.ready ? '可领取' : (pet.done ? '已完成 · ' : '') + pet.turn + '转100级起';
      const label = el('span','qname',pet.quest + ' · ' + pet.name + '　');
      label.append(el('span', 'qreward ' + (pet.ready ? 'ready' : pet.paid ? 'unlocked' : ''), status));
      claim.append(label);
      if (pet.ready) {
        const btn = el('button', 'noskin', '领取宠物');
        btn.setAttribute('aria-label','领取' + pet.name);
        btn.onclick = () => this.onExplore(pet.key);
        claim.append(btn);
      }
      card.append(claim);
    }
    const fee = milestones[state.stage - 1]?.label ?? '原价';
    const next = milestones[state.stage];
    const travel = el('div','qexplore-travel');
    travel.append(el('div','qreward unlocked','快速旅行 · ' + fee));
    if (next) {
      const need = [(this.ctx().trans ?? 0) < next.turn ? '达到' + next.turn + '转' : '',
        next.count > state.count ? '再完成' + (next.count - state.count) + '条支线' : ''].filter(Boolean);
      travel.append(el('div','qtext',need.join('、') + '后' + next.label));
    }
    const rules = el('details','qexplore-note');
    rules.open = this.exploreRules;
    rules.ontoggle = () => { if (rules.isConnected) this.exploreRules = rules.open; };
    rules.append(el('summary','','奖励与旅行规则'),
      el('div','qtip','按实际交付或胜利记录，手动标记不发奖。完成记录跨转保留。专属宠支线各领一只 1 级宠，主角满栏可补领。'),
      el('div','qtip',milestones.map(m => m.turn + '转 · ' + m.count + ' 条　' + m.label).join('\n')),
      el('div','qtip','足迹不计入支线数。全队旅行优惠自动生效，目的地必须去过。首次乘飞龙的要求不变，海底通行仍收 1000 石币。'));
    card.append(travel, rules);
    return card;
  }

  private edenEntry(list: HTMLElement, rows: Row[], cur: Row | null, c: Ctx, target: string) {
    list.append(el('div','qtip',target+'，需先完成成人仪式和伊甸寻根。'));
    const entry=rows.find(r=>r.q.id===(c.end(4)?'ld81':'e4'));
    if (!entry?.s.step) return;
    if (canGuide(entry.s)) list.append(this.stepCard(entry,entry.s.step,entry.s.kind,cur,true));
    else list.append(el('div','qtip',entry.s.step.text));
  }

  private renderExploration(list: HTMLDivElement, rows: Row[], cur: Row | null, c: Ctx) {
    const state = this.exploration;
    if (!state) { list.append(el('div','note','正在读取探索记录…')); return; }
    list.append(this.exploreCard(true));
    const nav = el('div', 'qbooknav qexplorepages');
    ['足迹','前期','2转','3转','4转','5转','6转'].forEach((label, i) => {
      const button = el('button','noskin',label);
      button.setAttribute('aria-pressed', String(this.explorePage === i));
      button.onclick = () => { this.explorePage = i; this.render(); this.list.scrollTop = 0; };
      nav.append(button);
    });
    list.append(nav);
    if (!this.explorePage) {
      list.append(el('div','qsec','足迹'));
      // 霍特雷敦助手只送完成 81 的人去伊尼机场。已在伊甸大陆时可以直接点城镇。
      const here=c.floor, inEden=here>=700&&here<=708 || here>=7000&&here<8000 || here>=60001&&here<=60008;
      const needEden=this.pure80&&!inEden&&!c.end(81)&&state.places.slice(7,12).some(p=>!p.done);
      for (const [i, place] of state.places.entries()) {
        if (i===7 && needEden) this.edenEntry(list,rows,cur,c,'前往伊甸园和四座城区');
        if (i === 12) list.append(el('div','qsec','泪之海 · 四处海底航点'),
          el('div','qtip','找老渔民领取鱼鳃草，下海前使用。先击败宫本蚊帐再前往守卫西侧、南部和洛林洞口。'));
        const row = el('div','qact qfootprint');
        row.append(el('span','qname',place.name), el('span','qreward ' + (place.done ? 'unlocked' : ''),
          place.done ? '已到访' : '未到访'));
        if (!place.done && !(needEden && i>=7 && i<12)) {
          const [floor,x,y] = place.dest;
          this.appendGuide(row, {text:place.name, where:{floor,x,y,who:place.name}}, false);
        }
        list.append(row);
      }
      return;
    }
    const group = state.quests.filter(q => q.turn === this.explorePage);
    list.append(el('div','qsec','推荐支线 · 已完成 ' + group.filter(q => q.done).length + '/' + group.length));
    for (const task of group) {
      let r = rows.find(v => v.q.id === task.id);
      if (task.id === 'lm200' && r?.s.kind === 'locked') {
        const rescue = rows.find(v => v.q.id === 'lm107');
        if (rescue && rescue.s.kind !== 'done') r = rescue;
      }
      const q = r?.q ?? QUESTS.find(v => v.id === task.id);
      if (!q) continue;
      if (r?.s.step && (r.s.kind === 'doing' || (!task.done && r.s.kind === 'todo'))) {
        list.append(this.stepCard(r, r.s.step, r.s.kind, cur));
        continue;
      }
      const card = el('div','qcard qexplore-item');
      card.append(el('div','qname',shortTitle(q.title)));
      this.appendExplorationReward(card, task.id);
      if (task.done) {
        const bird = task.id==='lr185' ? rows.find(v=>v.q.id==='lrBird') : undefined;
        const again = repeatDestination(task.id) ?? (bird?.s.kind==='doing' ? bird.s.step?.where : undefined);
        if (again) this.appendGuide(card,{text:again.who,where:again,talk:true},false);
      }
      if (!task.done) {
        if (r?.s.kind === 'locked' && r.s.step) card.append(el('div','qtip',r.s.step.text));
        else if (r?.historyAction === 'restore') {
          card.append(el('div','qtip','尚无首通凭据，可恢复追踪后再完成一次。'), this.historyButton(q.id,true));
        } else if (r?.s.kind === 'done' && onceOnly(q)) {
          card.append(el('div','qtip','尚无首通凭据。请先寄存或使用已持有的成品，再接一次任务。'));
        } else card.append(el('div','qtip','请按任务指引完成最终交付。'));
      }
      list.append(card);
    }
  }

  private orderList(card:HTMLDivElement) {
    const held=this.orders.held(), row=el('div','qrecipes');
    card.append(el('div','qtip',held.length
      ? '勾选队内委托书，按份合计。点「去抓」开启自动捉宠，到达后原地遇敌。每处抓够会停，交宠前再确认。'
      : '先到四村便利店购买宠物委托书。在队伙伴携带的也能合并。'));
    for (const {order,copies,selected} of held) {
      const button=el('button','noskin',(selected?'✓ ':'')+order.name.replace('宠物委托书','')+(copies>1?' ×'+copies:''));
      button.setAttribute('aria-pressed',String(selected));
      button.onclick=()=>{this.orders.toggle(order);this.render()};
      row.append(button);
    }
    if (this.orders.active) {
      const clear=el('button','noskin','清空勾选');
      clear.onclick=()=>{this.orders.clear();this.render()};
      row.append(clear);
    }
    card.append(row);
    const goals=this.orders.plan(this.currentFloor()), c=this.ctx();
    for(const {pet,need,have,zone} of goals) {
      const line=el('div','qact');
      const access=zone && orderAccess(c,zone.fl,pet.name)?.step;
      const status=have>=need?'已够':access?access.text:zone?zone.label+'（'+zone.x+','+zone.y+'）':'等级或转数不足';
      line.append(el('span','qname',pet.name+' '+have+'/'+need+' · '+status));
      if (access) this.appendGuide(line,{...access,talk:true},false);
      else if (zone) {
        const go=el('button','noskin','去抓');
        go.onclick=()=>{
          const target=this.orders.start(pet.no,this.currentFloor());
          if(!target) {this.render();return}
          this.toggle();
          this.onOrderCatch(target.pet,target.zone);
        };
        line.append(go);
      }
      card.append(line);
    }
    if (goals.length) card.append(el('div','qtip','只计原名、未升级、未转生、无装备的休息宠。原有定向名单和培养设置保留。'));
  }

  private explorationTask(id: string) {
    return this.exploration?.quests.find(q => q.id === (id === 'lm107' ? 'lm200' : id));
  }

  private appendExplorationReward(card: HTMLDivElement, id: string, pictured = false) {
    const task = this.explorationTask(id);
    if (!task) return;
    const line = el('div', 'qreward qexplore-gift ' + (task.done ? 'unlocked' : ''));
    const gift = pictured ? '保留四件信物' : task.gift;
    const icon = this.itemIcon(gift.split(/[（、，×]/)[0]);
    if (icon) line.append(icon);
    line.append(el('span',id==='lcollect' || id==='ltreasure'?'qgear-gift':'',gift));
    if (task.done) line.append(el('span','','已完成'));
    card.append(line);
  }

  private renderBook(list: HTMLDivElement, rows: Row[], cur: Row | null) {
    const nav = el('div', 'qbooknav');
    list.append(nav);
    const chapters = this.pure80 ? HANDBOOK[this.book]
      .filter(ch => !ch.quests?.length || ch.quests.some(id => !unavailablePureQuests.has(id)))
      .map(ch => ({ ...ch, ...ch.pure })).concat(pureChapters[this.book] ?? []) : HANDBOOK[this.book];
    const page = chapters[this.chapter];
    for (const name of page ? ['返回目录'] : Object.keys(HANDBOOK)) {
      const btn = el('button', 'noskin', name);
      btn.setAttribute('aria-pressed', String(this.book === name));
      btn.onclick = () => this.changePage(page ? this.book : name);
      nav.append(btn);
    }
    if (!page) {
      if (this.exploration) list.append(this.exploreCard());
      chapters.forEach(({ title }, i) => {
        const line = el('div', 'qcard qact');
        const btn = el('button', 'noskin', '查看');
        btn.onclick = () => this.changePage(this.book, i);
        line.append(el('span', 'qname', title), btn);
        list.append(line);
      });
      return;
    }
    nav.append(el('span', 'qname', page.title));
    list.append(el('div', 'qtext', page.guide));
    if (page.dex) {
      const links = el('div', 'qact qdexlinks');
      links.append(el('span', 'qplace', '打开图鉴'));
      for (const source of page.dex) {
        const btn = el('button', 'noskin', source);
        btn.onclick = () => this.onHandbookDex(source);
        links.append(btn);
      }
      list.append(links);
    }
    for (const where of page.places ?? []) {
      if (this.pure80 && where.who==='金属提炼师') {
        const c=this.ctx();
        if (!this.got) { list.append(el('div','note','正在读取任务进度…')); continue; }
        if (!c.end(4)||!c.end(81)) {
          this.edenEntry(list,rows,cur,c,'用光滑的石换矿');
          continue;
        }
      }
      const line = el('div', 'qact');
      line.append(el('span', 'qplace', where.who + '（' + where.x + ',' + where.y + '）'));
      this.appendGuide(line, { text: where.who, where, talk:true }, false);
      list.append(line);
    }
    if (page.checkin && this.got) list.append(this.checkinCard());
    if (!this.got && (page.quests || page.checkin)) list.append(el('div', 'note', '正在读取任务进度…'));
    for (const id of page.quests ?? []) {
      const r = rows.find(row => row.q.id === id);
      if (!r || (id === 'm170claim' && r.s.kind !== 'doing')) continue;
      const { kind, reward } = r.s;
      const trial = /^gear-\d+$/.test(id);
      // 挑战规则已在章节开头说明，卡片只保留进度和目标。
      const step = trial && r.s.step ? { ...r.s.step, tip: undefined } : r.s.step;
      if (!canGuide(r.s)) {
        const card = el('div', 'qcard ' + kind);
        card.append(el('div', 'qtitle', r.q.title), el('div', 'qtext', kind === 'done' ? '已完成 ' + (reward ?? '') :
          [trial ? '未解锁 · ' + r.q.level + '级' : '未解锁', step?.text, step?.where && this.floorName(step.where.floor) + '（' + step.where.x + ',' + step.where.y + '）'].filter(Boolean).join(' · ')));
        if (kind==='done') this.appendRepeat(card,id,step);
        list.append(card);
      } else list.append(this.stepCard(r, step, kind, cur, true));
    }
  }

  private appendRepeat(card:HTMLElement,id:string,step?:Step) {
    if (['gpara','l44','lf111','lf116','lb63','lj27','ld98','pure139'].includes(id) && step?.where) {
      const row=el('div','qact');
      row.append(el('span','qplace',step.text+' · '+step.where.who));
      if (this.tracked===id && id!=='lj27' && id!=='pure139') {
        const cancel=el('button','qtrackbtn noskin on','取消追踪');
        cancel.onclick=()=>this.track(null);
        row.append(cancel);
      }
      this.appendGuide(row,step,false,id);
      card.append(row);
      if (step.tip) card.append(el('div','qtip',step.tip));
      return;
    }
    const where=repeatDestination(id);
    if (!where || !this.explorationTask(id)?.done) return;
    const row=el('div','qact');
    row.append(el('span','qplace','再次挑战 · '+where.who));
    this.appendGuide(row,{text:where.who,where,talk:true},false);
    card.append(row);
  }

  private checkinCard() {
    const card = el('div', 'qcard qcheckin');
    const row = el('div', 'qact');
    const title = el('span', 'qname', this.daily ? '今日已签到' : '每日签到');
    row.append(title);
    if (!this.daily) {
      const where = at(1000, 110, 28, '每日签到员');
      title.append(el('span', 'qaddress', `萨姆吉尔村（${where.x},${where.y}）`));
      this.appendGuide(row, { text: '每日签到', where, talk:true }, false);
    }
    card.append(row);
    if (this.points != null) card.append(el('div', 'qtext', '当前积分 ' + this.points + ' · 可抽 ' + Math.floor(this.points / 20) + ' 次'));
    if (this.circuitGear) {
      const pending = circuitSets.map((name,i) => name + ((this.circuitGear >>> (10*i)) & 1023) + '件');
      card.append(el('div', 'qtext', '旧奖励待领 · ' + pending.join('、')));
    }
    return card;
  }

  // 只合并当前共用的步骤，任务图鉴和存档仍保留两条独立事件。
  private visibleRows(rows: Row[], currentId?: string | null) {
    const zoo = rows.find(r => r.q.id === 'ld82');
    if (zoo?.s.step?.subquest === 'ld83') rows = rows.filter(r => r.q.id !== 'ld83');
    const shared = rows.filter(r => ['ttrans', 'tpet', 'tpet2'].includes(r.q.id) &&
      r.s.kind === 'doing' && [32010, 32020, 32021].includes(r.s.step?.where?.floor ?? 0));
    if (shared.length < 2) return rows;
    const human = shared.find(r => r.q.id === 'ttrans');
    const first = human ?? shared[0];
    const step = first.s.step!;
    const title = human ? '【转生】人物与宠物转生（精灵王）' : '【转生】宠物一转、二转（精灵王）';
    const text = step.text.split('精灵王')[0] + '精灵王' + (human ? '，先转宠物，再转人物回村' : '，可连续转宠');
    const tip = ['本转喂满后全队通用，不用携带玛蕾菲雅。先下骑，选主人和宠物，逐只确认。', human?.s.step?.tip].filter(Boolean).join(' ');
    const subquest = shared.find(r => r !== first && r.q.id === currentId)?.q.id;
    const merged = { ...first, q: { ...first.q, title }, s: { ...first.s, step: { ...step, text, tip, subquest } } };
    return rows.filter(r => r === first || !shared.includes(r)).map(r => r === first ? merged : r);
  }

  private appendMainStep(item: HTMLElement, { s }: Pick<Row, 's'>, showTip = true) {
    const step = s.step;
    if (!step || s.kind === 'done') return;
    const w = step.where;
    const objective = !w ? step.text : step.text.replace(/^下[^，]+，打赢\s*\d+\s*楼的(.+守护兽)$/, '击败$1')
      .replace(/^(带四件信物，)?通过漆黑洞窟 10 楼守护兽$/, '击败漆黑的守护兽');
    item.append(el('div', 'qtext', objective));
    if (w) {
      const map = this.floorName(w.floor).replace(/[０-９]+/g, n => n.normalize('NFKC'));
      const who = w.who.split('（')[0];
      const place = who && objective.includes(who) ? map : placeText(map, w.who);
      item.append(el('div', 'qdestination', place + '（' + w.x + ',' + w.y + '）'));
    }
    if (showTip && step.tip) item.append(el('div', 'qtip', step.tip));
  }

  private renderBody(list: HTMLDivElement, detail = el('div')) {
    const c = this.ctx();
    if (this.exploreBits) this.exploration = explorationState(this.exploreBits, c.trans ?? 0, c.level, this.hiddenQuests);
    const all = this.got ? this.rows(c) : [];
    this.updateTracker(c, all);
    for (const row of all) {
      if (row.s.kind === 'doing' || row.s.kind === 'todo') row.prep = preparation(row.q.id, c);
    }
    const selectedTrack = this.followed(all);
    if (this.book === '探索奖励') return this.renderExploration(list, all, selectedTrack ?? null, c);
    if (this.book && !this.got) return this.renderBook(list, all, selectedTrack ?? null);
    if (!this.got) { list.append(el('div', 'note', '正在读取任务进度…')); return; }
    const sec = (title: string) => { const h = el('div', 'qsec', title); list.append(h); return h; };
    const plan = rebirthRoute(c);
    const groups = new Map<string, Row[]>();
    const ids = new Set(plan.steps.map(s => s.id));
    for (const id of ['tmaley', 'tpet', 'tpet2']) ids.add(id);
    const byId = new Map(all.map(r => [r.q.id, r]));
    for (const id of ids) {
      const task = byId.get(id);
      if (!task) continue;
      const name = id in scoreEvents ? '转生计分任务'
        : ['tearth', 'tfire', 'twind', 'twater'].includes(id) ? '四大精灵'
        : ['lb63', 'lbJade', 'l136'].includes(id) ? '转生准备'
        : ['tmaley', 'tpet', 'tpet2'].includes(id) ? '宠物转生'
        : id === 'ttrans' ? '人物转生' : '六转任务';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name)!.push(task);
    }
    const tracked = selectedTrack && canFollow(selectedTrack) ? selectedTrack.q.id : null;
    const main = tracked && ids.has(tracked) ? this.current(all, c) : this.routeTarget(all, c);
    // 浏览详情不改变小地图追踪。只为当前选项创建右栏，避免整表加载图片。
    const choices = new Map<string, { button: HTMLButtonElement; show: () => void }>();
    const entry = (id: string, title: string, state: string, show: () => void) => {
      const b = el('button', 'noskin qentry');
      b.append(el('span', '', title), el('span', 'qstate', state));
      b.onclick = () => {
        this.selected = id;
        if (this.book) this.changePage('');
        else this.render();
        this.detail.scrollTop = 0;
      };
      b.value = id;
      choices.set(id, { button: b, show });
      return b;
    };
    const repeat = (r: Row) => REPEATABLE.has(r.q.id);
    const cleared = (r: Row) => repeat(r) && this.explorationTask(r.q.id)?.done;
    const taskTitle = (q: QuestDef) => q.id === 'tmaley' ? '领玛蕾菲雅 · 强化版黑蛙王' : shortTitle(q.title).replace(/^【转生】/, '');
    const taskEntry = (r: Row, group: string, pick: boolean) => {
      const { q, s } = r;
      const title = taskTitle(q);
      const tracking = tracked === q.id;
      let state = tracking ? '追踪中' : q.id === 'm170claim' ? '待领取' : '';
      let tone = '';
      if (group === '可接') {
        const completed = cleared(r);
        const active = s.kind === 'doing' && !completed && q.id !== 'm170claim';
        const ready = q.id === 'ldance' && !((c.sidequest ?? 0) & 8);
        const progress = active ? (ready ? '可交付' : '已接') : '';
        state = [state, progress, pick && '推荐', completed && '已完成', repeat(r) && '可重复'].filter(Boolean).join(' · ');
        tone = active ? 'qactive' : pick ? 'qpick' : repeat(r) ? 'qrepeat' : '';
      } else if (!state && groups.has(group)) {
        state = { doing:'进行中', todo:'可接', done:'已完成', locked:'未解锁' }[s.kind];
      }
      const b = entry(q.id, title, state, () => {
        detail.append(el('div', 'qcaption', title));
        this.taskDetail(detail, r, c, tracked);
      });
      b.classList.add(s.kind);
      if (tracking) b.classList.add('qtracked');
      if (tone) b.classList.add(tone);
      b.title = q.title;
      return b;
    };
    const query = this.search?.value.trim().toLowerCase();
    const filtering = !!(query || this.filter);
    const counts: Record<string, number> = { '':0, todo:0, doing:0, done:0, locked:0 };
    const location = (r: Row) => {
      const saved = (regions as Record<string, string[]>)[r.q.id];
      if (saved) return saved;
      const tag = r.q.title.match(/^【([^】]+)】/)?.[1];
      const where = r.s.step?.where;
      const place = where ? this.floorName(where.floor) : '';
      return [tag || '其他地区', place || '跨地区任务'];
    };
    let total = 0, complete = 0;
    const matches = (r: Row) => {
      total++;
      if (r.s.kind === 'done') complete++;
      if (query && ![r.q.title, taskTitle(r.q), ...location(r), r.s.step?.where?.who].join(' ').toLowerCase().includes(query)) return false;
      counts['']++;
      counts[r.s.kind]++;
      return !this.filter || this.filter === r.s.kind;
    };
    if (!filtering) {
      if (!this.regional) sec('主线');
      const currentTitle = shortTitle(main.title).replace(/^【转生】/, '');
      const shortcut = entry('@main', currentTitle, '当前', () => {
        detail.append(el('div', 'qcaption', currentTitle));
        const current = byId.get(main.qid ?? '');
        const card = this.stepCard(null, main.step, undefined, selectedTrack, true, true, main.qid);
        if (current?.collection) card.append(el('div', 'qtip', current.collection));
        if (current) this.appendGoods(card, current);
        detail.append(card);
      });
      if (!this.regional) list.append(shortcut);
    }
    const tree = new Map<string, Map<string, Row[]>>();
    const section = (name: string, tasks: Row[], expanded: boolean, done?: number, picks: Row[] = []) => {
      tasks = tasks.filter(matches);
      if (!tasks.length) return;
      if (this.regional) {
        for (const task of tasks) {
          const [island, village] = location(task);
          if (!tree.has(island)) tree.set(island, new Map());
          const places = tree.get(island)!;
          if (!places.has(village)) places.set(village, []);
          places.get(village)!.push(task);
          taskEntry(task, name, picks.includes(task));
        }
        return;
      }
      const group = el('details', 'qarea');
      const summary = el('summary', '', name === '可接' && this.filter === 'doing' ? '进行中' : name);
      const count = filtering || done == null ? String(tasks.length) : done + '/' + tasks.length;
      summary.append(el('span', !filtering && done === tasks.length ? 'qcount held' : 'qcount', count));
      group.append(summary);
      group.open = filtering || (this.areaOpen.get(name) ?? (expanded || tasks.some(r => r.q.id === tracked || r.q.id === this.selected)));
      if (!filtering) group.ontoggle = () => { if (group.isConnected) this.areaOpen.set(name, group.open); };
      for (const task of tasks) group.append(taskEntry(task, name, picks.includes(task)));
      list.append(group);
    };
    for (const [name, tasks] of groups) {
      const done = tasks.filter(r => r.s.kind === 'done').length;
      section(name, tasks, tasks.length <= 4 && tasks.some(r => r.q.id === (main.qid ?? plan.current.id)), done);
    }
    const rows = this.visibleRows(all.filter(r => !ids.has(r.q.id)), tracked);
    if (!filtering && !this.regional) sec('支线');
    const doing = rows.filter(r => r.s.kind === 'doing');
    const ok = rows.filter(r => r.s.kind === 'todo');
    // 补领按钮不算独立任务。缺脚本或超出等级上限的旧线索单独注明。
    const locked = rows.filter(r => r.s.kind === 'locked' && r.q.id !== 'm170claim');
    const done = rows.filter(r => r.s.kind === 'done');
    const byLv = (a: Row, b: Row) => suggestLv(a.q) - suggestLv(b.q);
    // 已接和待补领在前，最多推荐四条未首通剧情，其余可重复任务排在末尾。
    const turn = c.trans ?? 0;
    const recommended = ok.filter(r => {
      if (routine(r.q.id)) return false;
      const task = this.explorationTask(r.q.id);
      return task && !task.done && task.turn >= 2 && turn >= task.turn;
    }).sort((a,b) => this.explorationTask(b.q.id)!.turn - this.explorationTask(a.q.id)!.turn).slice(0,4);
    const active = doing.filter(r => !routine(r.q.id) && !cleared(r));
    const available = ok.filter(r => !recommended.includes(r));
    const regular = available.filter(r => !repeat(r));
    const reps = [...doing.filter(r => !active.includes(r)), ...available.filter(repeat)];
    section('可接', [...active.sort(byLv), ...recommended, ...regular.sort(byLv), ...reps], true, undefined, recommended);
    section('未解锁', locked.sort(byLv), false);
    section('已完成', done, false);
    if (this.regional) {
      const branch = (name: string, key: string, tasks: Row[], island: boolean) => {
        const group = el('details', island ? 'qisland' : 'qvillage');
        const summary = el('summary','',name);
        const done = tasks.filter(r => r.s.kind === 'done').length;
        summary.append(el('span','qcount',done + '/' + tasks.length));
        group.append(summary);
        group.dataset.place = name;
        group.open = filtering || (this.regionOpen.get(key) ?? (!island || name === '萨伊那斯' || tasks.some(r => r.q.id === (this.selected || main.qid))));
        if (!filtering) group.ontoggle = () => { if (group.isConnected) this.regionOpen.set(key,group.open); };
        return group;
      };
      for (const [name, places] of tree) {
        const island = branch(name,name,[...places.values()].flat(),true);
        for (const [place, tasks] of places) {
          const village = branch(place,name + '/' + place,tasks,false);
          for (const task of tasks) village.append(choices.get(task.q.id)!.button);
          island.append(village);
        }
        list.append(island);
      }
    }
    if (this.progress) {
      const meter = el('progress');
      meter.max = total || 1; meter.value = complete;
      this.progress.replaceChildren('探索进度 ' + complete + '/' + total,meter);
      this.footer.textContent = tracked ? '追踪中 · ' + (byId.get(tracked)?.q.title ?? main.title) : '跟随主线 · ' + main.title;
    }
    for (const button of this.filterButtons ?? []) {
      button.setAttribute('aria-pressed', String(this.filter === button.value));
      button.dataset.count = String(counts[button.value]);
    }
    if (!choices.size) list.append(el('div', 'qtip', '没有符合条件的任务'));
    if (this.book) {
      detail.append(el('div','qcaption','玩家手册'));
      return this.renderBook(detail,all,byId.get(tracked ?? '') ?? null);
    }
    if (!choices.size) return;
    const selected = choices.get(this.selected) ?? choices.values().next().value!;
    selected.button.classList.add('chosen');
    selected.button.setAttribute('aria-current', 'true');
    selected.show();
    if (this.progress) {
      const primary = selected.button.value === '@main';
      const row = byId.get(primary ? main.qid ?? '' : selected.button.value);
      if (primary && this.regional && row) {
        const current = choices.get(row.q.id)?.button;
        current?.classList.add('chosen');
        current?.setAttribute('aria-current','true');
      }
      const caption = detail.querySelector('.qcaption')!;
      const path = row ? location(row).join('  ›  ') : '主线指引';
      const trail = el('div','qtrail','尼斯大陆  ›  ' + path);
      const locate = el('button','noskin qlocate','定位目录 ↗');
      locate.onclick = () => {
        const target = Array.from(this.list.querySelectorAll<HTMLButtonElement>('.qentry')).find(b=>b.value === row?.q.id);
        if (!target) { this.list.scrollTop = 0; return; }
        for (let p = target.parentElement; p && p !== this.list; p = p.parentElement)
          if (p instanceof HTMLDetailsElement) p.open = true;
        const village = target.closest('.qvillage');
        const anchor = village && target.getBoundingClientRect().bottom - village.getBoundingClientRect().top < this.list.clientHeight
          ? village : target;
        this.list.scrollTop += anchor.getBoundingClientRect().top - this.list.getBoundingClientRect().top - 4;
      };
      trail.append(locate);
      caption.before(trail);
      const kind = row?.s.kind;
      const state = kind ? {todo:'可接取',doing:'进行中',locked:'未解锁',done:'已完成'}[kind] : '';
      caption.prepend(el('small','',(primary ? '主线指引' : ids.has(row?.q.id ?? '') ? '转生路线' : '支线 / 委托') + '　' + state));
      const where = (primary ? main.step : row?.s.step)?.where;
      const meta = el('div','qmeta');
      if (primary && row) this.appendLevels(meta,row.q);
      const levels = detail.querySelector('.qtitle');
      if (levels) meta.append(levels);
      if (where) meta.append(el('span','','目标　' + where.who));
      if (row && kind === 'todo') meta.append(el('span','','当前等级　' + c.level));
      caption.after(meta);
      const gift = detail.querySelector('.qreward, .qgoods.prize');
      if (gift) gift.before(el('div','qtopic qhint','任务奖励'));
      const objective = detail.querySelector('.qtext');
      if (objective) objective.before(el('div','qtopic',kind === 'locked' ? '领取条件' : kind === 'done' ? '完成记录' : '任务目标'));
      if (primary && (c.trans ?? 0) < 6) {
        detail.append(el('div','qtopic','主线进度 · 转生计分 ' + plan.score));
        for (const [index,step] of plan.steps.entries()) {
          const task = byId.get(step.id);
          if (!task) continue;
          const line = el('button','noskin qroute',step.label || taskTitle(task.q));
          line.append(el('span','',step.done ? '✓ 已完成' : index === plan.next ? '当前' : '查看'));
          line.onclick = () => choices.get(step.id)?.button.click();
          detail.append(line);
        }
      }
    }
  }

  private taskDetail(detail: HTMLElement, r: Row, c: Ctx, tracked: string | null) {
    const { q, s } = r;
    const item = el('div', 'qcard ' + s.kind);
    detail.append(item);
    const gen = q.id === 'tmaley' ? 1 : q.id === 'tpet2' ? 2 : 0;
    if (gen && c.end(gen === 1 ? 70 : 180)) {
      const { summary, fed, ready } = maleyProgress(c.maley,gen);
      item.append(el('div','qtext',summary + ' · 灵力 ' + fed + '/80'));
      if (ready > 0) {
        const controls = el('div','qact');
        for (const batch of [false,true]) {
          const button = el('button','qtrackbtn noskin',batch ? '批量喂养（'+ready+'）' : '喂一次');
          button.onclick = () => this.onMaleyFeed?.(gen,batch);
          controls.append(button);
        }
        item.append(controls);
      }
    }
    if (s.kind === 'locked' && !canGuide(s)) {
      const levels = el('div', 'qtitle');
      this.appendLevels(levels, q);
      item.append(levels);
      item.append(el('div', 'qtext', s.step?.text ?? '未解锁'));
    } else if (s.kind === 'done') {
      item.append(el('div', 'qtext', s.reward === '' ? '已手动标记做过' : '已完成'));
      if (s.reward) this.appendPrize(item, s.reward);
      if (s.reward === '' && r.historyAction === 'restore') item.append(this.historyButton(q.id, true));
      this.appendReward(item, r);
      this.appendRepeat(item, q.id, s.step);
    } else {
      const on = tracked === q.id || (!!tracked && s.step?.subquest === tracked);
      item.append(this.stepCard(r, s.step, s.kind, on ? r : null, false, true));
    }
  }

  private itemIcon(name: string, no = itemIcons[name.trim()]) {
    if (typeof no !== 'number') return null;
    const img = el('img');
    img.alt = '';
    img.title = name;
    img.onerror = () => { img.hidden = true; };
    img.src = '/api/gra/' + no + '.png' + HD_QUERY;
    return img;
  }

  private appendPrize(card: HTMLElement, text: string) {
    const line = el('div', 'qgoods prize');
    line.append(el('span', 'qgoods-label', '奖励'));
    const name = text.split(/[（、，×]/)[0].trim();
    const icon = this.itemIcon(name);
    if (icon) line.append(icon);
    line.append(el('span', '', text));
    card.append(line);
  }

  // 复用准备清单中的原始数量，不从 UI 反推任务是否达成。
  private appendGoods(card: HTMLElement, r: Row) {
    const id = r.q.id;
    const prep = r.prep ?? '';
    const goods = el('div', 'qgoods');
    const grid = el('div', 'qmaterials');
    const add = (name: string, have: number, need: number, label = name) => {
      const cell = el('div', 'qmaterial');
      const icon = this.itemIcon(name);
      if (icon) cell.append(icon);
      cell.append(el('span', '', label), el('span', have >= need ? 'held' : 'missing', have + '/' + need));
      grid.append(cell);
    };
    if (id === 'm53') {
      const c = this.ctx();
      const names = Object.values(spirits);
      const held = names.map(name => c.has(name) || (name === spirits.twind && c.has('风的锁[风]')));
      names.forEach((name,i) => add(name, Number(held[i]), 1, name.slice(-2,-1)));
      if (held.includes(false)) card.append(el('div', 'qtip', '可凭本转四精灵完成记录换弓'));
    } else if (prep) {
      const parts = prep.split('、').map(part => /^(.+?) (\d+)\/(\d+)$/.exec(part));
      if (parts.every(m => m && !/[或任选，：\n]/.test(m[1]) && itemIcons[m[1].trim()])) {
        for (const m of parts) add(m![1], Number(m![2]), Number(m![3]));
      } else {
        // 可选、分支、交宠等条件保留原意，不拆成必交清单。
        card.append(el('div', 'qtip', prep));
      }
    }
    if (grid.children.length) {
      goods.append(el('span', 'qgoods-label', id === 'm53' ? '信物' : '准备'), grid);
      card.append(goods);
    }
    const prize = r.s.reward || spirits[id] || (id === 'm53' ? '精灵王之弓、魅力 +1' : '');
    if (prize) this.appendPrize(card, prize);
  }

  private historyButton(id: string, undo: boolean) {
    const b = el('button', 'noskin qhistory', undo ? '撤銷' : '做過了');
    b.title = undo ? '恢复任务显示' : '只在本机记为已完成，可在已完成中撤销，不发奖励';
    b.onclick = () => {
      this.history.forPlayer(this.status.player.name ?? '').set(id, undo ? undefined : '');
      if (undo && id === 'rion') { rionSet(this.ctx(), '0'); rionGone = -1; }
      if (!undo && this.tracked === id) this.track(null);
      else this.render();
    };
    return b;
  }

  private appendReward(d: HTMLDivElement, row: Row, pictured = false) {
    const id = row.q.id;
    this.appendExplorationReward(d, id, pictured);
    const hint = questReward(id, this.status.player.transmigration ?? 0, this.habitats, row.s.kind !== 'done');
    if (!hint) return '';
    d.append(el('div', 'qreward ' + hint.style, hint.label));
    return hint.detail;
  }

  private appendLevels(title: HTMLElement, q: QuestDef) {
    const lv = suggestLv(q);
    const label = LV[q.id]?.avg ? '沿途平均' : '参考';
    title.append(el('span', 'qlv' + ((this.status.player.level ?? 1) < lv ? ' warn' : ''), `${label} ${lv} 级`));
    let boss = bossLevels[q.id];
    if (q.id === 'tjob') {
      const c = this.ctx();
      boss = jobBoss(JOB_GUILDS.find(g => c.now(g.event) && !c.end(g.event))?.event ?? 0);
    }
    if (boss) title.append(el('span', 'qlv', `Boss 最高 ${boss} 级`));
  }

  private areaOpen = new Map<string, boolean>();
  private tipOpen = new Set<string>();
  private stepCard(r: Row | null, step?: Step, kind?: Kind, cur?: Row | null, showTip = false, journal = false, guideId?: string) {
    const d = el('div', 'qcard');
    const on = !!cur && cur.q.id === (r?.q.id ?? guideId);
    if (r) {
      const t = el('div', 'qtitle');
      if (!journal && kind) t.append(el('span', 'qkind ' + kind, r.q.id === 'm170claim' ? '待领取' : kind === 'doing' ? '进行中' : '可接'));
      if (!journal) t.append(el('span', 'qname', shortTitle(r.q.title)));
      if (r.q.id !== 'm170claim') this.appendLevels(t, r.q);
      if (step?.subquest === 'ld83') t.append(el('span', 'qlv', `Boss 最高 ${bossLevels.ld83} 级`));
      if (r.historyAction === 'mark') t.append(this.historyButton(r.q.id, false));
      t.title = r.q.title;
      d.append(t);
      if (cur?.q.id === r.q.id) d.classList.add('cur');
    }
    if (step) {
      if (journal && !step.weapons?.length) this.appendMainStep(d, { s: { kind: 'doing', step } }, false);
      else d.append(el('div', 'qtext', step.text));
      if (r?.collection) d.append(el('div', 'qtip', r.collection));
      if (r?.q.id.startsWith('activity-pet-') && this.ordersUnlocked()) {
        const orders=el('button','noskin','合并捕捉');
        orders.onclick=()=>{this.orderOpen=true;this.changePage('探索奖励');this.list.scrollTop=0};
        d.append(orders);
      }
      if (r?.q.id === 'm35repeat' && kind!=='locked') {
        const c=this.ctx(),second=c.has('火难的戒指');
        const missing=(second?[293,292]:[291,294]).filter(id=>!c.pets.some(p=>p.petId===id || (id===292 && p.petId===558)));
        for (const [id,zone] of orderZones(missing,c.level,c.trans??0,c.floor)) {
          if (!zone) continue;
          const name=id===291?'火鸡':id===294?'奇宝':id===292?'克克洛斯':'霍尔克';
          const go=el('button','noskin','找'+name+' · '+zone.label);
          go.onclick=()=>this.onGuide(zone.fl,zone.x,zone.y,zone.label+'（'+name+'）');
          d.append(go);
        }
      }
      if (r?.q.id === 'gwood' && kind === 'doing') {
        const line = el('label','qwood','原地遇敌打到 ');
        const target = el('select');
        for (let n=14; n>0; n--) {
          const opt = el('option','',n+' 根 · '+woodReward(n));
          opt.value = String(n); opt.selected = n === (this.woodGoal ?? 14);
          target.append(opt);
        }
        target.onchange = () => { this.woodGoal = Number(target.value); this.woodStoppedFor = undefined; this.render(); };
        line.append(target);
        d.append(line,el('div','qtip','可以提前交，只能结算一次。'));
      }
      if (step.weapons?.length) {
        if ((step.weaponCopies??1)>1) d.append(el('div','qtip','自由加工建议用量，产物随机'));
        const list=el('div','qweapon-materials');
        const rows=step.weapons.map(name=>{
          const row=el('div'), materials=el('span','','读取材料…');
          row.append(el('b','',name),materials);
          list.append(row);
          return {name,row,materials};
        });
        d.append(list);
        craftBook().then(book=>{
          for (const {name,row,materials} of rows) {
            const use=weaponMaterials(book,QUEST_ITEM_IDS[name],step.weaponCopies);
            if (!use) { materials.textContent='暂无材料记录'; continue; }
            const icon=this.itemIcon(name,use.gfx);
            if (icon) row.prepend(icon);
            materials.replaceChildren(...use.materials.map(text=>el('span','',text)));
          }
        }).catch(()=>{ for (const {materials} of rows) materials.textContent='材料读取失败，请重试'; });
      }
      if (r?.q.id === 'tjob' && kind === 'todo') {
        const c = this.ctx();
        for (const { name, event, mentor, where } of JOB_GUILDS) {
          const open = c.end(event);
          const w = open ? mentor : where;
          const key = 'tjob:' + w.floor;
          const active = on && this.trackedId === key;
          const row = el('div', 'qact');
          const track = el('button', 'qtrackbtn noskin' + (active ? ' on' : ''), active ? '取消追踪' : '追踪');
          track.setAttribute('aria-pressed', String(active));
          track.onclick = () => this.track(active ? null : key);
          const go = el('button', 'noskin', '前往');
          go.title = '前往' + name + '公会找' + w.who;
          go.onclick = () => {
            this.track(key);
            this.onGuide(w.floor, w.x, w.y, w.who + '（' + name + '公会）', r.q.id);
          };
          const boss = jobBoss(event);
          const trial = boss ? ` · Boss ${boss} 级 · ` : ' · 试炼 · ';
          row.append(el('span', 'qplace', name + (open ? ' · 已解锁 · ' : trial) + w.who), track, go);
          d.append(row);
        }
        return d;
      }
      const tokens = journal && r?.q.id === 'm53';
      const reward = r ? this.appendReward(d, r, tokens) : '';
      if (journal && r && !step.weapons?.length) this.appendGoods(d, r);
      const prep = !journal && !step.weapons?.length && r?.prep ? '任务准备　' + r.prep : '';
      const visible = kind === 'doing' || r?.q.id === 'e15' || r?.q.id === 'm35';
      if (prep && visible) d.append(el('div', 'qtip', prep));
      const tip = [visible ? '' : prep, step.where && !journal ? '' : step.tip, reward].filter(Boolean).join('\n');
      const row = el('div', 'qact');
      if (journal) row.classList.add('qjournal-actions');
      if (!journal && r && step.where) {
        const { floor, who, x, y } = step.where;
        const map = this.floorName(floor);
        const target = placeText(map, who);
        const pos = r?.q.id.startsWith('gear-') || r?.q.id.startsWith('activity-') ? '（' + x + ',' + y + '）' : '';
        row.append(el('span', 'qplace', target + pos));
      } else if (!journal) row.append(el('span', 'qplace'));
      const id = r?.q.id ?? guideId ?? '';
      const open = journal ? !this.tipOpen.has(id) : showTip || on || this.tipOpen.has(id);
      if (tip && (journal || (!showTip && !on))) {
        const tb = el('button', 'qtipbtn noskin', open ? '收起' : '提示');
        tb.onclick = () => { if (this.tipOpen.has(id)) this.tipOpen.delete(id); else this.tipOpen.add(id); this.render(); };
        row.append(tb);
      }
      if (r || (journal && guideId)) {
        const b = el('button', 'qtrackbtn noskin' + (on ? ' on' : ''), on ? '取消追踪' : '追踪');
        b.setAttribute('aria-pressed', String(on)); b.title = on ? '取消追踪' : '追踪：小地图下面一直显示这个任务的下一步，小地图上闪目标';
        b.onclick = () => this.track(on ? null : id);
        row.append(b);
      }
      this.appendGuide(row, step, false, id, !r && showTip && !on);
      if (step.alternate) {
        const alt = el('button','noskin',step.alternate.who);
        const w = step.alternate;
        // 练级没有任务编号，备选的老渔民仍须对话。
        alt.onclick = () => this.onGuide(w.floor,w.x,w.y,w.who,id,true);
        row.append(alt);
      }
      d.append(row);
      if (tip && open) {
        if (journal) d.append(el('div','qtopic qhint','任务提示'));
        d.append(el('div', 'qtip', tip));
      }
    }
    return d;
  }

}

const normPlace = (x: string) => x.replace(/\s/g, '').replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0) - 0xfee0));

/** 地点 · 人：去掉人名后面重复的「（地名）」，人名里已经带地名就只写人名（「漆黑的洞窟 地下4楼 · 漆黑的洞窟地下 4 楼」这种） */
function placeText(place: string, who: string): string {
  const w = who.replace(/（[^（）]*）$/, '').trim() || who;
  const P = normPlace(place), W = normPlace(w);
  if (W === P || P.includes(W)) return place;
  if (W.includes(P)) return w;
  return `${place} · ${w}`;
}

/** 面板上显示的短标题：去掉「（166、192～195 号）」这类事件号、开头跟分组重复的【岛名】（完整标题放鼠标提示里） */
const ISLAND_TAGS = new Set(['吉鲁岛', '萨伊那斯', '加鲁卡', '伊甸', '伊甸大陆', '波拉岛', '泪之海', '魔域']);
function shortTitle(t: string): string {
  return t.replace(/（能反复做）|，能反复做/g, '').replace(/^【([^】]+)】/, (m, k) => (ISLAND_TAGS.has(k) ? '' : m)).replace(/（[^（）]*\d+[^（）]*号[^（）]*）/g, '').trim();
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
