// 六转前置与六转后任务。20261217 老板定加回；按运行数据（GBK）核实，详见根目录攻略「六转相关」。
// 复用转生任务的结构，避免另抄一份 Ctx；同名道具无法凭名称区分编号的地方在 tip 说明。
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
  return { text:`找第 ${n} 尊巨石像取${'绿蓝红黄'[stage]}珠`, where:at(60101,10,43-2*n,`第 ${n} 尊巨石像`), tip:'按第 1、2、4、8 尊依次领取绿、蓝、红、黄珠。' };
}
const mouseHelp = '赶鼠人带不可思议的贝壳（做过贝壳任务可在卡鲁它那村 71,97 免费补领），从伊甸园区（292,61）进地牢，打野鼠拿大福（20610）。每喂一次老鼠就随机换位。找老鼠可查 8505(11,8)、8506(6,20)、8507(12,15)、8508(13,23)、8509(25,23)、8510(11,8)、8511(15,7)、8512(31,14)，直到它进牢房（24,12）。';
function distinct(c:Ctx,first:number,n:number,name:string) {
  if(!c.palaceCount) return c.count(name);
  return Array.from({length:n},(_,i)=>first+i).filter(id=>c.palaceCount!(id)>0).length;
}
const ler = at(7021, 29, 25, '雷尔');
const chief = at(7506, 17, 21, '首长瑞尔纳');
const researcher = at(7511, 19, 8, '研究者梅屋·塔夫');
const kenasi = at(7521, 15, 16, '可娜丝');
const captain = at(7508, 39, 28, '守卫队队长 涅齐');
const aunt = at(7519, 15, 15, '好心的大妈');
const painter = at(7513, 17, 19, '纱美加');
const houyi = at(8258, 24, 6, '后羿');
const tori = at(7215, 24, 5, '奶妈多莉');
const elements = [
  { power: '地精灵的力量', where: at(60101, 47, 32, '大地精灵'), fight: at(8514, 47, 32, '地精灵（黑暗使者）') },
  { power: '水精灵的力量', where: at(60215, 13, 11, '阿葵丽雅'), fight: at(8515, 13, 11, '水精灵（黑暗使者）') },
  { power: '火精灵的力量', where: at(60313, 29, 15, '沙拉曼达'), fight: at(8516, 29, 15, '火精灵（黑暗使者）') },
  { power: '风精灵的力量', where: at(7449, 62, 27, '弗斯温蒂'), fight: at(8517, 62, 27, '风精灵（黑暗使者）') },
];
// sa75/ler/ler1.arg:57；接 175 时还查 4、81，等级 LV>90，不要求六转。
const elementsOLD = [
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
          return { kind:'doing', step:{ text:mf === 8513 ? '找牢房老鼠，用加料大福换钥匙' : mouse ? '请另一角色赶鼠，'+mouse : '用加料大福换钥匙，没鼠请另一角色赶鼠', where:at(8513,24,12,'牢房老鼠'), tip:(mouse ? mouse+'。' : '')+'老鼠不在时，请已完成成人仪式和伊甸寻根的91级以上角色帮忙。'+mouseHelp } };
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
      if (elements.every((e) => c.has(e.power))) return { kind:'doing', step:{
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
      if (c.end(179) && c.floor !== 8520) return { kind: 'doing', step: { text: '主人官邸入口已改道，碎片补取路线不确定', tip: '179 完成后伊甸园 7000(137,97/98) 优先送 8521；当前魔界之门只摆在 8520。若仍能到 8520，可调查领取；六转要 15 个，当前单机收 5 个' } };
      return { kind: n >= 15 ? 'todo' : 'doing', step: { text: `反复调查魔界之门拿碎片（现有 ${n} 个）`, where: at(8520, 31, 22, '魔界之门'), tip: '六转要 15 个（照原版）。雷尔战后从伊甸园 7000(137,97/98) 进入，调查一次给 1 个 20613；重复分支未要求再战，是否每轮都要重打不确定' } };
    },
  },
  // sa60/hidao2/hidao2.arg、my/beike/xia、my/ruieryasi/shouzhang。
  {
    id: 'lr184', title: '【瑞尔亚斯】贝克的愿望（184 号）', level: 140,
    state: (c) => {
      if (c.end(184)) return { kind: 'done', reward: '随机仙丹（20795~20797）。再找贝克（7,12）领宠物精炼技能书。' };
      const lock = prerequisiteLock(c, [4, 81, 126, 133], 5); if (lock) return lock;
      const beke = at(8007, 7, 12, '贝克');
      if (c.has('惩戒令')) return { kind: 'doing', step: { text: '惩戒令交给贝克', where: beke, tip: '交完再对话领精炼技能书，双击书选择有空技能格的宠物。' } };
      if (c.has('研究书第二章')) return { kind: 'doing', step: { text: '第二章交给首长换惩戒令', where: chief } };
      if (c.now(184)) return { kind: 'doing', step: { text: '通过旋涡，调查远古虾的化石拿第二章', where: at(8113, 66, 15, '远古虾的化石'), tip: '贝克给炼金粉末 ×7，配地、水晶等级 5 左右素材合成欧拓首饰，准备 5 个过旋涡；不够回贝克补粉。前置贝克战 150 级' } };
      return { kind: 'todo', step: { text: '贝克想回瑞尔亚斯', where: beke } };
    },
  },
  {
    id: 'lrBird', title: '【瑞尔亚斯】家书换鸟宠', level: 140,
    state: (c) => {
      // kenasi.arg 的两种结局都记 185，旧存档不能凭它断言拿到了鸟宠。
      if (c.end(185)) return { kind: 'done', reward: '家书已交，兑换机会已结束。存档没有单独记录是否领到鸟宠。' };
      if (!c.now(185)) return { kind: 'locked', step: { text: '六转 80 级完成贝克的愿望，接「研究书第五章」。交家书前先取书，否则错过鸟宠。' } };
      if (!c.has('研究书第五章')) return { kind: 'todo', step: { text: '易错过 · 先调查破旧的书，别单独交家书', where: at(8127, 86, 3, '破旧的书') } };
      if (!c.has('家书')) return { kind: 'doing', step: { text: '保留第五章，按「研究书第五章」流程取得家书' } };
      return { kind: 'doing', step: { text: '两件都带上再找可娜丝，留一个宠物位领取随机鸟宠', where: kenasi } };
    },
  },
  {
    id: 'lr185', title: '【瑞尔亚斯】研究书第五章（185 号）', level: 140,
    state: (c) => {
      if (c.end(185)) {
        if (c.has('研究书第五章')) return { kind: 'doing', step: { text: '第五章交塔夫换技能学习书', where: researcher }, reward: '技能学习书（20835）' };
        return { kind: 'done', reward: '带家书和第五章交可娜丝：随机鸟宠（2760~2763）；只有家书则给第五章' };
      }
      const lock = prerequisiteLock(c, [184]); if (lock) return lock;
      if (!c.now(185)) return { kind: 'todo', step: { text: '向塔夫接取寻找第五章', where: researcher } };
      if (c.has('家书') && c.has('研究书第五章')) return { kind: 'doing', step: { text: '家书和第五章带给可娜丝', where: kenasi, tip: '先拿第五章再交家书，才能领鸟宠；第五章保留，可再交塔夫' } };
      if (c.has('家书')) return { kind: 'doing', step: { text: '先调查破旧的书，拿第五章再回可娜丝', where: at(8127, 86, 3, '破旧的书') } };
      if (c.has('信')) return { kind: 'doing', step: { text: '可娜丝的信交亚曼塔，换家书', where: at(8128, 18, 6, '亚曼塔'), tip: '须是 20836 的信；亚曼塔会移动：8128(38,6)/(70,10)/(86,6)/(18,6)' } };
      if (!c.has('结界之羽')) return { kind: 'doing', step: { text: '晚上找祭祀爱津取结界之羽', where: at(7500, 47, 49, '祭祀爱津'), tip: 'TIME=0；凭羽毛通往黄泉之境' } };
      return { kind: 'doing', step: { text: '找可娜丝取给哥哥的信', where: kenasi } };
    },
  },
  {
    id: 'lr186', title: '【瑞尔亚斯】搜捕窃贼贝特汉（186 号）', level: 140,
    state: (c) => {
      if (c.end(186)) {
        if (c.has('研究书第三章')) return { kind: 'doing', step: { text: '完整第三章交塔夫领骑乘学习同意书', where: researcher, tip: '只接受 20841 完整本，20839/20840 同名残章不行' } };
        return { kind: 'done', reward: '骑乘学习同意书（20808，完整第三章交塔夫）。向杉卓（24,9）补领精炼书或学习鉴定。' };
      }
      const lock = prerequisiteLock(c, [184, 185]); if (lock) return lock;
      if (!c.now(186) || !c.has('搜捕令')) return { kind: c.now(186) ? 'doing' : 'todo', step: { text: '找涅齐领取搜捕令', where: captain } };
      if (c.memo('研究书第三章').some((s) => s.includes('完整'))) return { kind: 'doing', step: { text: '带完整第三章和搜捕令回涅齐', where: captain, tip: '优先交涅齐结 186，再交塔夫；被禁锢的雷尔同样能结标，但会收走第三章，影响领奖' } };
      if (c.has('窃贼的足迹') || c.has('研究书第三章')) return { kind: 'doing', step: { text: '变成窃贼造型，连续找到贝特汉三次拿完整第三章', where: at(8120, 46, 48, '窃贼贝特汉（初始位置）'), tip: '用变身药水 20830 变为 BBI=101530；会移动到 8119(38,5)/(39,69)、8118(17,47)/(92,79)、8117(47,33)/(70,20)、8120(46,48)。三次依次换 1/3→2/3→完整本；章名相同，查看说明' } };
      return { kind: 'doing', step: { text: '带搜捕令找贝特汉取足迹', where: at(8119, 48, 52, '窃贼贝特汉'), tip: '沉睡洞窟怪最高 180 级；掉变身药水的远古猛兽具体位置不确定' } };
    },
  },
  {
    id: 'lr187', title: '【瑞尔亚斯】救治塔蜜提雅（187 号）', level: 140,
    state: (c) => {
      if (c.end(187)) return { kind: 'done', reward: '项链（20852）、塔蜜提雅（2582）' };
      const lock = prerequisiteLock(c, [184, 185]); if (lock) return lock;
      if (!c.now(187)) return { kind: 'todo', step: { text: '好心的大妈请求救治塔蜜提雅', where: aunt } };
      if (c.memo('培植花盆').some((s) => s.includes('盛有鸠桃花'))) return { kind: 'doing', step: { text: '盛有鸠桃花的花盆交给大妈', where: aunt } };
      if (c.has('甘之泪石') || c.has('培植花盆')) return { kind: 'doing', step: { text: '检查花盆说明，盛有鸠桃花可直接交大妈', where: aunt, tip: '婆婆当前直接给 20850 成品花盆和甘之泪石。若是旧版生长中的花盆，去流冰回廊 84(31,24) 迷之人鱼用迷之甘露浇灌；同名花盆阶段不确定时查看说明' } };
      if (c.has('洁素冰晶') && c.has('迷之谷物')) return { kind: 'doing', step: { text: '冰晶和谷物交艾弥婆婆', where: at(7518, 15, 14, '艾弥婆婆') } };
      if (c.has('洁素冰晶')) return { kind: 'doing', step: { text: '带冰晶在无息之境中央打翼龙，找迷之谷物', where: at(7600, 150, 150, '无息之境中央'), tip: '婆婆台词指定 150,150 附近，精确掉落怪位置不确定' } };
      return { kind: 'doing', step: { text: c.floor === 7518 ? '找艾弥婆婆取洁素冰晶' : '先打黄金凯比特，再找艾弥婆婆取冰晶', where: c.floor === 7518 ? at(7518, 15, 14, '艾弥婆婆') : at(7517, 15, 13, '黄金凯比特'), tip: '无息之境 7600(36,98) 进小屋；首次在 7517(15,13) 打黄金凯比特，打赢传到 7518，再找婆婆取冰晶；有冰晶或甘之泪石时入口直接进 7518' } };
    },
  },
  {
    id: 'lr188', title: '【瑞尔亚斯】十三精灵印（188 号）', level: 140,
    state: (c) => {
      if (c.end(188)) return { kind: 'done', reward: '妮提希思给健康手环，母亲给智慧手环' };
      const lock = prerequisiteLock(c, [184]); if (lock) return lock;
      const girl = at(7515, 11, 9, '妮提希思');
      if (!c.now(188)) return { kind: 'todo', step: { text: '妮提希思请求神奇力量', where: girl } };
      if (c.count('精灵印') >= 13) return { kind: 'doing', step: { text: '十三种精灵印交给妮提希思或母亲', where: girl, tip: '须各有 20853~20865 一枚。交妮提希思得健康手环（体力+40），交母亲（18,18）得智慧手环（气力+40），均魅力+5' } };
      if (c.has('慰灵香火')) return { kind: 'doing', step: { text: `祭拜现代波拉岛慰灵碑（精灵印 ${c.count('精灵印')}/13）`, where: at(5540, 227, 294, '慰灵碑（初始位置）'), tip: '每次收一根香火，按缺少的种类给精灵印；石碑会移动，坐标见攻略「六转相关」188 号' } };
      return { kind: 'doing', step: { text: '带神木、硬的皮、火焰草找五十年前的塔利姆换香火', where: at(500, 227, 294, '塔利姆（初始位置）'), tip: '每次各收一件，需反复换；塔利姆也会移动，坐标见攻略「六转相关」188 号' } };
    },
  },
  {
    id: 'lr189', title: '【瑞尔亚斯】醒龙奥义（189 号）', level: 140,
    state: (c) => {
      if (c.end(189)) return { kind: 'done', reward: '随机醒龙宠物（5156~5160）' };
      const lock = prerequisiteLock(c, [31, 184], 5); if (lock) return lock;
      if (!c.now(189)) return { kind: 'todo', step: { text: '向醒龙宣传员拿宣传文件', where: at(40, 15, 13, '醒龙宣传员'), tip: '宣传员会移动，完整地点见攻略' } };
      const beilisi = at(1209, 24, 21, '浿莉丝');
      if (c.has('醒龙奥义的研究报告')) {
        const missing = ['利则诺顿', '扬奇洛斯', '邦浦洛斯', '邦奇诺', '布鲁顿'].filter((name, i) =>
          !c.pets.some(p => p.petId ? p.petId === 91 + i : p.name === name));
        return { kind: 'doing', step: {
          text: missing.length ? `五色人龙还缺${missing.join('、')}（不限等级）` : '带研究报告和五色人龙交给醒龙守护人',
          where: at(1215, 26, 22, '醒龙守护人'),
          tip: '五色人龙各交一只，等级不限。先收主角的，再收在队伙伴未骑乘、未出战的。要留的请先寄存。吉鲁岛 (115,136) 守门人传进普拓洞穴',
        } };
      }
      if (c.has('醒龙奥义的翻译') && c.count('醒龙奥义的片段') >= 5) return { kind: 'doing', step: { text: '翻译和五种片段交浿莉丝换研究报告', where: beilisi, tip: '须 19422~19426 各一片；同名数量不能确认种类' } };
      if (c.has('醒龙奥义的翻译')) return { kind: 'doing', step: { text: `收集五种醒龙奥义片段（${c.count('醒龙奥义的片段')}/5）`, tip: '浿莉丝台词说沙姆岛有带片段的魔兽；片段 19422~19426 的获取脚本未找到，具体掉落地点和条件不确定' } };
      return { kind: 'doing', step: { text: '宣传文件交浿莉丝换翻译', where: beilisi } };
    },
  },
  {
    id: 'lr190', title: '【瑞尔亚斯】纱美加的自画像（190 号）', level: 140,
    state: (c) => {
      if (c.end(190)) return { kind: 'done', reward: '按人物造型给自画像（20873~20884）' };
      const lock = prerequisiteLock(c, [184, 185, 186, 187]); if (lock) return lock;
      if (!c.now(190)) return { kind: 'todo', step: { text: '纱美加缺颜料', where: painter } };
      const colors = ['红色颜料', '黄色颜料', '黑色颜料', '白色颜料', '蓝色颜料'];
      if (colors.every(c.has)) return { kind: 'doing', step: { text: '五色颜料交纱美加', where: painter, tip: '脚本只列出 BBI=100000~100235、每隔 5 的人物造型；其他造型能否交付不确定' } };
      return { kind: 'doing', step: { text: `找迪伊恩换颜料，还缺：${colors.filter((s) => !c.has(s)).join('、')}`, where: at(7509, 27, 47, '迪伊恩'), tip: '收宠物，等级不限：贝洛宝利（大舌头）→红、加比奥→黄、朵洛将恩→黑、格尔希洛→白、布林帖斯→蓝（模板 44/23/88/766/252）；宠物会被收走' } };
    },
  },
  {
    id: 'lr191', title: '【瑞尔亚斯】封印艾斯卓恩（191 号）', level: 140,
    state: (c) => {
      if (c.end(191)) return { kind: 'done', reward: '19400（道具名在当前 itemset6.txt 未查到，不确定）' };
      const lock = prerequisiteLock(c, [184, 185, 187]); if (lock) return lock;
      if (!c.now(191)) return { kind: 'todo', step: { text: '带大妈给的塔蜜提雅和项链接封印任务', where: aunt, tip: '找好心的大妈交回任务宠和项链，领封印卷轴和 8 片鸠桃花的叶子。' } };
      if (!c.has('封印卷轴')) return { kind: 'doing', step: { text: '封印卷轴不在身上，补领方式不确定', tip: '先确认卷轴是否放在伙伴或仓库；不要重复交宠物' } };
      return { kind: 'doing', step: { text: '进入流冰回廊最深处，用卷轴封印艾斯卓恩', where: at(99, 21, 6, '艾斯卓恩'), tip: '入口无息之境 7600(163,149)，带卷轴进 95；99(22,19) 先打守护兽。冰龙 300 级、九只随从 200 级，打赢收卷轴、结 191 并给 19400' } };
    },
  },
  {
    id: 'lm107', title: '【月宫】营救嫦娥（107 号）', level: 140,
    state: (c) => {
      if (c.end(107)) return { kind: 'done', reward: '回后羿处领取狼人（200 号）' };
      const lock = prerequisiteLock(c, [4, 81]); if (lock) return lock;
      if (!c.now(107)) return { kind: 'todo', step: { text: '到月宫向后羿接取密函', where: houyi, tip: '月之幻境 8255(35,61) 月兔收六种元祖月饼 19140~19145 换暝之羽 20630；经红门和皓月之境去月宫' } };
      if (c.has('四界守护')) {
        if (c.floor === 8260 || c.floor === 8261) return { kind: 'doing', step: { text: '带四界守护救出嫦娥', where: at(c.floor, 155, 77, '嫦娥'), tip: '须 NOWEV=107；禁锢骷髅每场 5 只 200 级，打赢随机落点，可能需反复打才能到 8261。嫦娥记完成并送到 8255' } };
        return { kind: 'doing', step: { text: '带四界守护进入封印的迷宫', where: at([8518, 8519, 8520, 8521].includes(c.floor) ? c.floor : 7021, 30, 36, '精神之魂'), tip: '主人官邸传入 8259(18,19)，迷宫野怪 130~140 级；固定禁锢骷髅 200 级' } };
      }
      const souls = ['地之魂', '水之魂', '火之魂', '风之魂'];
      if (souls.every(c.has)) return { kind: 'doing', step: { text: '四魂交后羿换四界守护', where: houyi } };
      const i = souls.findIndex((s) => !c.has(s));
      const wolves = [at(708, 302, 246, '法亚护法'), at(702, 166, 26, '法恩护法'), at(706, 325, 225, '法洛护法'), at(704, 154, 317, '法伊护法')];
      return { kind: 'doing', step: { text: `密函交四护法，还缺${souls[i]}`, where: wolves[i], tip: '四封密函均同名，分别给对应护法换地、水、火、风之魂；护法会移动，完整坐标见攻略。密函、四魂和守护全丢失时才可找后羿补领' } };
    },
  },
  {
    id: 'lm200', title: '【月宫】后羿的狼人谢礼（200 号）', level: 140,
    state: (c) => {
      if (c.end(200)) return { kind: 'done', reward: '随机狼人（1975~1978）' };
      if (!c.end(107)) return { kind: 'locked', step: { text: '先做完营救嫦娥（107 号）' } };
      return { kind: 'doing', step: { text: '带四界守护回后羿处领狼人', where: houyi, tip: '收走四界守护，留宠物空位；若守护丢失，107 完成后的补领方法不确定' } };
    },
  },
  // 运行数据只找到 tori 的 60 号及其 58/59 前置；不凭旧攻略编造缺失的 NPC。
  ...[58, 59].map((n): QuestDef => ({
    id: `ln${n}`, title: `【尼克斯】青蛙国王子（${n} 号，线索不全）`, level: 140,
    state: (c) => {
      if (c.end(n)) return { kind: 'done', reward: '该段奖励不确定；后续为公主的眼泪' };
      return { kind: c.now(n) ? 'doing' : 'locked', step: { text: `${n} 号未找到接取和交付脚本，暂时无法确认前置条件`, tip: '后续 60 号要求 141 级、六转、184/185 完成；运行数据仅多莉 tori 引用 ENDEV=58、NOWEV=59，未找到本段开结标脚本；本段等级、转数、奖励与坐标不确定' } };
    },
  })),
  {
    id: 'ln60', title: '【尼克斯】公主的眼泪（60 号）', level: 140,
    state: (c) => {
      if (c.end(60)) return { kind: 'done', reward: '眼泪（21146，公主感激的眼泪）' };
      if (c.level < 141 || (!c.now(60) && (!c.end(58) || !c.now(59)))) return { kind: 'locked', step: { text: '需 141 级（当前上限 140）、六转、184/185/58 完成、59 进行中' } };
      const lock = prerequisiteLock(c, [184, 185]); if (lock) return lock;
      if (!c.now(60)) return { kind: 'todo', step: { text: '找多莉接任务，领取公主画像', where: tori } };
      if (c.has('公主画像') && c.has('公主的发卡')) return { kind: 'doing', step: { text: '画像和发卡交多莉换眼泪', where: tori } };
      return { kind: 'doing', step: { text: '按公主画像寻找发卡', tip: '多莉说最后在北岛柯尔克村见过发卡；21144 假钻石说明提到引诱恶霸夺回发卡，但获取脚本、NPC 坐标和战斗等级不确定。画像丢失补领也不确定' } };
    },
  },
];
