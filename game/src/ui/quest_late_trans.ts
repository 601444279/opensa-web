import { maleyProgress } from './maley.ts';
import { starterTurns } from './rebirth_route.ts';
import { phoenixSpots } from '../world/phoenix.ts';
import { itemNeed, unequipForDelivery } from './quest_item_need.ts';
// 任务面板（按 Q）后期部分：就职、人物转生 1~5 转及它的前置事件（四大精灵）、宠物转生，以及 50~140 级去哪练。
// 内容照仓库根目录 后期事件攻略-就职转生练级.md 整理，那份文档写了每条数据的出处，这里只在关键处注明。
// 数据全部来自服务端运行数据（upstream/_run/gmsv/data，GBK）和编出来的服务端源码（upstream/_build_mac_0102/work/server/gmsv）：
//   - 事件条件、给收道具、事件旗标：data/npc/** 的事件文件（EventNo / EVENT / EndSetFlg、NEWWARPMAN 的 FREE / Event_Now / Event_End）
//   - NPC 站的格子：data/npc/** 的 .create（floorid + borncorner / borncenter）
//   - 转生条件：npc/npc_transmigration.c 的 NPC_TransmigrationCheck（80 级、旗标 39/40/42/46、守护兽 693~696）、
//     每转分别检查领取记录和本转喂养进度。
//   - 练级点的怪等级：data/encount.txt → group1.txt → enemy1.txt（要带道具才出的组不算、1 级“宝宝”不算），同 tools/quest_levels.mjs 的算法
// 接线（quest.ts 里把 LATE_TRANS_QUESTS 并进 QUESTS、guides() 50 级起改用 lateGuides）由主会话做。
// Ctx 比 quest.ts 多三个可选字段：trans（人物转数，status.player.transmigration）、prof（职业 1 白狼勇士 2 暗灵法师 3 追猎者，status.prof.cls）、
// pets[].trans（宠物转数，status.pets[].transmigration）。没接上时按 0 算，不会报错。

interface Where { floor: number; x: number; y: number; who: string }
interface Step { requires?: string; useFeather?:boolean; alternate?: Where; text: string; where?: Where; tip?: string; /** 练级点的短名（“先在村外练到 10 级”） */ place?: string }
type Kind = 'doing' | 'todo' | 'done' | 'locked';
interface QState { kind: Kind; step?: Step; reward?: string }
interface Ctx { movingSpot?: (name:string) => Where; pure80?: boolean; scout?:boolean; gfx?:number; sideSpots?: number[]; palace?: number; palaceCount?: (id: number) => number; maley?: number[]; inParty?: boolean;
  bagFree?: number;
  partyLeader?: string;
  equipped?: (name:string) => boolean;
  angelDone?: boolean;
  phoenixIndex?: number;
  birdPaid?: boolean;
  end: (n: number) => boolean; now: (n: number) => boolean; has: (name: string) => boolean; count: (name: string) => number;
  carriedPets?: Ctx['pets']; ownPets?: Ctx['pets']; pets: { holder?: string; petId?: number; name: string; shown: string; level: number; trans?: number }[]; memo: (name: string) => string[];
  level: number; floor: number; x: number; y: number; hp: number; maxHp: number; learnride: number; gold: number; name: string;
  companion: { name: string; joined: boolean; floor: number; x: number; y: number } | null; seen: (who: string) => boolean;
  compHas: (name: string) => string;
  /** 人物转了几次（0~5） */
  trans?: number;
  /** 职业：0 没有，1 白狼勇士，2 暗灵法师，3 追猎者（服务端 PROFESSION:n，sa70/class/war2、mag2、arch2） */
  prof?: number;
}
interface QuestDef { id: string; title: string; level: number; state: (c: Ctx) => QState }

const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });
function cultivate(c: Ctx, gen: number): QState {
  const { collected, ready, fed } = maleyProgress(c.maley, gen);
  const grandma = at(2000,49,47,'愿藏的祖母');
  const second = gen === 2;
  const i = collected.findIndex(n => n < 20);
  const tip = '每场打赢目标必得一份，满20自动停刷。' + (second ? '红岩石可返回矿区，水晶直接喂。' : '项链放主角背包，灵石可一起交祖母镶嵌。');
  if (!second && ready + fed < 80 && !c.has('项链')) return { kind:'doing', step:{ text:'向祖母补领项链，放在主角背包', where:grandma } };
  if (i >= 0) {
    const color = '绿蓝红黄'[i];
    const where = second
      ? at(30022+i,[31,23,25,25][i],25,color+'水晶矿')
      : at([21001,21201,30001,11201][i],[45,58,25,41][i],[36,58,25,46][i],['琉璃','碧青','深红','玄黄'][i]+'洞窟一楼');
    return { kind:'doing', step:{ text:second ? '击败'+color+'水晶矿（'+collected[i]+'/20）' : '击败'+'地水火风'[i]+'灵兽收集'+'地水火风'[i]+'灵石（'+collected[i]+'/20）', where, tip } };
  }
  if (!second && ready+fed < 80) return { kind:'doing', step:{ text:'带项链找祖母批量镶嵌灵石', where:grandma } };
  if (![...(c.carriedPets ?? []), ...c.pets].some(p => p.petId === (second ? 401 : 718)))
    return { kind:'doing', step:{ text:'带上'+gen+'代玛蕾菲雅，遗失可补领', where:second?at(31201,41,6,'老学者'):grandma } };
  return { kind:'doing', step:{ text:'打开任务面板，在对应任务中喂养'+gen+'代玛蕾菲雅（'+fed+'/80）', tip:'每份升一级，79级后最后两份补满灵力。' } };
}

export const JOB_GUILDS = [
  { name: '白狼勇士', event: 145, mentor: at(8216, 26, 26, '吉可因'), where: at(8216, 28, 23, '拉斐尔') },
  { name: '追猎者', event: 147, mentor: at(8217, 21, 18, '可叶'), where: at(8217, 17, 14, '奈尔秋') },
  { name: '暗灵法师', event: 146, mentor: at(8218, 13, 25, '希尔'), where: at(8218, 17, 21, '萨哈克') },
];
const inF = (c: Ctx, lo: number, hi: number) => c.floor >= lo && c.floor <= hi;

const T = '【转生】';
const ADULT: QState = { kind: 'locked', step: { requires:'e4', text: '先做完成人仪式（4 号）', tip: '人物转生后要重做成人仪式，宠物转生资格保留' } };

// ---- 漆黑的洞窟（giiru/event/sikkoku/sikkoku.create、300/sb_sikkoku.create）----
// 入口吉鲁岛 300(108,225) 守门人２：FREE:LV>79&ENDEV=39&ENDEV=40&ENDEV=42&ENDEV=46（genout/wpm_300_108_225）
// 地下 10 楼 漆黑的守护兽（110 级 + 4 只 100 级）打赢才到 11 楼；地下 20 楼 帖拉所伊朵（120 级 + 9 只 100~105 级）打赢才进精灵王那间 32021
// 护士：地下 7 楼 (27,54)、地下 14 楼 (51,11)
function toSpiritKing(c: Ctx, why: string): Step {
  if (c.floor === 32021) {
    const prep = why === '转生' || why === '第六次转生' ? '全队下骑、卸装、分完点数，再' : '';
    return { text: `${prep}找精灵王${why}`, where: at(32021, 31, 28, '精灵王') };
  }
  if (inF(c, 32011, 32020)) return { text: `打赢帖拉所伊朵，再找精灵王${why}`, where: at(32020, 20, 9, '帖拉所伊朵（漆黑的洞窟地下 20 楼）'), tip: '硬仗：全队准备。120 级帖拉所伊朵带 9 只 100~105 级的怪，打赢直接送进精灵王那间。地下 14 楼 (51,11) 有护士' };
  return { text: `下漆黑的洞窟，打到地下 20 楼找精灵王${why}`, where: at(32010, 54, 30, '漆黑的守护兽（漆黑的洞窟地下 10 楼）'), tip: '硬仗：地下 10/20 楼是 5/10 只守卫，整段。入口吉鲁岛 (108,225) 守门人：80 级、大地/火/风/水四个精灵任务都做完才放行。地下 10 楼要打赢 110 级漆黑的守护兽才能往下，地下 7 楼 (27,54) 有护士' };
}

// ---- 转生送的宠物（777/ten.arg：按出生村 萨姆吉尔/玛丽娜丝/加加/卡鲁它那 排顺序，第 n 转拿第 n 个；enemy1.txt 1377~1381）----
// 萨姆吉尔：乌力斯坦→洛卡伦恩→多鲁宝→奇娜→帖拉所伊朵；玛丽娜丝：洛卡伦恩→多鲁宝→奇娜→乌力斯坦→帖拉所伊朵；
// 加加：多鲁宝→奇娜→乌力斯坦→洛卡伦恩→帖拉所伊朵；卡鲁它那：奇娜→乌力斯坦→洛卡伦恩→多鲁宝→帖拉所伊朵。Ctx 里没有出生村，面板只写统称
/** 每一转要交的守护兽（npc_transmigration.c petid[] = 693 大地、694 水、695 火、696 风；第 5 转四只都要） */
const GUARD = ['大地守护兽', '水的守护兽', '火的守护兽', '风的守护兽'];
// 漆黑入口会逐项检查本转的四精灵事件，宠物转生和人物六转也走这扇门。
export function darkGate(c: Ctx): Step | undefined {
  if (inF(c,32001,32021)) return;
  const missing = ([[39,'大地','tearth'],[40,'火','tfire'],[42,'风','twind'],[46,'水','twater']] as const).filter(([n]) => !c.end(n));
  if (missing.length) return { text:'还差' + missing.map(([,name]) => name).join('、') + '的精灵任务',
    requires:missing[0][2], tip:'漆黑洞窟入口要本转已完成大地、火、风、水四个精灵任务。' };
}

function canBless(c: Ctx, turns: number, minLevel = 80) {
  return [...(c.carriedPets ?? []), ...c.pets].some(p => p.level >= minLevel && (p.trans ?? 0) === turns &&
    p.petId !== 718 && p.petId !== 401 && p.name !== '玛蕾菲雅');
}

export const LATE_TRANS_QUESTS: QuestDef[] = [
  // ======== 四大精灵（转生前置，NPC_TransmigrationCheck 要 39、40、42、46 四个旗标）========
  {
    // jaruga/event/ruri02（拉鲁 3413(16,18)）→ ruri03（伊布 200(158,1005)）→ ruri01（女神蒂亚特 21015(10,8)）
    // 琉璃的洞窟入口 200(358,671) 守人 FREE:LV>64&ENDEV=4；14 楼大地的守护兽 21014(14,14) 打赢传到 15 楼
    id: 'tearth', title: T + '大地：琉璃的洞窟（39 号）', level: 65,
    state: (c) => {
      if (c.end(39)) return { kind: 'done', reward: '大地的羁绊（攻 -4 防 +5 魅 +3 [地]）' };
      if (!c.end(4)) return ADULT;
      const laru = at(3413, 16, 18, '拉鲁（森林的独栋房屋）');
      if (!c.now(39)) return { kind: 'todo', step: { text: '找拉鲁，答应帮他送东西', where: laru, tip: '屋子在加鲁卡 (229,988)' } };
      if (!c.has('拉鲁的项链')) return { kind: 'doing', step: { text: '项链丢了，回去找拉鲁再要一条', where: laru } };
      if (!c.has('雅哈奴的日记')) {
        const [f,x,y] = c.sideSpots?.slice(27,30) ?? [];
        const where = f === 200 ? at(f,x,y,'伊布') : c.movingSpot?.('伊布') ?? at(200,158,1005,'伊布');
        return { kind:'doing', step:{ text:'找伊布拿雅哈奴的日记', where, tip:'伊布交出日记后会换位置。原地没找到时，再点前往找下一个地点。' } };
      }
      const worn = unequipForDelivery(c, ['拉鲁的项链']);
      if (worn) return worn;
      if (c.floor === 21015) return { kind: 'doing', step: { text: '日记和项链交给女神蒂亚特', where: at(21015, 10, 8, '女神蒂亚特') } };
      return { kind: 'doing', step: { text: '下琉璃的洞窟，打赢 14 楼的大地的守护兽', where: at(21014, 14, 14, '大地的守护兽（琉璃的洞窟 14 楼）'), tip: '硬仗：全队准备。入口加鲁卡 (358,671) 守人要 65 级；3 楼大地的审判看你接了任务才放行。守护兽 73 级、带 9 只 62~66 级的怪，打赢传到 15 楼' } };
    },
  },
  {
    // giiru/event/sink/sink07（真红 5106(26,15)）→ sink01（不死鸟 20309(46,45) 给不死鸟的羽毛）→ sink02（伊拉 30016(26,30)）
    // 深红的洞窟从巴那姆的洞窟地下 2 楼 30502(45,41) 守人进（FREE:LV>64&ENDEV=4），巴那姆的洞窟在吉鲁岛 (383,299)
    id: 'tfire', title: T + '火：深红的洞窟（40 号）', level: 65,
    state: (c) => {
      if (c.end(40)) return { kind: 'done', reward: '火的羽毛饰品（攻 +2 防 -7 敏 +5 魅 +3 [火]）' };
      if (!c.end(4)) return ADULT;
      if (!c.now(40)) return { kind: 'todo', step: { text: c.floor === 5106 ? '找真红（26,15）接仪式' : '找达那村的真红，接精灵仪式', where: at(5106, 26, 15, '真红（达那村长老房间）'), tip: '达那村在吉鲁岛。点金发的真红，旁边（25,15）是长老。' } };
      if (!c.has('不死鸟的羽毛[火]')) {
        // 没看到不死鸟前，优先沿当前三楼上山。初始出生点不能证明它还在那里。
        const local = phoenixSpots.find(p => p.from === c.floor);
        const [floor,px,py] = c.sideSpots?.slice(54,57) ?? [];
        const live = floor === 20309 && phoenixSpots.find(p => p.x === px && p.y === py);
        const { x, y } = live || (c.phoenixIndex == null ? local ?? phoenixSpots[0] : phoenixSpots[c.phoenixIndex]);
        return { kind: 'doing', step: { text: '找不死鸟领取羽毛', where: at(20309, x, y, '不死鸟（拉多拉山山顶）') } };
      }
      return unequipForDelivery(c, ['不死鸟的羽毛[火]']) || { kind: 'doing', step: { text: '把不死鸟的羽毛交给伊拉', where: at(30016, 26, 30, '伊拉（深红的洞窟地下 9 楼）') } };
    },
  },
  {
    // 41：威尔 11215(10,10) 请你找风的竖琴（sainasu/event/genou_1）；42：姆哈萨 100(346,356)（genou_3，要 NOWEV=41）；
    // 盗贼的基地最底层梦德 11107(24,6) 同时接着 41、42 时给风的竖琴并记完 41（event12）；竖琴交回威尔记完 42
    // 玄黄的洞窟入口萨伊那斯 100(278,325) 守人 FREE:LV>69&ENDEV=4；地下 6 楼守人 LV>69；14 楼风的守护兽 11214(41,36) 打赢到 15 楼
    // 交 42 号必须满足 ENDEV=41&NOWEV=42&ITEM=2736，不能在未完 41 时因伙伴身上有风的竖琴就误判为交任务。
    id: 'twind', title: T + '风：玄黄的洞窟（41、42 号）', level: 70,
    state: (c) => {
      if (c.end(42)) return { kind: 'done', reward: '风的锁（魅力 +3 [风]）' };
      if (!c.end(4)) return ADULT;
      const weil = (text: string, doing: boolean): QState => c.floor === 11215
        ? { kind: doing ? 'doing' : 'todo', step: { text, where: at(11215, 10, 10, '威尔（玄黄的洞窟地下 15 楼）'), tip: doing ? '带着风的竖琴交给威尔' : '可以带着布鲁顿接任务' } }
        : { kind: doing ? 'doing' : 'todo', step: { text: `${text}：先下到玄黄的洞窟 15 楼`, where: at(11214, 41, 36, '风的守护兽（玄黄的洞窟地下 14 楼）'), tip: '硬仗：全队准备。入口萨伊那斯 (278,325) 守人和地下 6 楼守人都要 70 级。14 楼打赢 75 级风之守护兽（带 9 只 67~68 级）才到 15 楼' + (doing ? '' : '；接任务时请先离队，布鲁顿可留在身上') } };
      if (c.end(41)) {
        if (c.has('风的竖琴 [风]')) return unequipForDelivery(c, ['风的竖琴 [风]']) || weil('风的竖琴交给威尔', true);
        return { kind: 'doing', step: { text: '回盗贼的基地最底层找梦德补领风的竖琴', where: at(11107, 24, 6, '梦德（盗贼的基地最底层）'), tip: '盗贼基地门口萨伊那斯 (443,127)，对盗贼说“在卡坦有梦德”' } };
      }
      if (!c.now(41)) {
        if (c.floor === 11215 && c.inParty) return { kind: 'todo', step: { text: '先离队，再单独找威尔接风的竖琴任务', where: at(11215, 10, 10, '威尔'), tip: '收起伙伴后对话即可，布鲁顿可留在身上。' } };
        return weil('找玄黄的洞窟最底下的威尔，答应找风的竖琴', false);
      }
      if (!c.now(42)) return { kind: 'doing', step: { text: c.floor >= 11207 && c.floor <= 11215 ? '回记录点，再找姆哈萨问竖琴' : '找萨伊那斯的姆哈萨问竖琴的事', where: at(100, 346, 356, '姆哈萨'), tip: '玄黄地下 6 楼只能单向通过，接取后先回记录点。他旁边的戴斯、达兹（65 级）、波卡（68 级）要先打赢' } };
      return { kind: 'doing', step: { text: '去盗贼的基地最底层找梦德要风的竖琴', where: at(11107, 24, 6, '梦德（盗贼的基地最底层）'), tip: '盗贼基地门口萨伊那斯 (443,127)，对盗贼说“在卡坦有梦德”' } };
    },
  },
  {
    // jaruga/event/hekisei（水的使者 3400(63,72)，要 39/40/42 任一做完、65 级）→ 碧青的洞窟 200(73,696)，14 楼水的守护兽 21214(30,40) 打赢到 15 楼
    // 深蓝色石头：吉鲁岛 300(182,162) 洞窟（守门人 LV>64&ENDEV=4）地下 3 楼 30305 的“深蓝色石头”掉（enemy1.txt 1324，group1.txt 718）
    // 群青的水：菲伊 31302(27,31)（hekisei04）；碧青水晶：贤者 21308(20,3)（hekisei03），从碧青 15 楼 (26,11) 进水苍 15 楼再往上
    // 交给女神艾妮基 21215(25,30)（hekisei01）
    id: 'twater', title: T + '水：碧青的洞窟（46 号）', level: 65,
    state: (c) => {
      if (c.end(46)) return { kind: 'done', reward: '水的戒指（魅力 +3 [水]）' };
      if (!c.end(4)) return ADULT;
      if (!c.end(39) && !c.end(40) && !c.end(42)) return { kind: 'locked', step: { text: '先做完大地、火、风任意一个精灵任务' } };
      if (!c.now(46)) return { kind: 'todo', step: { text: '找奇喀喀村的水的使者', where: at(3400, 63, 72, '水的使者（奇喀喀村）') } };
      const deep = c.floor === 21215 || inF(c, 21301, 21315);
      const guard: Step = { text: c.floor <= 21208 ? '下碧青洞窟，先过 8 楼守护兽，再打 14 楼守护兽' : '打赢碧青洞窟 14 楼的水的守护兽', where: at(21214, 30, 40, '水的守护兽（碧青的洞窟地下 14 楼）'), tip: '硬仗：全队准备。入口加鲁卡 (73,696) 看门人要 65 级。8 楼守护兽 70 级，14 楼守护兽 75 级、带 9 只 67~68 级，打赢传到 15 楼' };
      if (c.has('碧青水晶')) return { kind: 'doing', step: deep ? { text: '碧青水晶交给女神艾妮基', where: at(21215, 25, 30, '女神艾妮基（碧青的洞窟地下 15 楼）') } : { ...guard, text: '碧青水晶交给 15 楼的女神艾妮基：' + guard.text } };
      if (c.has('深蓝色石头') && c.has('群青的水')) {
        if (!deep && !inF(c, 21201, 21214)) {
          const text = c.floor === 200 || c.floor === 3200 || c.floor === 4000
            ? '材料已齐，去加鲁卡（73，696）进碧青洞窟，沿途不用进多多村'
            : c.floor === 6000 ? '材料已齐，坐加美航空去卡鲁它那村，再去碧青洞窟'
            : inF(c, 30301, 30306) ? '材料已齐，从南口经福尔德村、海底通路返回加鲁卡'
            : '材料已齐，返回加鲁卡（73，696）进碧青洞窟';
          return { kind: 'doing', step: { ...guard, text } };
        }
        return { kind: 'doing', step: deep
          ? { text: '去水苍的洞窟 8 楼找贤者合成碧青水晶', where: at(21308, 20, 3, '贤者（水苍的洞窟地下 8 楼）'), tip: '碧青 15 楼 (26,11) 走进水苍 15 楼，一路往上到 8 楼；贤者的看门人 (20,10) 看到两样东西才放行' }
          : { ...guard, text: '石头和水都齐了，' + guard.text, tip: guard.tip + '。到 15 楼后从 (26,11) 进水苍的洞窟，往上到 8 楼找贤者' } };
      }
      if (!c.has('群青的水')) return { kind: 'doing', step: { text: '先去吉鲁的海底通道找菲伊拿群青的水，材料齐了再回加鲁卡', where: at(31302, 27, 31, '菲伊（吉鲁的海底通道）'), tip: '福尔德村 (46,18) 下吉鲁的海底通路' } };
      return { kind: 'doing', step: { text: '去吉鲁岛地下 3 楼打深蓝色石头，拿齐材料再回加鲁卡', where: at(30305, 33, 48, '吉鲁岛洞窟地下 3 楼'), tip: '从福尔德村出发，走吉鲁岛 (247,222) 的南口（65 级）进去，地下 3 楼中间那片偶尔遇到 1 级的“深蓝色石头”，混在 83~85 级利则诺顿、邦奇诺，很危险' } };
    },
  },

  // ======== 人物转生（精灵王 32021(31,28)，777/ten.arg + npc_transmigration.c）========
  {
    id: 'ttrans', title: T + '人物转生（精灵王）', level: 80,
    state: (c) => {
      const n = c.trans ?? 0;
      if (n >= 6) return { kind: 'done', reward: '六转满了' };
      if (!c.end(70) || !maleyProgress(c.maley,1).full) return { kind:'locked', step:{ text:'本转先打黑蛙王，喂满一代玛蕾菲雅', requires:'tmaley' } };
      if (n >= 3 && (!c.end(180) || !maleyProgress(c.maley,2).full)) return { kind:'locked', step:{ text:'三转升四转起，本转还需喂满二代玛蕾菲雅', requires:'tpet2' } };
      if (n === 5) {
        // 六转（12-17 开，npc_transmigration.c NPC_TransmigrationCheck 的 num==5 段）：80 级；带一只二转过的出生宠（乌力乌力/凯比/克克尔/威伯）；
        // 63、136、175、176 号做完；身上带 15 个魔界之门的碎片（20613，照原版，老板 12-17 定不缩）。转完送帖伊诺斯（怪 2546）
        const reward6 = '第 6 转：回 1 级、重算属性点，送转生宠物帖伊诺斯，转完送回出生村';
        if (c.level < 80) return { kind: 'locked', step: { text: '80 级才能转生' }, reward: reward6 };
        const evs = ([[63, '波拉岛救孙女（63 号）'], [136, '泪之海夕姬与洛林（136 号）'], [175, '伊甸四精灵骨头（175 号）'], [176, '雷尔（176 号）']] as const).filter(([f]) => !c.end(f)).map(([, s]) => s);
        if (evs.length) return { kind: 'locked', step: { text: `还差：${evs.join('、')}`, tip: '五转以后这几件要（重新）做完，精灵王才肯转第六次' }, reward: reward6 };
        if (c.angelDone === false) return { kind:'locked', step:{ text:'当勇者完成一次精灵召唤', requires:'activity-angel' }, reward:reward6 };
        const shards = c.count('魔界之门的碎片');
        if (shards < 15) return { kind: 'doing', step: { text: `调查魔界之门拿碎片（${shards}/15）`, requires: 'tshards' }, reward: reward6 };
        if (starterTurns(c) !== 2) {
          return { kind: 'doing', step: { text: '身上带一只二转过的出生宠（乌力乌力、凯比、克克尔或威伯）', tip: '出生村村长给的那只，做两次宠物转生。不会被收走' }, reward: reward6 };
        }
        const gate = darkGate(c);
        if (gate) return { kind:'locked', step:gate, reward:reward6 };
        return { kind: 'doing', step: { ...toSpiritKing(c, '第六次转生'), tip: '全队下骑、卸装，留好宠物位。精灵王会收走 15 个魔界之门的碎片，出生宠不收' }, reward: reward6 };
      }
      const gift = n === 4 ? '机暴帖拉所伊朵（五转后达到135级，可另找精灵王的使者领白虎佩露夏）' : '一只转生宠物（乌力斯坦/奇娜/多鲁宝/洛卡伦恩之一，按出生村轮）';
      const reward = `第 ${n + 1} 转：回 1 级、属性点按历次等级和做过的事件重算，送${gift}，转完送回出生村`;
      if (c.level < 80) return { kind: 'locked', step: { text: '人物达到 80 级，完成地、火、风、水四精灵任务，再到漆黑洞窟抓守护兽' }, reward };
      const gate = darkGate(c);
      if (gate) return { kind:'locked', step:gate, reward };
      const need = n < 4 ? [GUARD[n]] : GUARD;
      const lack = need.filter((g) => !c.pets.some((p) => p.petId ? p.petId === 693 + GUARD.indexOf(g) : p.name === g));
      if (lack.length) return { kind: 'doing', step: { text: `去漆黑的洞窟抓${lack.join('、')}`, where: at(32004, 42, 29, '漆黑的洞窟地下 4 楼'), tip: '交宠不限等级，四种守护兽在地下 4、6、8、12 楼出现（很少见，这几层本身是 85~93 级的怪）。入口吉鲁岛 (108,225) 守门人；转生时会把它收走' }, reward };
      return { kind: 'doing', step: { ...toSpiritKing(c, '转生'), tip: (toSpiritKing(c, '').tip ?? '') + '。全队先下骑、卸装，伙伴须同转且至少78级，每人交宠后要有空位。交守护兽不限等级，先收主角的，再收在队伙伴未骑乘、未出战的。转完回村，成人仪式和四个精灵任务下一转重做，宠转资格、职业及已通过的试炼保留' }, reward };
    },
  },

  // ======== 宠物转生 ========
  {
    // king/event69_3（愿藏的祖父 2000(50,48) 接 69）→ event69_1（库伊老爷爷 30600(15,10) 给护身符）→ event69_2（蛙洞通道卡卡金宝 30606(29,9) 看护身符放行）
    // → event69_4（新藏 30602(47,23) 给黑蛙王的金珠）→ event69_5/6（蛙洞地下 5 楼打赢里昂蛙王，换黑玉）→ 新藏（交黑玉接 70、记完 69）
    // → event69_7（愿藏的祖母 2000(49,47) 记完 70，给玛蕾菲雅 enemy 1479 和项链）。人物转生后重做 69、70，保留 71 的转宠经历。
    // 12-17 老板打不过：里昂蛙王那场是 90 级黑蛙王 + 9 只 50 级黑蛙（成长 8.0，一般宠 4.5 左右，event69_5.arg），原来写 45 级太低；宠物转生本来也要 80 级
    id: 'tmaley', title: T + '领玛蕾菲雅 · 强化版黑蛙王（69、70 号，宠物转生前置）', level: 90,
    state: (c) => {
      if (c.end(70)) return maleyProgress(c.maley,1).full ? { kind:'done', reward:'本转全队可办理宠物一转' } : cultivate(c,1);
      if (!c.end(4)) return ADULT;
      const shin = at(30602, 47, 23, '新藏（蛙洞地下 2 楼）');
      if (c.end(69)) return { kind: 'doing', step: { text: '回玛丽娜丝渔村找愿藏的祖母领玛蕾菲雅', where: at(2000, 49, 47, '愿藏的祖母'), tip: '宠物栏留一格空位' } };
      if (!c.now(69)) return { kind: 'todo', step: { text: '愿藏的祖父请你找新藏', where: at(2000, 50, 48, '愿藏的祖父') } };
      if (c.now(70)) return { kind: 'doing', step: { text: '再和新藏说一次话', where: shin } };
      if (c.has('黑玉')) return { kind: 'doing', step: { text: '黑玉交给新藏', where: shin } };
      if (c.floor === 30607 && c.has('黑蛙王的金珠')) return { kind: 'doing', step: { text: '把金珠交给战后的里昂蛙王，换黑玉', where: at(30607, 7, 9, '里昂蛙王') } };
      if (c.has('黑蛙王的金珠')) return { kind: 'doing', step: { text: '蛙洞地下 5 楼打赢强化版黑蛙王，拿金珠换黑玉', where: at(30605, 7, 9, '里昂蛙王（蛙洞地下 5 楼）'), tip: '90 级黑蛙王带 9 只 50 级黑蛙，全是强化版（成长 8.0）。普通里昂蛙成长 4.5。建议全队 90 级以上再去' } };
      // 12-17 老板：卡卡金宝看了护身符会收走、直接送你进蛙洞地下 1 楼（event69_2 DelItem:19621 + WARP 30601）。人在洞里就别再叫回去找老爷爷
      if (inF(c, 30601, 30605) || c.floor === 30607) return { kind: 'doing', step: { text: '在蛙洞里找新藏（地下 2 楼）', where: shin, tip: '洞里的黑蛙很强，准备好补给再进去' } };
      if (c.has('库伊的闪亮护身符')) return { kind: 'doing', step: { text: '进蛙洞找新藏', where: shin, tip: '吉鲁岛 (266,284) 进蛙洞通道，卡卡金宝 (29,9) 看到护身符才放你进蛙洞' } };
      return { kind: 'doing', step: { text: '找库伊老爷爷拿护身符', where: at(30600, 15, 10, '库伊老爷爷'), tip: '库伊爷的家在吉鲁岛 (266,294)' } };
    },
  },
  {
    id: 'tpet', title: T + '宠物一转（精灵王）', level: 80,
    state: (c) => {
      if (!c.end(70) || !maleyProgress(c.maley,1).full) return { kind: 'locked', step: { text: '先完成本转一代玛蕾菲雅培养', requires:'tmaley' } };
      if (c.level < 80) return { kind: 'locked', step: { text: '人物 80 级才能帮宠物转生' } };
      if (!canBless(c, 0)) {
        if (c.now(71) || c.end(71)) return {kind:'done',reward:'主角已完成首次转宠。带上其他 80 级以上未转生宠物可继续办理。'};
        return { kind: 'doing', step: { text: '准备一只 80 级以上、没转过的宠物', tip: '本转全队已解锁宠物一转，不用带玛蕾菲雅。' } };
      }
      const gate = darkGate(c);
      if (gate) return { kind:'locked', step:gate };
      return { kind: 'doing', step: { ...toSpiritKing(c, '，选宠物转生'), tip: '不用携带玛蕾菲雅。先下骑，选主人和宠物，确认加点后可继续转下一只。主角自己的宠物首次转生才推进天空之岛剧情。' } };
    },
  },
  {
    // 宠物二转（研究：tools/gemini_tasks/20261217-pet-2trans/结果.md）。72 号天空之岛 → 177/178 水晶洞窟 → 180 号领第二只玛蕾菲雅（PETID 401）。
    // 伊拉收有水的壶。先领二代再采矿，丢失可找老学者补领。
    id: 'tpet2', title: T + '宠物二转（天空之岛 + 水晶洞窟）', level: 80,
    state: (c) => {
      const reward = '喂满第二代玛蕾菲雅，本转全队解锁宠物二转（加成上限 200）';
      if (!c.end(70) || !maleyProgress(c.maley,1).full) return { kind: 'locked', step: { text: '先完成本转一代培养，主角须有转宠经历', requires:'tmaley' }, reward };
      if (c.level < 80) return { kind: 'locked', step: { text: '人物 80 级才能帮宠物转生' }, reward };
      if (c.end(180)) {
        if (!maleyProgress(c.maley,2).full) return cultivate(c,2);
        if (!canBless(c, 1)) {
          if (canBless(c, 1, 1)) return { kind:'doing', step:{ text:'把一转宠物练到 80 级，再去找精灵王' }, reward };
          return { kind:'done', reward:'本转全队已解锁宠物二转。带上 80 级以上的一转宠物可继续办理。' };
        }
        const gate = darkGate(c);
        if (gate) return { kind:'locked', step:gate, reward };
        return { kind: 'doing', step: { ...toSpiritKing(c, '，选宠物转生（二转）'), tip: '本转全队已解锁宠物二转，不用带玛蕾菲雅。先下骑，选主人和宠物，可连续转生。' }, reward };
      }
      // 第一段：72 号天空之岛（要先 NOWEV 71：宠物转生成功一次就会记上）
      if (!c.end(72)) {
        if (!c.now(71) && !c.end(71)) return { kind: 'locked', step: { text: '先在精灵王处给主角自己的宠物转生一次', requires:'tpet' }, reward };
        const gem = c.has('四色原石');
        const stones = ['地', '水', '火', '风'].map(e => e + (gem ? '之宝石' : '原石'));
        const missing = stones.filter(name => !c.has(name));
        const space = !c.now(72) && !c.has('真．灵力铠') && missing.length
          ? `还缺${missing.join('、')}，请留${missing.length}格。每种只需1份，可移走重复的${gem ? '宝石，保留四色原石' : '原石'}。` : '';
        const full = c.bagFree === 0 && space ? `背包已满，先留${missing.length}格` : '';
        if (inF(c, 30620, 30628)) return { kind: 'doing', step: { text: c.now(72) ? '找地精灵返回天空之岛' : '去封印之间找地精灵，回到十年前', where: at(30620, 21, 15, '地精灵玛蕾菲雅'), tip: '入口在封印迷宫地下八楼。' + space }, reward };
        if (!inF(c, 30611, 30619) && !inF(c,30691,30699) && c.floor !== 30689 && c.floor !== 30670) return { kind: 'doing', step: { text: (full ? full + '，' : '') + '去水池说「地为界水为凭火为引风为信」', where: at(40, 10, 9, '水池传送点'), tip: '进入封印迷宫，先到最深处找地精灵。' + space }, reward };
        // event69_14 先接 72，再对话领羽毛并结 71，之后四守护才发戒指。
        if (!c.end(71) && (c.now(72) || inF(c, 30691, 30699))) return { kind: 'doing', step: {
          text: c.now(72) ? '再找地精灵玛蕾菲雅领取羽毛' : '找地精灵玛蕾菲雅接天空之岛任务',
          where: at(30691, 85, 66, '地精灵玛蕾菲雅'), tip: '留一个道具空位。离岛后可经封印迷宫找地精灵传回。' }, reward };
        if (c.now(72)) {
          if (c.floor === 30670) return { kind: 'doing', step: { text: '战后找柯黑穆肯领邦达霍恩，留一个宠物位', where: at(30670, 15, 5, '柯黑穆肯') }, reward };
          const rings = ['地', '水', '火', '风'].map(e => c.has(e + '魔法戒指'));
          const guards = ['地守护雅尔丝', '水守护瓦琦儿', '火守护费尔叶', '风守护威恩德'];
          const room = c.floor - 30696;
          if (room >= 0 && room < 4 && !rings[room]) return { kind: 'doing', step: {
            text: '找战后的' + guards[room] + '领魔法戒指', where: at(c.floor, [18,20,16,19][room], 14, guards[room]) }, reward };
          const i = rings.indexOf(false);
          if (i >= 0) return { kind: 'doing', step: { text: `天空之岛：打${guards[i]}（已有戒指 ${rings.filter(Boolean).length}/4）`, where: at(30691+i, [49,59,60,54][i], [71,67,36,37][i], guards[i]), tip: '硬仗：成长 8，全队准备。每场 1 只 120 级守护 + 9 只 100 级精灵；打赢后找战后的 NPC 领魔法戒指' }, reward };
          if (c.floor === 30695) return { kind: 'doing', step: { text: '找柯黑穆肯进入虚空之界', where: at(30695, 31, 15, '柯黑穆肯') }, reward };
          return { kind: 'doing', step: { text: '天空之岛：打柯黑穆肯', where: at(30689, 46, 29, '柯黑穆肯'), tip: '虚空之界从 (12,34) 进入，依次踩 (19,34) → (33,10) → (35,24) → (29,42) → (50,42) → (12,46) → (44,19)。120 级王 + 4 只 120 级守护 + 4 只 100 级精灵，成长最高 9。打赢后到 30670(15,5) 领邦达霍恩，宠物栏留一格' }, reward };
        }
        if (c.has('真．灵力铠')) return { kind: 'doing', step: { text: '穿上真．灵力铠，打黑暗精灵王', where: at(30619, 19, 20, '黑暗精灵王'), tip: '硬仗：120 级黑暗精灵王带 8 只，成长最高 9。一定要穿在身上，只放包里不送你上天空之岛；打完找天空之岛的地精灵玛蕾菲雅 30691(85,66) 接任务，再说一次话拿羽毛' }, reward };
        // 同名的 30621~30628 不出原石，先穿过它们，在 30620 让地精灵送往十年前。
        if (!missing.length) return { kind: 'doing', step: { text: gem ? '宝石交给海精灵玛丽娜丝换真．灵力铠' : '四种原石交给海精灵玛丽娜丝换四色原石', where: at(30619, 19, 17, '海精灵玛丽娜丝') }, reward };
        const item = missing.includes(stones[c.floor-30611]) ? stones[c.floor-30611] : missing[missing.length-1];
        if (full) return { kind:'doing', step:{ text:full + '再打' + item, tip:space }, reward };
        const i = stones.indexOf(item);
        return { kind: 'doing', step: { text: `封印迷宫地下${i+1}楼打${item}`, where: at(30611+i, [43,39,34,42][i], [4,14,41,40][i], item), tip: (gem ? '带着四色原石，击败85级的' : '击败75级的') + item[0] + '精灵。' + space }, reward };
      }
      // 第二段：177 → 178 → 180
      const ash = at(31201, 41, 6, '老学者（没落矿坑）');
      if (c.floor === 30017 && (c.end(177) || c.end(178)) && c.has('火的守护')) return { kind:'doing', step:{ text:'限时通过，避开小火山口击碎落石', where:at(30017,41,87,'火山落石'), tip:'200 级小火山口可能一击灭队。有不遇敌首饰时先开启不遇敌（N），否则遇到就逃。走到底击碎落石才会进入水晶洞窟。' }, reward };
      if ((c.end(177) || c.end(178)) && !c.has('火的守护')) {
        if (c.compHas('火的守护')) return itemNeed(c, '火的守护')!;
        // sink02：177 后任意有水的壶均可，178 后补领只收 2717（1/7）。
        const memos = c.memo('巴那姆的水壶');
        const water = memos.some(m => /[1-7]\/7/.test(m));
        if (c.floor === 300 && c.partyLeader === '巴那姆湖带路人')
          return {kind:'doing',step:{text:'在聊天栏说「出发」，已开船请等靠岸'},reward};
        if (water && c.floor === 300 && c.x >= 395 && c.x <= 407 && c.y >= 297 && c.y <= 310)
          return { kind:'doing', step:{ text:'带水壶找巴那姆湖带路人乘船返回',
            where:at(300,407,301,'巴那姆湖带路人'), tip:'在老人南边等带路人回来，单人组队说「出发」。上岸后离队，再按任务提示交壶。' }, reward };
        if (!water && !memos.some(m => m.includes('水量：空'))) return { kind:'doing', step:{ text:'买壶并装水', requires:'ljpot' }, reward };
        if (!water || (!c.end(177) && !memos.some(m => m.includes('1/7')))) {
          const [f,x,y] = c.sideSpots?.slice(3) ?? [];
          return { kind:'doing', step:{ text:water ? '给一楼多洛加喂水，剩1/7时停下' : '找一楼多洛加把喝空的壶换回空壶', where:at(f||30001,x||38,y||5,'多洛加'), tip:'只找标记这只，其他多洛加喝水量不同。' }, reward };
        }
        return { kind:'doing', step:{ text:'巴那姆的水壶交给伊拉换火的守护', where:at(30016,26,30,'伊拉（深红地下 9 楼）') }, reward };
      }
      if (c.now(178) || c.end(178)) {
        if (!c.end(178)) return { kind: 'doing', step: { text: '找火的使者', where: at(30026, 11, 14, '火的使者（水晶洞窟）') }, reward };
        if (!c.has('绿珀石') && !c.end(39)) return { kind:'doing', step:{ text:'先完成大地精灵任务', requires:'tearth' }, reward };
        if (!c.has('绿珀石')) return { kind: 'doing', step: { text: '找琉璃洞窟的女神蒂亚特要绿珀石', where: at(21015, 10, 8, '女神蒂亚特'), tip: '要做过大地精灵任务（39 号）；绿珀石下线会消失，拿到就一口气做完' }, reward };
        if (!inF(c,30022,30026)) return { kind:'doing', step:{ text:'带绿珀石和火的守护从红岩石进裂缝', where:at(30008,38,38,'红岩石'), tip:'背包空出9格。裂缝限时，有不遇敌首饰先按 N 再进，击碎火山落石。' }, reward };
        return { kind:'doing', step:{ text:'交绿珀石和火的守护，领取1级二代玛蕾菲雅', where:at(30026,11,14,'火的使者'), tip:'留一个宠物空位，再到四个矿区收集水晶。' }, reward };
      }
      if (c.end(177)) {
        const map = itemNeed(c, '指引地图', at(5100, 25, 31, '矿工沃夫伊'), '177 号完成后丢地图可再领；带着地图和火的守护进裂缝'); if (map) return map;
        return { kind: 'doing', step: { text: '从红岩石进火山裂缝，打火山落石', where: at(30008, 38, 38, '红岩石（深红地下 8 楼）'), tip: '背包要空 13 格。裂缝限时，有不遇敌首饰先按 N 再进，遇 200 级小火山口就逃；火山落石 100 级在 30017(41,87)' }, reward };
      }
      if (c.now(177) && !c.has('麻痹解药') && !c.compHas('麻痹解药')) return { kind:'doing', step:{ text:'先制作麻痹解药', requires:'gpara' }, reward };
      if (c.now(177)) return itemNeed(c, '麻痹解药') || { kind: 'doing', step: { text: '拿麻痹解药去找矿工沃夫伊换指引地图', where: at(5100, 25, 31, '矿工沃夫伊（达那村）'), tip: '带着麻痹解药' }, reward };
      if (!c.has('雪蒟花') && !c.has('玛蕾菲雅喜欢的花')) return { kind: 'doing', step: { text: '去飞龙洞打雪蒟花', where: at(30701, 29, 30, '飞龙洞一楼'), tip: '飞龙洞 30701/30703 的加宝格恩掉；或者用一代玛蕾菲雅给的「玛蕾菲雅喜欢的花」' }, reward };
      return { kind: 'doing', step: { text: '带着花找老学者', where: ash }, reward };
    },
  },

  // ======== 就职（80 级，sa70/class/*，路线图-家族银行职业.md）========
  {
    // 三个公会：白狼勇士 8216（萨伊那斯 100(653,608)）、追猎者 8217（加鲁卡 200(283,575)）、暗灵法师 8218（沙姆岛 400(110,43)）
    // 接试炼的人：拉斐尔 8216(28,23)、奈尔秋 8217(17,14)、萨哈克 8218(17,21)：FREE:LV>79&ENDEV=4&CLASS=0 → Event_Now 145/147/146
    // 试炼过了 Event_End，再找就职导师 吉可因 8216(26,26) / 可叶 8217(21,18) / 希尔 8218(13,25) 就职（PROFESSION:1/3/2，送一套装备）
    // 后悔找公会里的马尔（sa70/class/clean）退职
    id: 'tjob', title: '就职（白狼勇士 / 追猎者 / 暗灵法师）', level: 80,
    state: (c) => {
      if (!c.end(4) && !JOB_GUILDS.some(g => c.end(g.event))) return ADULT;
      // 纯净服的 2092/2095/2098/2102 均为“信物三”，旧数据写作“信物叁”。
      const has = c.has;
      c = { ...c, has: name => has(name) || (name.endsWith('信物三') && has(name.replace('信物三','信物叁'))) };
      // 后一关的信物仍在时，先补缺少的前一件。补齐后，已拿到的信物无需重做。
      const trial = (order: string[], guild: Where, cave: number, stash = false) => {
        const i = order.findIndex(n => !c.has(n));
        if (i < 0 || !order.slice(i+1).some(n => c.has(n))) return { i };
        const missing = order[i];
        if (c.compHas(missing)) return { i, step:itemNeed(c,missing)!.step };
        if (c.floor === cave) return { i };
        const text = (stash ? '先寄放拉奇鲁哥，' : '') + '找' + guild.who + '重进试炼洞补' + missing;
        return { i, step:{ text, where:guild, tip:'单人进洞，按原来的试炼补齐缺少的信物。' } };
      };
      // 白狼勇士试炼（sa70/class/war.arg、wquest1~6）：人龙的肉×3 → 暴龙的牙×3 → 找试炼者 5 次 → 熔炉打匕首 → 打赢熊 → 回公会交信物和试练用拉奇鲁哥
      if (c.now(145) && !c.end(145)) {
        const isLaki = (p: Ctx['pets'][number]) => (p.petId ? p.petId === 99 : p.name === '拉奇鲁哥' || p.name === '试练用拉奇鲁哥');
        const hasCarriedLaki = (c.carriedPets ?? c.pets).some(isLaki);
        const {i,step} = trial(['白狼信物一','白狼信物二','白狼信物三','匕首','白狼信物四'],JOB_GUILDS[0].where,8219,hasCarriedLaki);
        if (step) return { kind:'doing', step };
        if (i < 0) {
          if (c.floor === 8219) {
            return { kind: 'doing', step: { text: '试炼洞无步行出口，用羽毛或回记录点离开后再找拉斐尔交任务', where: at(8216, 28, 23, '拉斐尔'), tip: '8219 试炼洞没有返回公会的传送门，请用羽毛或登出回记录点再前往白狼勇士公会 8216(28,23)；单人对话，随身带齐白狼信物一、二、三、四、匕首和试练用拉奇鲁哥' } };
          }
          if (!hasCarriedLaki) {
            const mate = c.pets.find(p => isLaki(p) && p.holder)?.holder;
            return { kind: 'doing', step: { text: mate ? `先从伙伴${mate}身上取回拉奇鲁哥，再找拉斐尔交任务` : '先把试练用拉奇鲁哥带在随身宠物栏，再找拉斐尔交任务', where: at(8216, 28, 23, '拉斐尔'), tip: '拉斐尔只认主角随身宠物栏里的拉奇鲁哥（接试炼时所送），若在伙伴身上或宠物店先取回；单人对话，带齐白狼信物一、二、三、四和匕首' } };
          }
          return { kind: 'doing', step: { text: '回公会找拉斐尔交信物', where: at(8216, 28, 23, '拉斐尔'), tip: '单人对话，随身带齐白狼信物一、二、三、四、匕首和试练用拉奇鲁哥' } };
        }
        // 重进试炼洞仍从第一关起步，已有第三件时走第五站原通行分支。
        if (i >= 3 && c.floor === 8219 && c.x < 40 && c.y < 40)
          return { kind:'doing', step:{ text:'带前三件白狼信物找第五站试炼者返回熔炉区', where:at(8219,15,20,'勇士试炼者') } };
        if (i === 4 && c.floor === 8219 && c.x >= 60 && c.y >= 65)
          return { kind: 'doing', step: { text: '带匕首找熔炉旁的勇士试炼者，进入最后一关', where: at(8219, 65, 90, '勇士试炼者'), tip: '单人对话；主角身上带齐白狼信物一、二、三和匕首，并留 1 格背包空位（打赢熊拿白狼信物四自动送回公会）' } };
        if (i === 4 && c.floor !== 8219) {
          return hasCarriedLaki
            ? { kind: 'doing', step: { text: '先寄放或交伙伴暂管拉奇鲁哥，再找拉斐尔重进试炼洞打熊', where: at(8216, 28, 23, '拉斐尔'), tip: '未拿白狼信物四时，随身带拉奇鲁哥找拉斐尔会被拒绝传送；先暂存拉奇鲁哥，留 1 格背包空位，再单人对话进试炼洞' } }
            : { kind: 'doing', step: { text: '找拉斐尔重进试炼洞打熊拿白狼信物四', where: at(8216, 28, 23, '拉斐尔'), tip: '单人对话进入试炼洞；主角身上带齐白狼信物一、二、三和匕首并留 1 格背包空位，打赢熊自动拿白狼信物四并送回公会' } };
        }
        if (i === 4) return { kind: 'doing', step: { text: '打赢勇士试炼者的熊', where: at(8219, 40, 74, '勇士试炼者'), tip: '主角身上带齐白狼信物一、二、三和匕首，背包留 1 格空位收白狼信物四；80 级雷玛特一对一，打赢自动送回公会（若被传回熔炉区 120,85 说明信物或匕首未在主角身上）' } };
        if (i === 3) for (const name of ['熊皮', '熊骨', '钢铁']) { const need = itemNeed(c, name, at(8219, 120, 85, '熔炉区的熊'), '熔炉附近的熊掉材料。熊皮、熊骨、钢铁各一份，带齐白狼信物一、二、三，必出匕首'); if (need) return need; }
        if (i === 3) return { kind: 'doing', step: { text: '用熔炉打造匕首（必成）', where: at(8219, 67, 90, '熔炉'), tip: `这一区的怪掉（熊皮 ${c.count('熊皮')}、熊骨 ${c.count('熊骨')}、钢铁 ${c.count('钢铁')}）；各用一份，打好后找旁边的勇士试炼者` } };
        if (i === 2) {
          // wquest3：每找到一次换一件（信物一→二→三→四），第 5 次换成白狼信物三
          const k = ['信物一', '信物二', '信物三', '信物四'].findIndex((s) => c.has(s)) + 1;
          const [x, y] = [[37,21], [28,9], [29,29], [25,19], [15,20]][k];
          return { kind: 'doing', step: { text: `已找到 ${k}/5 · 去（${x},${y}）点「是」`, where: at(8219, x, y, '勇士试炼者'), tip: '背包留一格。收到信物才计数，点「前往」去下一站。第 5 次换到白狼信物三，传送到熔炉区。' } };
        }
        if (i === 1) return itemNeed(c, '暴龙的牙', at(8219, 68, 28, '暴龙出没处'), '在试炼洞打暴龙攒 3 支牙；带着白狼信物一和 3 支牙找试炼者', 3) || { kind: 'doing', step: { text: `暴龙的牙交给试炼者（${c.count('暴龙的牙')}/3）`, where: at(8219, 64, 4, '勇士试炼者'), tip: '白狼信物一和 3 支暴龙的牙都带着' } };
        const meat: QState = itemNeed(c, '人龙的肉', at(8219, 153, 5, '人龙出没处'), '在试炼洞打 80 级人龙攒 3 块肉', 3) || { kind: 'doing', step: { text: `人龙的肉交给试炼者（${c.count('人龙的肉')}/3）`, where: at(8219, 156, 34, '勇士试炼者'), tip: '带着 3 块人龙的肉' } };
        // 文森旧委托也会设 145。只在没有白狼宠物、信物和就职记录时提供手动恢复入口，保留正常带路。
        if (meat.step && c.pure80 && !c.prof && c.end(4) && !c.now(146) && !c.now(147) &&
            !hasCarriedLaki && !c.pets.some(isLaki) && [1986,1987,1988].some(id=>c.palaceCount?.(id)) &&
            !['信物一','信物二','信物三','信物四','人龙的肉','暴龙的牙'].some(n=>c.has(n))) {
          meat.step = { ...meat.step, alternate:at(8216,25,30,'旧委托找马尔'),
            tip:'若以前只接过文森的委托，从未领过试练用拉奇鲁哥，可在公会找马尔确认放弃白狼试炼，再找拉斐尔重新接取。若宠物已寄存或交给伙伴，请取回，勿放弃。' };
        }
        return meat;
      }
      // 暗灵法师试炼（mag.arg、mquest1~4）：说咒语 → 五种药草 → 打赢试炼者的宠物 → 回公会交信物
      if (c.now(146) && !c.end(146)) {
        const {i,step} = trial(['闇灵信物一','闇灵信物二','闇灵信物三'],JOB_GUILDS[2].where,8221);
        if (step) return { kind:'doing', step };
        if (c.floor === 8221 && c.x < 40) return { kind:'doing', step:{ text:'先找入口的闇灵试炼者，答应帮助世人', where:at(8221,7,3,'闇灵试炼者') } };
        if (c.floor === 8221 && c.x >= 60 && c.x < 90 && c.y < 40 && c.has('闇灵信物一'))
          return { kind:'doing', step:{ text:'已有闇灵信物一，直接点试炼者通过', where:at(8221,68,28,'闇灵试炼者') } };
        if (i < 0 && c.floor === 8221) return { kind:'doing', step:{ text:'信物已齐，找试炼者返回公会', where:at(8221,151,4,'闇灵试炼者') } };
        if (i < 0) return { kind: 'doing', step: { text: '回公会找萨哈克交信物', where: at(8218, 17, 21, '萨哈克'), tip: '闇灵信物一、二、三都带着' } };
        if (i === 2) return { kind: 'doing', step: { text: '打赢闇灵试炼者的宠物', where: at(8221, 120, 85, '闇灵试炼者'), tip: '100 级卡恩米兹，用魔法打人' } };
        if (i === 1) {
          const k = [1, 2, 3, 4, 5].filter((i) => c.has(`药草${i}`)).length;
          return { kind: 'doing', step: { text: k === 5 ? '把五种药草交给闇灵试炼者' : `打怪集五种药草（${k}/5）`, where: at(8221, 151, 4, '闇灵试炼者'), tip: '这一层 80 级的卡恩格登、卡恩米兹、卡恩法尔、卡恩修比掉' } };
        }
        return { kind: 'doing', step: { text: '对闇灵试炼者说咒语“塔希摩比奥”', where: at(8221, 68, 28, '闇灵试炼者'), tip: '先和入口旁 (7,3) 的试炼者说话被送过去；在他旁边打字说出来' } };
      }
      // 追猎者试炼（arch.arg、aquest1~3）：找回特级之弓 → 领交 20 级森林乌力 → 六样材料 → 回公会交信物
      if (c.now(147) && !c.end(147)) {
        const {i,step} = trial(['猎人信物一','猎人信物二','猎人信物三'],JOB_GUILDS[1].where,8220);
        if (step) return { kind:'doing', step };
        if (c.floor === 8220 && i < 0) return { kind:'doing', step:{ text:'信物已齐，找试炼者返回公会', where:at(8220,64,4,'试炼者') } };
        if (i < 0) return { kind: 'doing', step: { text: '回公会找奈尔秋交信物', where: at(8217, 17, 14, '奈尔秋'), tip: '猎人信物一、二、三都带着' } };
        if (i === 2) {
          const need = ['羊的肉', '羊齿草', '鸟的肉', '鸟尾草', '猴子的肉', '猴头草'].filter((s) => !c.has(s));
          return { kind: 'doing', step: { text: need.length ? `集材料，还差：${need.join('、')}` : '六样材料交给试炼者', where: at(8220, 64, 4, '试炼者'), tip: '这一层的摩娜西普、奇宝、蒙奇（80 级）掉' } };
        }
        if (i === 1) return { kind: 'doing', step: { text: c.pets.some(p => p.name === '森林乌力') ? '带森林乌力和猎人信物一交给试炼者' : '找试炼者领 20 级森林乌力，再对话交宠', where: at(8220, 124, 11, '试炼者'), tip: '留一个宠物位。已有森林乌力会直接交出，想保留的先存好' } };
        return unequipForDelivery(c, ['特级之弓']) || { kind: 'doing', step: { text: c.has('特级之弓') ? '特级之弓交给试炼者' : '打乌力找回试炼者的特级之弓', where: at(8220, 108, 93, '试炼者'), tip: '弓在这一层 80 级乌力身上' } };
      }
      return { kind: 'todo', step: { text: '主角每种试炼完成一次，全队永久解锁。找就职导师选择本人或伙伴，每人同时只能有一个职业。' } };
    },
  },
];

// ---- 50~140 级练级建议（后期事件攻略-就职转生练级.md 第 6 节）----
// 怪的等级按服务端遇敌表算（不是实测）；入口坐标是从大地图走进去的那一格，where 指到那一层落脚的格子。
// 伊甸大陆、五十年前波拉岛、瑞尔亚斯怎么去不在这里（见子任务 B 的地区攻略）。
interface Band { lo: number; place: string; text: string; where: Where; tip: string; alt?: Step }
const BANDS: Band[] = [
  { lo: 50, place: '拉多拉洞窟 1~2 楼', text: '去拉多拉洞窟 1~2 楼练', where: at(20302, 65, 6, '拉多拉洞窟 1 楼'), tip: '怪 51~57 级。入口加鲁卡 (421,577) 进拉多拉的回廊',
    alt: { text: '或去吉鲁岛五兄弟的山寨地下 1~2 楼', place: '五兄弟的山寨', where: at(31702, 20, 2, '五兄弟的山寨地下 2 楼'), tip: '怪 50~57 级，入口吉鲁岛 (343,191)' } },
  { lo: 55, place: '拉多拉洞窟 3 楼', text: '去拉多拉洞窟 3 楼练', where: at(20304, 44, 75, '拉多拉洞窟 3 楼'), tip: '怪 55~59 级（加斯、加比、加美）。往上走就是拉多拉山山顶（火的精灵任务找不死鸟）',
    alt: { text: '或去吉鲁岛巴那姆的洞窟', place: '巴那姆的洞窟', where: at(30501, 15, 2, '巴那姆的洞窟地下 1 楼'), tip: '怪 55~57 级，入口吉鲁岛 (383,299)，不限等级' } },
  { lo: 60, place: '沙己夫换气道', text: '去泪之海的沙己夫换气道练', where: at(8009, 44, 28, '沙己夫换气道'), tip: '怪 60~70 级。加鲁卡 (104,1021) 下泪之海海底，往西走到 (21,117)。建议 75 级开始四大精灵任务',
    alt: { text: '或去吉鲁岛阿斯玛鲁矿山 6 楼', place: '阿斯玛鲁矿山 6 楼', where: at(31806, 34, 6, '阿斯玛鲁矿山 6 楼'), tip: '怪 60~63 级，入口吉鲁岛 (483,196)，完成采掘权任务后找5楼入场管理人免费进入' } },
  { lo: 70, place: '沙己夫洞窟 1~3 楼', text: '去沙己夫洞窟地下 1~3 楼练', where: at(8010, 62, 23, '沙己夫洞窟地下 1 楼'), tip: '怪 70~80 级。从沙己夫换气道 (21,30) 往下；建议 75 级先做大地任务' },
  { lo: 75, place: '沙己夫洞窟 4~5 楼', text: '去沙己夫洞窟地下 4~5 楼练', where: at(8013, 66, 7, '沙己夫洞窟地下 4 楼'), tip: '怪 70~80 级',
    alt: { text: '或去泪之海的史东尔换气道', place: '史东尔换气道', where: at(8000, 17, 32, '史东尔换气道'), tip: '怪 70~80 级，泪之海海底 (386,199) 进' } },
  { lo: 80, place: '史东尔洞窟 1~3 楼', text: '去史东尔洞窟地下 1~3 楼练', where: at(8001, 0, 54, '史东尔洞窟地下 1 楼'), tip: '怪 80~90 级。从史东尔换气道 (46,27) 往下。80 级可以就职、转生',
    alt: { text: '或去吉鲁岛 (247,222) 的洞窟地下 1~2 楼', place: '吉鲁岛洞窟', where: at(30302, 27, 23, '吉鲁岛洞窟地下 2 楼'), tip: '怪 80~84 级，守门人要 65 级、做完成人仪式' } },
  { lo: 85, place: '史东尔洞窟 4~6 楼', text: '去史东尔洞窟地下 4~6 楼练', where: at(8004, 49, 20, '史东尔洞窟地下 4 楼'), tip: '怪 80~90 级。建议 87 级挑战碧青洞窟' },
  { lo: 90, place: '斯洛克洞窟 3~4 层', text: '去伊甸亚伊欧城区的斯洛克洞窟 3~4 层', where: at(60059, 35, 27, '斯洛克洞窟第三层'), tip: '怪 96~100 级，入口亚伊欧城区 (84,29)' },
  { lo: 96, place: '漆黑的洞窟 1~5 楼', text: '去漆黑的洞窟地下 1~5 楼练', where: at(32002, 42, 13, '漆黑的洞窟地下 2 楼'), tip: '怪 85~87 级，地下 4 楼顺手抓转生用的守护兽。入口吉鲁岛 (108,225)，要四个精灵任务都做完' },
  { lo: 100, place: '斯洛克洞窟 5~6 层', text: '去斯洛克洞窟第 5~6 层练', where: at(60062, 8, 6, '斯洛克洞窟第五层'), tip: '怪 101~110 级。入口伊甸亚伊欧城区 (84,29)，往下走',
    alt: { text: '或去漆黑的洞窟 6~10 楼', place: '漆黑的洞窟', where: at(32007, 29, 4, '漆黑的洞窟地下 7 楼'), tip: '怪 88~90 级，地下 7 楼有护士' } },
  { lo: 105, place: '凯拉村', text: '去凯拉村野外练', where: at(7402, 45, 123, '凯拉村'), tip: '村里村外都会遇敌：大部分 101~110 级；西北一片 (31~75, 66~112) 111~120 级。入口亚伊欧城区 (341,126) 守卫' },
  { lo: 112, place: '凯拉村西边', text: '在凯拉村西边那片练', where: at(7402, 45, 123, '凯拉村'), tip: 'x 31~75、y 66~112 这一片：蒙哥拉斯 111~120 级；x 114~179、y 42~103 那片是 121~125 级' },
  { lo: 120, place: '凯拉村东边', text: '在凯拉村东边那片练', where: at(7402, 45, 123, '凯拉村'), tip: '东边 x 114~179、y 42~103：蒙哥拉斯 121~125 级',
    alt: { text: '或去瑞尔亚斯的深海通道', place: '深海通道', where: at(8102, 34, 5, '深海通道'), tip: '怪 120~140 级（同一只怪等级跨度大）。瑞尔亚斯之都 (87,6) 进冰封通道一路往下，路上的冰颤通道混有最高 250 级的冰颤魔狼，别乱逛' } },
  { lo: 126, place: '库塔伊洞窟 1 楼', text: '去塔耳塔的库塔伊洞窟地下 1 楼练', where: at(60049, 62, 8, '库塔伊洞窟地下一楼'), tip: '怪 126~130 级。入口伊甸塔耳塔城区 (225,254)，补血塔耳塔医院',
    alt: { text: '或去伊甸大陆北方的帕拉火洞窟', place: '帕拉火洞窟', where: at(60053, 15, 65, '帕拉火洞窟'), tip: '怪 126~130 级，入口伊甸大陆北方 (54,150)' } },
  { lo: 131, place: '库塔伊洞窟 2 楼', text: '去库塔伊洞窟地下 2 楼练', where: at(60050, 9, 25, '库塔伊洞窟地下二楼'), tip: '怪 131~135 级',
    alt: { text: '或去帕拉火之星洞窟', place: '帕拉火之星洞窟', where: at(60055, 31, 99, '帕拉火之星洞窟'), tip: '怪 131~135 级，帕拉火洞窟 (55,23) 往里' } },
  { lo: 136, place: '库塔伊洞窟 3~4 楼', text: '去库塔伊洞窟地下 3~4 楼练到满级', where: at(60051, 38, 15, '库塔伊洞窟地下三楼'), tip: '怪 136~140 级。140 级满级（服务端 CHAR_MAXUPLEVEL）',
    alt: { text: '或去帕拉火之眼', place: '帕拉火之眼', where: at(60054, 42, 48, '帕拉火之眼'), tip: '怪 136~140 级，帕拉火之星洞窟往里两层' } },
];

/** 50 级起去哪练：第一条是推荐，第二条（有的话）是备选。50 级以下返回空，用 quest.ts 自己的 guides() */
export function lateGuides(level: number, opts?: { eden?: boolean; dark?: boolean; trans?: number; pure80?: boolean; adult?: boolean; fire?: boolean }): Step[] {
  if (level < 50) return [];
  if (opts?.pure80 && level < 60) {
    const camp = BANDS[0].alt!;
    // 拉多拉要火仪式，去巴那姆的跨区路线还会经过 65 级守门人。
    if (!opts.adult || !opts.fire) return [{...camp,text:'去五兄弟的山寨地下 2 楼练'}];
    return [BANDS.find(b=>b.lo===(level<55?50:55))!,camp];
  }
  if (level >= 140) {
    if ((opts?.trans ?? 0) >= 6) {
      return [{ text: '六转满级：可继续伊甸及后期支线', place: '伊甸园', where: opts?.eden ? at(7000, 105, 96, '伊甸园') : undefined, tip: '已完成六转并满级，无需再去漆黑洞窟转生' }];
    }
    return [{ text: '满级了：去漆黑的洞窟找精灵王转生（或继续做事件）', place: '精灵王', where: at(32021, 31, 28, '精灵王'), tip: '140 级是服务端等级上限（CHAR_MAXUPLEVEL）。转生前要做完这一转的四个精灵任务、抓好守护兽' }];
  }
  if (opts && level >= 90) {
    if (!opts.eden) {
      if (level >= 120) {
        if (opts.pure80) return [{ text: '在泪之海海底南部练级', place: '泪之海海底南部', where: at(817, 135, 420, '泪之海海底南部'), tip: '带上鱼鳃草。洛林洞口没有遇敌，留在海底南部练级。' }];
        return [{ text: '在泪之海海底南部练级', place: '泪之海海底南部', where: at(817, 189, 513, '洛林洞口附近'), tip: '未完成伊甸寻根（81 号）暂不能去伊甸大陆；泪之海海底需吃鱼鳃草' }];
      }
      if (opts.dark) {
        return [{ text: '去漆黑洞窟练级，顺手抓守护兽', place: '漆黑的洞窟', where: at(32004, 42, 29, '漆黑的洞窟地下 4 楼'), tip: '未完成伊甸寻根（81 号）暂不能去伊甸；四个精灵任务已完成，可在漆黑洞窟练级并顺手抓转生守护兽' }];
      }
      return [{ text: '去史东尔洞窟地下 4~6 楼练', place: '史东尔洞窟 4~6 楼', where: at(8004, 49, 20, '史东尔洞窟地下 4 楼'), tip: '未完成四个精灵任务不能进漆黑洞窟，未完成伊甸寻根（81 号）不能去伊甸；先在泪之海练级或补齐前置' }];
    }
    // 纯净端斯洛克只有回城出口。凯菈村守卫还要求 100 级和成人仪式。
    if (opts.pure80 && level < 126) {
      const out: Step[] = [];
      if (level < 100 || !opts.adult) out.push({ text:'去萨伊洛山洞第一层练', place:'萨伊洛山洞',
        where:at(60063,48,85,'萨伊洛山洞第一层'), tip:'从伊甸大陆东方 (96,11) 进洞，怪 90~95 级。100 级且完成成人仪式后可去凯菈村。' });
      else if (level < 112) out.push({ text:'去凯菈村西南边练', place:'凯菈村', where:at(7402,51,120,'凯菈村西南'),
        tip:'怪 101~110 级。从亚伊欧城区 (341,126) 找守卫进村。' });
      else if (level < 120) out.push({ text:'在凯菈村西边练', place:'凯菈村西边', where:at(7402,62,98,'凯菈村西边'),
        tip:'这里有 111~120 级的蒙哥拉斯，也会遇到 101~110 级的怪。' });
      else out.push({ text:'在凯菈村东边练', place:'凯菈村东边', where:at(7402,144,88,'凯菈村东边'),
        tip:'这里有 121~125 级的蒙哥拉斯，也会遇到 101~110 级的怪。' });
      if (opts.dark && level >= 96 && level < 105) out.push(level < 100
        ? BANDS.find(b=>b.lo===96)! : BANDS.find(b=>b.lo===100)!.alt!);
      return out;
    }
    if (level >= 96 && level < 100) {
      const eden90 = BANDS.find(x => x.lo === 90)!;
      const out: Step[] = [{ text: eden90.text, place: eden90.place, where: eden90.where, tip: eden90.tip }];
      if (opts.dark) {
        const dark96 = BANDS.find(x => x.lo === 96)!;
        out.push({ text: '或' + dark96.text, place: dark96.place, where: dark96.where, tip: dark96.tip });
      }
      return out;
    }
  }
  let b = BANDS[0];
  for (const x of BANDS) if (level >= x.lo) b = x;
  const out: Step[] = [{ text: b.text, place: b.place, where: b.where, tip: b.tip }];
  if (b.alt) out.push(b.alt);
  return out;
}
