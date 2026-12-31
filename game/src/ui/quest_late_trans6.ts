// 六转前置与六转后任务。20261217 老板定加回；按运行数据（GBK）核实，详见根目录攻略「六转相关」。
// 复用转生任务的结构，避免另抄一份 Ctx；同名道具无法凭名称区分编号的地方在 tip 说明。
import { shellNeed } from './quest_item_need.ts';
import type { LATE_TRANS_QUESTS } from './quest_late_trans.ts';
type QuestDef = (typeof LATE_TRANS_QUESTS)[number];
type Ctx = Parameters<QuestDef['state']>[0];
const at = (floor: number, x: number, y: number, who: string) => ({ floor, x, y, who });
// 171~175 共用巨石像。真假珠子同名，只有 19555~19558 能按 1→2→4→8 开门。
export function earthCaveStep(c: Pick<Ctx, 'has'|'floor'|'x'|'y'|'palaceCount'>) {
  if (c.floor !== 60101) return c.has('启动石')
    ? { text:'带启动石去巨石像，进地精灵洞窟', where:at(708,229,254,'神秘巨石像（塔耳塔城区）'), tip:'入洞会收走启动石。' }
    : { text:'找塔耳塔战士团的汉斯领启动石', where:at(7129,34,16,'汉斯（塔耳塔战士团）'), tip:'每次重新进洞都要一块启动石。' };
  // 入口区沿地图上下边缘延伸，不能只看横坐标。机关落点 (15,32) 在内侧通道。
  if ((c.x >= 25 && c.y >= 9 && c.y <= 49) || (c.x >= 13 && c.y >= 30 && c.y <= 38)) return;
  const gate = at(60101,22,5,'传送机关');
  if ([19551,19552,19553,19554].some(id => c.palaceCount?.(id)))
    return { text:'拿到了假珠，交给传送机关出洞重来', where:gate, tip:'重新领启动石，按第 1、2、4、8 尊的顺序换珠。' };
  const i = ['石像黄珠','石像红珠','石像蓝珠','石像绿珠'].findIndex(name => c.has(name));
  if (i === 0) return { text:'把石像黄珠交给传送机关', where:gate, tip:'通过机关后继续找大地精灵。' };
  const stage = i < 0 ? 0 : 4-i;
  const n = [1,2,4,8][stage];
  return { text:`找第 ${n} 尊巨石像取${'绿蓝红黄'[stage]}珠`, where:at(60101,10,43-2*n,`神秘巨石像（第 ${n} 尊）`), tip:'按第 1、2、4、8 尊依次领取绿、蓝、红、黄珠。' };
}
function moving(c:Ctx, index:number, floor:number, x:number, y:number, who:string) {
  const [f,u,v]=c.sideSpots?.slice(index*3)??[];
  return f?at(f,u,v,who):at(floor,x,y,who);
}
function distinct(c:Ctx,first:number,n:number,name:string) {
  if(!c.palaceCount) return c.count(name);
  return Array.from({length:n},(_,i)=>first+i).filter(id=>c.palaceCount!(id)>0).length;
}
// lerwarp3.arg 使用 NPCPOINT，喂一次就在九处随机换位。
const mouseHelp = '赶鼠人带不可思议的贝壳（做过贝壳任务可在卡鲁它那村 71,97 免费补领），从伊甸园区（292,61）进地牢，打野鼠拿大福（20610）。每喂一次老鼠就随机换位。找老鼠可查 8505(11,8)、8506(6,20)、8507(12,15)、8508(13,23)、8509(25,23)、8510(11,8)、8511(15,7)、8512(31,14)，直到它进牢房（24,12）。';
const ler = at(7021, 29, 25, '雷尔');
const chief = at(7506, 17, 21, '首长瑞尔纳');
const researcher = at(7511, 19, 8, '研究者梅屋·塔夫');
const kenasi = at(7521, 15, 16, '可娜丝');
const captain = at(7508, 39, 28, '守卫队队长 涅齐');
const aunt = at(7519, 15, 15, '好心的大妈');
const houyi = at(8258, 24, 6, '后羿');
const elements = [
  { power: '地精灵的力量', where: at(60101, 47, 32, '大地精灵'), fight: at(8514, 47, 32, '地精灵（黑暗使者）') },
  { power: '水精灵的力量', where: at(60215, 13, 11, '阿葵丽雅'), fight: at(8515, 13, 11, '水精灵（黑暗使者）') },
  { power: '火精灵的力量', where: at(60313, 29, 15, '沙拉曼达'), fight: at(8516, 29, 15, '火精灵（黑暗使者）') },
  { power: '风精灵的力量', where: at(7449, 62, 27, '弗斯温蒂'), fight: at(8517, 62, 27, '风精灵（黑暗使者）') },
];
// sa75/ler/ler1.arg:57；接 175 时还查 4、81，等级 LV>90，不要求六转。
const lerPrereq = [4, 81, 63, 111, 115, 116, 136, 174, 52];
const events: Record<number, string> = {
  4: '成人仪式', 31: '五兄弟的山寨', 52: '人物五转', 63: '救孙女', 81: '伊甸寻根',
  111: '成为火灵勇士', 115: '风森林的砍伐', 116: '公主的婚事', 126: '海贼王的考验',
  133: '海贼王宝箱', 136: '夕姬的眼泪', 174: '地精灵的威灵石', 175: '伊甸四精灵骨头', 176: '雷尔',
  184: '贝克的愿望', 185: '研究书第五章', 186: '搜捕窃贼贝特汉', 187: '救治塔蜜提雅',
};
function prerequisiteLock(c: Ctx, prerequisites: number[], trans = 6, level = 80) {
  const missing = prerequisites.filter(n => !c.end(n)).map(n => events[n] + '（' + n + '）');
  const need = [c.level < level && `升到 ${level} 级`, (c.trans ?? 0) < trans && `达到 ${trans} 转`,
    missing.length && '完成' + missing.join('、')].filter(Boolean);
  if (need.length) return { kind: 'locked' as const, step: { text: need.join('，') } };
}

function chapterRoute(c:Ctx):ReturnType<QuestDef['state']> {
  const letter = c.palaceCount ? c.palaceCount(20836)>0 : c.has('信');
  const home=c.has('家书'), book=c.has('研究书第五章');
  if(home && book) return {kind:'doing',step:{text:'带家书和第五章一起交可娜丝领一只鸟宠，留一个宠物位',where:kenasi,tip:'仍在黄泉时先回记录点，再前往可娜丝。'}};
  if(!home && !letter) return {kind:'doing',step:{text:'找可娜丝拿给哥哥的信',where:kenasi}};
  if(![8121,8122,8123,8127,8128].includes(c.floor)) {
    if(!c.has('结界之羽')) return {kind:'doing',step:{text:'夜间找祭祀爱津拿结界之羽',where:at(7500,47,49,'祭祀爱津'),tip:'可点日月钟切到夜晚。'}};
    return {kind:'doing',step:{text:'单人使用结界之羽进入黄泉之路',useFeather:true,tip:'取到家书后不要先交，带第五章一起回去才能领鸟宠。'}};
  }
  if(c.floor===8121) return {kind:'doing',step:{text:'单人找守卫进入黄泉之境',where:at(8121,20,27,'守卫')}};
  if(!home && c.floor===8128) return {kind:'doing',step:{text:'交信换家书',where:moving(c,3,8128,18,6,'亚曼塔')}};
  if(home && c.floor===8127) return {kind:'doing',step:{text:'调查破旧的书拿第五章',where:at(8127,86,3,'破旧的书')}};
  if(!c.has('鬼卒掉落的钥匙')) return {kind:'doing',step:{text:'在黄泉之境打小鬼拿钥匙，胜利必掉',where:at(8122,52,90,'黄泉小鬼')}};
  if(!home) {
    const x=c.sideSpots?.[10]??18;
    return {kind:'doing',step:{text:'带钥匙打守卫，进入亚曼塔所在的贼窝',where:at(8122,x<30?11:x<55?36:x<80?68:86,x<30?14:x<55?16:x<80?13:14,'黄泉守卫')}};
  }
  return {kind:'doing',step:{text:'带钥匙打鬼王拿第五章，先别交家书',where:at(8123,86,3,'鬼王')}};
}

export const LATE_TRANS6_QUESTS: QuestDef[] = [
  // sa75/ler/ler1~3、lerwarp1~5、lerpk1~4；eden3 四精灵的 GetItem / EndSetFlg:175。
  {
    id: 't175', title: '【六转前置】伊甸四精灵骨头（175 号）', level: 140,
    state: (c) => {
      if (c.end(175)) return { kind: 'done', reward: '魔法戒LV5（20191）' };
      const lock = prerequisiteLock(c, lerPrereq, 0, 91); if (lock) return lock;
      if (!c.now(175)) return { kind: 'todo', step: { text: '找雷尔接取四精灵力量任务', where: ler, tip: '伊甸园 7000(137,97/98) 进入主人官邸' } };
      const wind = c.pure80 ? 7450 : 7449;
      const [mf,mx,my] = c.sideSpots?.slice(51,54) ?? [];
      const mouse = mf >= 8505 && mf <= 8512 ? `老鼠在地牢 ${mf}（${mx},${my}）` : '';
      if (c.floor === 8513 && c.y < 17 && !c.now(176)) return { kind: 'doing', step: { text: '向亚巴说明雷尔的阴谋，接取 176 号', where: at(8513, 24, 5, '亚巴'), tip: '接取后给加料大福，用来向老鼠换地牢钥匙' } };
      if (c.now(176)) {
        if (c.floor === 8513 && c.y < 17) {
          if (c.palaceCount ? c.palaceCount(20609) : c.has('钥匙')) return { kind: 'doing', step: { text: '用地牢钥匙开牢门', where: at(8513, 23, 16, '牢门'), tip: '必须是 20609 地牢钥匙；同名钥匙不确定，查看道具说明' } };
          if (c.palaceCount && !c.palaceCount(20611)) return { kind: 'doing', step: { text: '找亚巴补领加料大福', where: at(8513, 24, 5, '亚巴') } };
          if (mouse) return { kind:'doing', step:{ text:'请另一角色赶鼠，'+mouse, tip:'喂到老鼠进入牢房后，再用加料大福换钥匙。'+mouseHelp } };
          return { kind:'doing', step:{ text:mf === 8513 ? '找牢房老鼠，用加料大福换钥匙' : '用加料大福换钥匙，没鼠请另一角色赶鼠', where:at(8513,24,12,'老鼠'), tip:mouseHelp } };
        }
        const bones = distinct(c,20605,4,'骨头');
        if (bones >= 4) {
          const here = elements.find(e => e.where.floor === c.floor);
          const where = here?.where ?? at(wind,62,27,'弗斯温蒂');
          return { kind:'doing', step:{ text:'四种骨头交给' + where.who + '换戒指', where, tip:'四位精灵都能收齐四种骨头，留一个道具空位。' } };
        }
        const next = elements.find((e,i)=>c.palaceCount ? !c.palaceCount(20605+i) : e.fight.floor===c.floor || e.where.floor===c.floor) ?? elements[0];
        if (next === elements[0] && c.floor !== 8514) {
          const step = earthCaveStep(c);
          if (step) return { kind:'doing', step };
        }
        return { kind: 'doing', step: { text: `分别驱逐地、水、火、风精灵体内的黑暗使者（骨头 ${bones}/4）`, where: next.fight, tip: '每场 10 个 140 级黑暗使者，各给一种骨头。从对应精灵入口进入受控地图，先后不限。' } };
      }
      const ready = elements.every((e) => c.has(e.power));
      if (ready && mouse && c.pure80) {
        // 单人要在交出力量前赶鼠。入狱后无法从牢房走回外间。
        const shell = shellNeed(c);
        const feed = c.palaceCount?.(20610);
        const tip = '先把老鼠赶进牢房，再交力量给雷尔。另有角色在外帮忙时才可先入牢。'+mouseHelp;
        return {kind:'doing',step:{
          ...(shell ? shell.step : { text:feed?'喂老鼠大福，赶到牢房后找雷尔':'去老鼠身边打野鼠拿大福，再喂给它', where:at(mf,mx,my,'老鼠') }),
          tip:(shell && 'tip' in shell.step ? shell.step.tip : '')+tip, alternate:at(8518,29,25,'雷尔'),
        }};
      }
      if (ready) return { kind:'doing', step:{
        text:mf === 8513 ? '老鼠已进牢房，交四种力量给雷尔' : '先自己或请人赶鼠，再交雷尔',
        where:at(8518,29,25,'雷尔'),
        tip:(mouse ? mouse+'。' : '')+'交四种力量会进牢房。可先自行赶鼠，也可请完成成人仪式和伊甸寻根的91级以上另一角色帮忙。'+mouseHelp+'准备好后找雷尔，入牢再向亚巴领加料大福换钥匙。',
      } };
      const next = elements.find((e) => !c.has(e.power))!;
      if (next === elements[0]) {
        const step = earthCaveStep(c);
        if (step) return { kind:'doing', step };
      }
      // 两位精灵先检查主角背包。装备栏里的戒指不算，会再次触发赠戒对白。
      const ring = next === elements[1] && c.end(112) ? '水魔法戒指3'
        : next === elements[2] && c.level > 100 && c.end(110) ? '火魔法戒指3' : '';
      if (c.pure80 && ring) {
        const count = c.palaceCount?.(next === elements[1] ? 20180 : 20177) ?? c.count(ring);
        if (count === 1 && c.equipped?.(ring))
          return { kind:'doing', step:{ text:'先把'+ring+'卸回背包，再借'+next.power, tip:'精灵只检查主角背包。先留一个空位，卸下戒指再对话。' } };
        if (!count) return { kind:'doing', step:{ text:'先领魔法戒指3，再对话借'+next.power, where:next.where, tip:'第一次对话会补发戒指，放在主角背包，再找同一位精灵借力量。' } };
      }
      return { kind: 'doing', step: { text: `向四精灵借力量：还缺${next.power}`, where: next === elements[3] ? { ...next.where, floor:wind } : next.where, tip: `地 60101(47,32)、水 60215(13,11)、火 60313(29,15)、风 ${wind}(62,27)，四种都要拿` } };
    },
  },
  {
    id: 't176', title: '【六转前置】雷尔（176 号）', level: 140,
    state: (c) => {
      if (c.end(176)) return { kind: 'done', reward: '哈利恩斯（2515，1 级）；开放碎片收集' };
      const lock = prerequisiteLock(c, lerPrereq, 0, 91); if (lock) return lock;
      if (!c.now(175) && !c.end(175)) return { kind: 'todo', step: { text: '先找雷尔开启 175 号', where: ler } };
      if (!c.now(176) && c.end(175)) return { kind: 'locked', step: { text:'已交齐骨头，但缺少亚巴的委托记录', tip:'175 号已完成，无法重复入狱。请先重新登录核对任务进度。' } };
      if (!c.now(176)) return { kind: 'doing', step: { text: '交四种力量入狱后找亚巴接任务', requires: 't175', tip: '先照 175 号收齐四种力量交雷尔，才能进入地牢' } };
      if (!c.end(175)) return { kind: 'doing', step: { text: '先脱离地牢、收齐四种骨头，完成 175 号', requires:'t175', tip: '导航和赶鼠方法见「伊甸四精灵骨头」任务' } };
      if (c.floor === 8520) return { kind: 'doing', step: { text: '调查魔界之门，领取哈利恩斯', where: at(8520, 31, 22, '魔界之门'), tip: '留一个宠物空位；此处 EndSetFlg:176' } };
      return { kind: 'doing', step: { text: '回主人官邸打败雷尔', where: at(8519, 29, 25, '雷尔'), tip: '伊甸园 7000(137,97/98) 进；雷尔 200 级、魔界之门 200 级，另有骷髅龙和黑暗使者。打赢到 8520，再调查魔界之门领奖' } };
    },
  },
  // ler7/8.arg:8~13。运行数据的魔界之门是 changeevent；重复领取分支没有战斗条件。
  {
    id: 'tshards', title: '【六转前置】魔界之门的碎片（可重复）', level: 140,
    state: (c) => {
      const n = c.count('魔界之门的碎片');
      if ((c.trans ?? 0) >= 6) return { kind: 'done', reward: '已六转（交了 15 个魔界之门的碎片）' };
      const lock = prerequisiteLock(c, [175, 176], 0, 91); if (lock) return lock;
      const text = n >= 15 ? `已备齐六转碎片（现有 ${n} 个），前往可再领` : `调查魔界之门拿碎片（${n}/15）`;
      return { kind: n >= 15 ? 'todo' : 'doing', step: { text, where: at(8520, 31, 22, '魔界之门'), tip: '六转要 15 个（照原版）。雷尔战后从伊甸园 7000(137,97/98) 进入，调查一次给 1 个 20613；重复领取无需再战' } };
    },
  },
  // sa60/hidao2/hidao2.arg、my/beike/xia、my/ruieryasi/shouzhang。
  {
    id: 'lr184', title: '【瑞尔亚斯】贝克的愿望（184 号）', level: 140,
    state: (c) => {
      if (c.end(184)) return { kind: 'done', reward: '开启瑞尔亚斯后续剧情，获得通用来吉卡一张' };
      const lock = prerequisiteLock(c, [4, 81, 126, 133], 5); if (lock) return lock;
      const beke = at(8007, 7, 12, '贝克');
      if (c.has('惩戒令')) return { kind: 'doing', step: { text: '惩戒令交给贝克', where: beke } };
      if (c.has('研究书第二章')) return { kind: 'doing', step: { text: '第二章交给首长换惩戒令', where: chief } };
      if (c.now(184)) return { kind: 'doing', step: { text: '通过旋涡，调查远古虾的化石拿第二章', where: at(8113, 66, 15, '远古虾的化石'), tip: '贝克给炼金粉末 ×7，配地、水晶等级 5 左右素材合成欧拓首饰，准备 5 个过旋涡；不够回贝克补粉。前置贝克战 150 级' } };
      return { kind: 'todo', step: { text: '贝克想回瑞尔亚斯', where: beke } };
    },
  },
  {
    id: 'lrBird', title: '【瑞尔亚斯】家书换鸟宠', level: 140,
    state: (c) => {
      if (c.end(185)) {
        if (c.birdPaid) return {kind:'done',reward:'已领取一只任务鸟宠'};
        if (c.birdPaid == null) return {kind:'done',reward:'家书已交，尚未取得单独的领鸟记录。'};
        if (!c.end(184) || (c.trans??0)<6 || c.level<80) return {kind:'locked',step:{text:'完成贝克的愿望后，六转80级可补领鸟宠'}};
        return {kind:'doing',step:{text:'找可娜丝补领一只1级鸟宠',where:kenasi,tip:'主角留一个宠物位。只补一次，不收第五章。'}};
      }
      if (!c.now(185)) return { kind: 'locked', step: { text: '六转 80 级完成贝克的愿望，接「研究书第五章」。先取书再交家书，任务鸟和神社同名鸟按实际编号区分。' } };
      return chapterRoute(c);
    },
  },
  {
    id: 'lr185', title: '【瑞尔亚斯】研究书第五章（185 号）', level: 140,
    state: (c) => {
      if (c.end(185)) {
        if (c.has('研究书第五章')) return { kind: 'doing', step: { text: '第五章交塔夫换宠技罐头', where: researcher }, reward: '旅程伙伴2宠技罐头' };
        return { kind: 'done', reward: c.birdPaid === false ? '家书已交，可找可娜丝补领鸟宠' : '家书已交，领鸟进度见「家书换鸟宠」' };
      }
      const lock = prerequisiteLock(c, [184]); if (lock) return lock;
      if (!c.now(185)) return { kind: 'todo', step: { text: '向塔夫接取寻找第五章', where: researcher } };
      return chapterRoute(c);
    },
  },
  {
    id: 'lr186', title: '【瑞尔亚斯】搜捕窃贼贝特汉（186 号）', level: 140,
    state: (c) => {
      if (c.end(186)) {
        if (c.has('研究书第三章')) return { kind: 'doing', step: { text: '完整第三章交塔夫，解锁全队集市查货', where: researcher, tip: '只收完整本，同名残章不能交。仍可领罗多克雷骑证，现已免证。' } };
        if (c.scout === false) return { kind:'doing', step:{ text:'到塔夫处核对完整第三章，补开集市查货', where:researcher, tip:'寄存过先取回。旧档遗失可补领一次，残章不能交。' } };
        return { kind: 'done', reward: '罗多克雷骑证和全队集市查货。探索奖励中查已到访村庄本轮货物，到摊位购买。' };
      }
      const lock = prerequisiteLock(c, [184, 185]); if (lock) return lock;
      if (!c.now(186) || !c.has('搜捕令')) return { kind: c.now(186) ? 'doing' : 'todo', step: { text: '找涅齐领取搜捕令', where: captain } };
      if (c.has('研究书第三章')) return { kind: 'doing', step: { text: '带完整第三章和搜捕令回涅齐', where: captain, tip: '先交涅齐或被禁锢的雷尔结 186，再带完整第三章找塔夫领奖' } };
      if (c.has('窃贼的足迹') || c.memo('研究书第三章').length > 0) {
        const target = moving(c,4,8120,46,48,'窃贼贝特汉');
        if (c.gfx!==101530 && !c.has('变身药水')) return {kind:'doing',step:{text:'带搜捕令在沉睡洞窟打远古猛兽拿变身药水',where:target,tip:'沉睡洞窟 8116～8120 都能打，打赢目标怪必掉。到贝特汉身边再使用。'}};
        return {kind:'doing',step:{text:c.gfx===101530?'保持变身追踪贝特汉，拿完整第三章':'走到贝特汉身边，用变身药水再对话',where:target,tip:'每次对话后跟随新坐标。药效一分钟，失效可重新打。'}};
      }
      return {kind:'doing',step:{text:'带搜捕令找贝特汉取足迹',where:at(8119,48,52,'窃贼贝特汉')}};
    },
  },
  {
    id: 'lr187', title: '【瑞尔亚斯】救治塔蜜提雅（187 号）', level: 140,
    state: (c) => {
      if (c.end(187)) return { kind: 'done', reward: '项链（20852）、塔蜜提雅（2582）' };
      const lock = prerequisiteLock(c, [184, 185]); if (lock) return lock;
      if (!c.now(187)) return { kind: 'todo', step: { text: '好心的大妈请求救治塔蜜提雅', where: aunt } };
      const pots = c.memo('培植花盆');
      if (pots.some(s => s.includes('盛有鸠桃花'))) return { kind: 'doing', step: { text: '盛有鸠桃花的花盆交给大妈', where: aunt, tip: '留一个空宠位。交花时会一并收回随身的甘之泪石。' } };
      if (pots.some(s => s.includes('迷之谷物'))) {
        if (!c.has('甘之泪石')) return { kind: 'doing', step: { text: '带旧花盆找艾弥婆婆补领甘之泪石', where: c.floor === 7518 ? at(7518, 15, 14, '艾弥婆婆') : at(7517, 15, 13, '黄金凯比特'), tip: '从无息之境（36,98）进小屋，打赢黄金凯比特后找婆婆。保留花盆原来的生长阶段。' } };
        return { kind: 'doing', step: { text: c.has('迷之甘露') ? '找迷之人鱼浇灌旧花盆' : '带甘之泪石在流冰回廊上层打迷之甘露', where: at(84, 31, 24, '迷之人鱼'), tip: '打古瓜或西顿克尔取得甘露，交给迷之人鱼浇灌，直到花盆盛有鸠桃花。' } };
      }
      if (c.has('培植花盆')) return { kind: 'doing', step: { text: '检查花盆说明，盛有鸠桃花可直接交大妈', where: aunt, tip: '旧版生长中的花盆，去流冰回廊 84(31,24) 迷之人鱼用迷之甘露浇灌。' } };
      if (c.has('甘之泪石')) return { kind: 'doing', step: { text: '带甘之泪石找艾弥婆婆补领盛有鸠桃花的花盆', where: at(7518, 15, 14, '艾弥婆婆'), tip: '留一个道具空位，不用再打迷之谷物。' } };
      if (c.has('洁素冰晶') && c.has('迷之谷物')) return { kind: 'doing', step: { text: '冰晶和谷物交艾弥婆婆', where: at(7518, 15, 14, '艾弥婆婆') } };
      if (c.has('洁素冰晶')) return { kind: 'doing', step: { text: '带冰晶在无息之境中央打翼龙，找迷之谷物', where: at(7600, 150, 150, '无息之境中央'), tip: '带洁素冰晶，在（140,120）至（210,180）范围击败德古德贝特必得，拿到即停。' } };
      return { kind: 'doing', step: { text: c.floor === 7518 ? '找艾弥婆婆取洁素冰晶' : '先打黄金凯比特，再找艾弥婆婆取冰晶', where: c.floor === 7518 ? at(7518, 15, 14, '艾弥婆婆') : at(7517, 15, 13, '黄金凯比特'), tip: '无息之境 7600(36,98) 进小屋；首次在 7517(15,13) 打黄金凯比特，打赢传到 7518，再找婆婆取冰晶；有冰晶或甘之泪石时入口直接进 7518' } };
    },
  },
  {
    id: 'lr188', title: '【瑞尔亚斯】十三精灵印（188 号）', level: 140,
    state: (c) => {
      if (c.end(188)) return { kind: 'done', reward: '培养筛选第二档资格' };
      const lock = prerequisiteLock(c, [184]); if (lock) return lock;
      const girl = at(7515, 11, 9, '妮提希思');
      if (!c.now(188)) return { kind: 'todo', step: { text: '妮提希思请求神奇力量', where: girl } };
      const seals=distinct(c,20853,13,'精灵印');
      if(seals>=13) return {kind:'doing',step:{text:'交给妮提希思或母亲，取得培养筛选第二档资格',where:girl,alternate:at(7515,18,18,'找母亲')}};
      if(c.has('慰灵香火')) return {kind:'doing',step:{text:`跟随慰灵碑祭拜（精灵印 ${seals}/13）`,where:moving(c,6,5540,227,294,'慰灵碑'),tip:'每次换一个缺少的印。香火能用到最后一枚，身上给印留足空位。'}};
      return {kind:'doing',step:{text:'带神木、硬的皮、火焰草各一件，找五十年前的塔利姆换香火',where:moving(c,5,500,227,294,'塔利姆')}};
    },
  },
  {
    id: 'lr189', title: '【瑞尔亚斯】醒龙奥义（189 号）', level: 140,
    state: (c) => {
      if (c.end(189)) {
        const names = ['利则诺顿','扬奇洛斯','邦奇诺','布鲁顿','邦浦洛斯'];
        const left = names.filter((_, i) => !c.end([196,197,198,199,201][i]));
        return { kind:'done', reward: left.length
          ? '首次可自选一只醒龙。五转80级起，完成184号后可找醒龙守护人（1215，26,22），其余颜色各交一只原名、未培养、无装备的休息人龙换一次。还缺' + left.join('、')
          : '五色醒龙已集齐，每种只能兑换一次。' };
      }
      const lock = prerequisiteLock(c, [31, 184], 5); if (lock) return lock;
      if (!c.now(189)) return { kind: 'todo', step: { text: '向醒龙宣传员拿宣传文件', where: moving(c,7,40,15,13,'醒龙宣传员'), tip: '按最新位置找宣传员' } };
      const beilisi = at(1209, 24, 21, '浿莉丝');
      if (c.has('醒龙奥义的研究报告')) {
        const missing = ['利则诺顿', '扬奇洛斯', '邦浦洛斯', '邦奇诺', '布鲁顿'].filter((name, i) =>
          !c.pets.some(p => p.petId ? p.petId === 91 + i : p.name === name));
        return { kind: 'doing', step: {
          text: missing.length ? `五色人龙还缺${missing.join('、')}（交未培养的休息宠）` : '带研究报告和五色人龙交给醒龙守护人',
          where: at(1215, 26, 22, '醒龙守护人'),
          tip: '首次交五色人龙各一只，自选一只醒龙。限未升级、未转生、原名无装备的休息宠。先收主角的，再收在队伙伴未骑乘、未出战的。要留的请先寄存。吉鲁岛 (115,136) 守门人传进普拓洞穴',
        } };
      }
      if(c.palaceCount?c.palaceCount(19421):c.has('醒龙奥义的翻译')) {
        const pieces=distinct(c,19422,5,'醒龙奥义的片段');
        if(pieces>=5) return {kind:'doing',step:{text:'翻译和五种片段交浿莉丝换研究报告',where:beilisi}};
        return {kind:'doing',step:{text:`带翻译打沙姆岛五种魔兽（片段 ${pieces}/5）`,where:at(400,75,55,'沙姆岛北部'),tip:'五种片段每种一份，击败对应魔兽必掉，齐了自动停。'}};
      }
      return { kind: 'doing', step: { text: '宣传文件交浿莉丝换翻译', where: beilisi } };
    },
  },
  {
    id: 'lr191', title: '【瑞尔亚斯】封印艾斯卓恩（191 号）', level: 140,
    state: (c) => {
      if (c.end(191)) return { kind: 'done', reward: '通用来吉卡，永久解锁神社同档补缺和积分装备心愿。同池同档重复件可换缺件，积分保底补到同档时优先给心愿。' };
      const lock = prerequisiteLock(c, [184, 185, 187]); if (lock) return lock;
      if (!c.now(191) && c.palaceCount && !c.palaceCount(20852)) return { kind:'doing', step:{ text:'找好心的大妈补领遗失的项链',where:aunt } };
      if (!c.now(191)) return { kind: 'todo', step: { text: '带大妈给的塔蜜提雅和项链接封印任务', where: aunt, tip: '交回原名、卸装的休息任务宠与项链，领卷轴和8片叶子。已遗失任务宠可带项链补领一次。' } };
      if (!c.has('封印卷轴')) return { kind: 'doing', step: { text:'回好心的大妈处补领封印卷轴',where:aunt,tip:'无需再次交宠物和项链。' } };
      return { kind: 'doing', step: { text: '进入流冰回廊最深处，用卷轴封印艾斯卓恩', where: at(99, 21, 6, '艾斯卓恩'), tip: '入口无息之境 7600(163,149)，带卷轴进 95；99(22,19) 先打守护兽。冰龙 300 级、九只随从 200 级，打赢收卷轴、结 191 并给来吉卡（通用）' } };
    },
  },
  {
    id: 'lm107', title: '【月宫】营救嫦娥', level: 140,
    state: (c) => {
      const st = c.palace ?? 0;
      if (c.end(213) || c.end(200) || (st & 8)) return { kind:'done', reward:'已救出嫦娥，谢礼见后羿任务。' };
      const lock = prerequisiteLock(c, [4,81]); if (lock) return lock;
      const count = c.palaceCount ?? (() => 0);
      const chef = at(6004,19,15,'圆煮');
      const rabbit = at(8255,35,61,'月兔');
      const has = (id:number,name:string) => c.palaceCount ? count(id)>0 : c.has(name);
      if (!c.now(213)) {
        if (c.floor === 8258 || has(20630,'暝之羽'))
          return {kind:'todo',step:{text:'经红门和皓月之境到月宫接取四封密函',where:houyi,tip:'离开幻境后，可向圆煮批量制作入场用的神奇月饼。'}};
        const missing = (st & 2) ? 0 : Array.from({length:6},(_,i)=>19140+i).filter(id=>!count(id)).length;
        if (!missing && c.floor===8255) return {kind:'doing',step:{text:st&2?'找月兔补领暝之羽':'交六种元祖月饼换暝之羽',where:rabbit}};
        const entry = has(2210,'神奇的月饼');
        if (!missing && entry) return {kind:'doing',step:{text:'双击神奇的月饼进入月之幻境，找月兔领取暝之羽',where:rabbit}};
        const n=missing+(entry?0:1);
        const tip='六转自愿支线，首次救出嫦娥可领一只 1 级怀沃夫。每份粉、蒜、大福各一，2万石币。';
        if (!(st&1)) return {kind:'todo',step:{text:'找圆煮开启月宫备料，缺 '+missing+' 种元祖月饼'+(entry?'':'和入场月饼'),where:chef,tip}};
        for (const [id,label,x,y] of [[2207,'苦涩的调味粉',10,61],[2208,'辛辣的大蒜',26,57]] as const)
          if (count(id)<n) return {kind:'doing',step:{text:'梦幻洞窟一层打'+label+' '+count(id)+'/'+n,where:at(41,x,y,label),tip:'在指定位置原地遇敌，胜利必掉，够数即停。'}};
        if (count(12821)<n) return {kind:'doing',step:{text:'补购食材，批量料理大福 '+count(12821)+'/'+n,where:at(6009,27,16,'奇努伊道具店'),tip:'点一键购大福食材，米、豆、糖各一份，用宠物料理必成。'}};
        return {kind:'doing',step:{text:'找圆煮批量制作 '+n+' 份月饼，准备 '+2*n+' 万石币',where:chef,tip}};
      }
      if (has(19154,'四界守护')) {
        if(c.floor===8261) return {kind:'doing',step:{text:'带四界守护救出嫦娥',where:at(8261,155,77,'嫦娥')}};
        if(c.floor===8260) {
          const x=c.x<156?149:162, y=c.y<77?70:83;
          return {kind:'doing',step:{text:'击败禁锢骷髅 '+Math.min(3,st>>8)+'/3',where:at(8260,x,y,'禁锢骷髅'),tip:'每战五只200级。前两胜随机传送，第三胜必到嫦娥身边。'}};
        }
        return {kind:'doing',step:{text:'带四界守护进入封印的迷宫',where:at([8518,8519,8520,8521].includes(c.floor)?c.floor:7021,30,36,'精神之魂'),tip:'主人官邸传入封印迷宫。禁锢骷髅第三胜必到嫦娥身边。'}};
      }
      if(st&4) return {kind:'doing',step:{text:'找后羿补领四界守护',where:houyi}};
      const souls = ['地之魂','水之魂','火之魂','风之魂'];
      const done=souls.map((name,i)=>has(19150+i,name));
      if(done.every(Boolean)) return {kind:'doing',step:{text:'四魂交后羿换四界守护',where:houyi}};
      const i=done.indexOf(false);
      const wolves=[at(708,302,246,'法亚护法'),at(702,166,26,'法恩护法'),at(706,325,225,'法洛护法'),at(704,154,317,'法伊护法')];
      if(c.palaceCount && !count(19146+i)) return {kind:'doing',step:{text:'找后羿补领'+(st&(16<<i)?souls[i]:wolves[i].who+'的密函'),where:houyi}};
      return {kind:'doing',step:{text:'送密函换'+souls[i]+'（'+done.filter(Boolean).length+'/4）',where:wolves[i],tip:souls.map((n,j)=>n+(done[j]?'✓':'未取')).join('、')+'。护法会移动，遗失物品找后羿。'}};
    },
  },
  {
    id:'lm200', title:'【月宫】后羿的谢礼（200 号）',level:140,
    state:c=>{
      if((c.palace??0)&8) return {kind:'done',reward:'已领取 1 级怀沃夫，开放神社积分补抽。'};
      if(!c.end(213) && !c.end(200)) return {kind:'locked',step:{text:'先完成营救嫦娥'}};
      const lock=prerequisiteLock(c,[4,81]); if(lock) return lock;
      return {kind:'doing',step:{text:c.end(200)?'回后羿处补领 1 级怀沃夫':'带四界守护找后羿领取 1 级怀沃夫',where:houyi,tip:'主角留一个空宠位，守护遗失可找后羿补领。'}};
    },
  },
];
