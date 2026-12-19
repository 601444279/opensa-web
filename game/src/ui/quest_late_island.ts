import { itemNeed, shellNeed } from './quest_item_need.ts';
// 任务面板：第一个岛（萨伊那斯）、第二个岛（加鲁卡）上 50 级以后能做的事件和支线。
// 内容照 后期事件攻略-第一二岛.md 整理，数据全部出自服务端 upstream/_run/gmsv/data/npc（GBK）：
// 事件脚本（changeevent）的条件、给收的道具、坐标是 .create 里 NPC 的真实站格（borncenter）。
// 类型和 at() 跟 quest.ts 同形（quest.ts 没导出，这里抄一份）；接线由 quest.ts 那边把 LATE_ISLAND_QUESTS 并进 QUESTS。

interface Where { floor: number; x: number; y: number; who: string }
interface Step { text: string; where?: Where; tip?: string; /** 练级点的短名（“先在村外练到 10 级”） */ place?: string }
type Kind = 'doing' | 'todo' | 'done' | 'locked';
interface QState { kind: Kind; step?: Step; reward?: string }
interface Ctx { end: (n: number) => boolean; now: (n: number) => boolean; has: (name: string) => boolean; count: (name: string) => number; pets: { name: string; shown: string; level: number }[]; memo: (name: string) => string[]; level: number; floor: number; x: number; y: number; hp: number; maxHp: number; learnride: number; gold: number; name: string; companion: { name: string; joined: boolean; floor: number; x: number; y: number } | null; seen: (who: string) => boolean; /** 哪个伙伴身上有这件道具（名字），都没有给 '' */ compHas: (name: string) => string }
interface QuestDef { id: string; title: string; level: number; state: (c: Ctx) => QState }

const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });
/** 道具表里有些名字两栏写法不一样（“大地之羽[地]” / “大地之羽 [地]”），两种都认 */
const hasAny = (c: Ctx, ...names: string[]) => names.some((n) => c.has(n));
/** 人在不在这几张图里（迷宫按楼层编号连号的，给起止） */
const inFloors = (c: Ctx, lo: number, hi: number) => c.floor >= lo && c.floor <= hi;

const G = '【加鲁卡】';

// 加鲁卡巡回全岛活动（JOT）：询问台报名拿通过证明石，12 个检查站各对检查员说看板上的答案，证明石说明变成“通过第N检查点”。
// 做过送花送贝壳（2 号）的走 B 路线，没做过的走 A 路线（检查员脚本里 ENDEV=2 判 B 方案）。
// 检查员坐标：jaruga/event 的 .create；答案：oev_N / oev_Nb 的 KeyWord。12-17 起 fix_errands 也把 JOT 缩成过 3 站就能领奖。
const JOT_A: [Where, string][] = [
  [at(3000, 99, 64, '检查员 A-1'), '近藏'],
  [at(3100, 83, 85, '检查员 A-2'), '逃走呼拔拔的骨头'],
  [at(20105, 25, 49, '检查员 A-3'), '美容师'],
  [at(20702, 43, 23, '检查员 A-4'), '20000'],
  [at(20406, 27, 42, '检查员 A-5'), '萨顿'],
  [at(4000, 63, 66, '检查员 A-6'), '吉萨拉奇'],
  [at(20301, 238, 118, '检查员 A-7'), '毒香菇'],
  [at(3200, 75, 59, '检查员 A-8'), '贝鲁卡'],
  [at(3300, 50, 36, '检查员 A-9'), '吉德'],
  [at(20507, 56, 51, '检查员 A-10'), '阿民'],
  [at(20601, 5, 11, '检查员 A-11'), '科巴尔特'],
  [at(3400, 69, 61, '检查员 A-12'), '克克尔'],
];
const JOT_B: [Where, string][] = [
  [at(200, 577, 392, '检查员 B-1'), '卡拉卡利'],
  [at(200, 403, 252, '检查员 B-2'), '在卡坦有梦德'],
  [at(200, 208, 490, '检查员 B-3'), '硬的枪'],
  [at(200, 325, 507, '检查员 B-4'), '美容师'],
  [at(200, 472, 750, '检查员 B-5'), '吉鲁岛'],
  [at(200, 169, 927, '检查员 B-6'), '吉萨拉奇'],
  [at(20601, 23, 44, '检查员 B-7'), '布伊比'],
  [at(20505, 46, 22, '检查员 B-8'), '卡鲁那'],
  [at(20301, 72, 14, '检查员 B-9'), '卡达鲁卡斯'],
  [at(20403, 26, 31, '检查员 B-10'), '卡那'],
  [at(20703, 7, 6, '检查员 B-11'), '睡眠不足'],
  [at(20105, 31, 33, '检查员 B-12'), '卡克尔'],
];

export const LATE_ISLAND_QUESTS: QuestDef[] = [
  // ───────────── 第一个岛（萨伊那斯） ─────────────
  {
    // 37/38 号（extra/event/marju*）：马祖 1300(70,51) 50 级以上给邮寄物 → 水田家旁的迷宫送到卡伊特 119(97,88)，换切绳石（EndSetFlg 37）
    // → 回马祖领随机一把马祖的斧头/矛/棍棒（ACCEPT 38）。迷宫入口 100(549,638) 进 120，守卫 120(19,15) 要 50 级、不能组队
    id: 'l37', title: '马祖的邮寄物（37、38 号）', level: 50,
    state: (c) => {
      const mazu = at(1300, 70, 51, '马祖');
      if (c.end(38)) return { kind: 'done', reward: '马祖的斧头 / 马祖的矛 / 马祖的棍棒（随机一把）' };
      if (c.end(37)) return { kind: 'doing', step: { text: '回霍特尔村找马祖领谢礼', where: mazu, tip: '切绳石留着：迷宫里的宝袋用它能开出武器，丢了找卡伊特再要' } };
      if (c.has('邮寄物')) return inFloors(c, 118, 122)
        ? { kind: 'doing', step: { text: '穿过迷宫把邮寄物交给卡伊特', where: at(119, 97, 88, '卡伊特'), tip: '路线：122 迷宫 → 118 → 119；迷宫怪 30~50 级' } }
        : { kind: 'doing', step: { text: '去水田家旁的迷宫送邮寄物', where: at(120, 19, 15, '迷宫守卫'), tip: '守卫要 50 级、一个人进（不能组队）' } };
      if (c.level < 50) return { kind: 'locked', step: { text: '50 级以后找霍特尔村的马祖' } };
      return { kind: 'todo', step: { text: '找霍特尔村的马祖帮忙送信', where: mazu } };
    },
  },
  {
    // 41/42 号（sainasu/event/genou_*、event12）：玄黄入口 100(278,325) 要 70 级、做完成人仪式、不能组队 → 11201。
    // 最底层 11215 威尔(10,10) 接 41 → 姆哈萨 100(346,356) 接 42 → 盗贼基地最底层梦德族长 11107(24,6) 给风的竖琴（结 41）
    // → 回威尔给风的锁（结 42）。玄黄里怪 54~66 级
    id: 'l41', title: '玄黄的风之竖琴（41、42 号）', level: 70,
    state: (c) => {
      const will = at(11215, 10, 10, '威尔');
      const gate = at(100, 278, 325, '玄黄入口守卫');
      if (c.end(42)) return { kind: 'done', reward: '风的竖琴 [风]（滋润的精灵 Lv2）、风的锁 [风]（魅 +3），魅力共 +2' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (c.end(41)) return { kind: 'doing', step: { text: '带风的竖琴回玄黄最底层找威尔', where: inFloors(c, 11201, 11215) ? will : gate } };
      if (c.now(42)) return { kind: 'doing', step: { text: '去盗贼基地最底层找梦德族长', where: at(11107, 24, 6, '梦德族长'), tip: '基地入口在 100(443,127)，对盗贼说“在卡坦有梦德”' } };
      if (c.now(41)) return { kind: 'doing', step: { text: '出玄黄找姆哈萨问竖琴的事', where: at(100, 346, 356, '姆哈萨') } };
      if (c.level < 70) return { kind: 'locked', step: { text: '70 级以后进玄黄找威尔' } };
      return { kind: 'todo', step: { text: '进玄黄一路走到最底层找威尔', where: inFloors(c, 11201, 11215) ? will : gate, tip: '入口守卫要 70 级、一个人进；6 楼看守人 11206(5,36) 另给风的手镯，可换风的使者的武器' } };
    },
  },
  {
    // 44 号（quiz/）：猜谜三兄弟的家。50~69 级在玛丽娜丝道场柜台 2020 买入场卷 B（等级×40 石币），70 级以上在卡鲁它那道场柜台 4020 买 C。
    // 1 楼受理处换进 2 楼（B → 820，C → 840），每层打弟子拿参加券、答对猜谜往上走；12 楼（830 / 850）魁司(29,16) 给会员证（接 44），
    // 伊那多(28,16) 收会员证给宠物金布伊（结 44）。兹奇(27,16) 用 2 楼拿到的道具交换卷换随机道具
    id: 'l44', title: '猜谜三兄弟的家（44 号）', level: 50,
    state: (c) => {
      const hi = c.level >= 70;
      const top = hi ? 850 : 830;
      if (c.end(44)) return { kind: 'done', reward: '宠物金布伊' };
      if (c.has('猜谜专家的会员证') && c.now(44)) return { kind: 'doing', step: { text: '会员证交给伊那多', where: at(top, 28, 16, '伊那多') } };
      if (inFloors(c, 800, 850) && c.floor !== 811 && c.floor !== 831 && c.floor !== 851)
        return c.has('猜拳的参加券') || c.has('猜谜的参加票')
          ? { kind: 'doing', step: { text: '拿参加券找这层出题的人，过了就上楼；到 12 楼找魁司', where: at(top, 29, 16, '魁司'), tip: '猜拳券、猜谜票通用；答题点「是」就算全对；别找女生下楼，会收走券、要重新买入场卷' } }
          : { kind: 'doing', step: { text: '先在这层来回走，打弟子拿参加券', tip: '弟子打赢必掉券（猜拳券、猜谜票通用），十来步就会遇到一场；背包留空格' } };
      if (c.level < 50) return { kind: 'locked', step: { text: '50 级以后再来（30~49 级只能买入场卷 A，进的是低级那栋）' } };
      if (c.has(hi ? '入场卷 C' : '入场卷 B')) return { kind: 'doing', step: { text: '去 1 楼受理处交入场卷', where: hi ? at(851, 29, 20, '受理A') : at(811, 28, 20, '受理B') } };
      return { kind: 'todo', step: { text: hi ? '去卡鲁它那道场柜台买入场卷 C' : '去玛丽娜丝道场柜台买入场卷 B', where: hi ? at(4020, 18, 11, '入场卷贩售人') : at(2020, 18, 11, '入场卷贩售人'), tip: `入场卷要 ${c.level * 40} 石币（等级×40）` } };
    },
  },
  {
    // 47 号（quiz/equiz_02、wpm_810/830/850_28_13、quz_812_28_14、equiz_04）：做完 44 号后，带刚好 77 级的金布伊找伊那多再拿会员证（接 47）
    // → 12 楼男孩子(28,13) 放进猜谜大师认定场 812 → 猜谜大师(28,14) 答题给谜之箱子 → 大师的弟子 812(32,24) 给宠物左迪洛斯（结 47）
    id: 'l47', title: '猜谜大师认定（47 号）', level: 77,
    state: (c) => {
      const top = c.level >= 70 ? 850 : 830;
      if (c.end(47)) return { kind: 'done', reward: '宠物左迪洛斯' };
      if (!c.end(44)) return { kind: 'locked', step: { text: '先做猜谜三兄弟的家（44 号）' } };
      if (c.has('谜之箱子')) return { kind: 'doing', step: { text: '谜之箱子交给大师的弟子', where: at(812, 32, 24, '大师的弟子') } };
      // 伊那多给会员证那段是 MESSAGE 类型带 EventNo 47（equiz_02 第 3 段），npc_exchangeman.c 会顺手记上 47 号进行中；拿着会员证也当接了，保险
      if (c.now(47) && c.floor !== 812 && !c.has('猜谜专家的会员证')) return itemNeed(c, '猜谜专家的会员证', c.pets.some(p => p.name === '金布伊' && p.level >= 77) ? at(top, 28, 16, '伊那多') : undefined, '带 77 级以上的金布伊找伊那多可再领会员证；先取回金布伊，超过 77 级就不能再领')!;
      if (c.now(47) || c.has('猜谜专家的会员证')) return c.floor === 812
        ? { kind: 'doing', step: { text: '跟猜谜大师答题拿谜之箱子', where: at(812, 28, 14, '猜谜大师') } }
        : { kind: 'doing', step: { text: '找 12 楼的男孩子进猜谜大师认定场', where: at(top, 28, 13, '男孩子'), tip: '要带着会员证；重新进三兄弟的家还得买入场卷' } };
      const kim = c.pets.find((p) => p.name === '金布伊');
      if (!kim) return { kind: 'locked', step: { text: '带上 44 号给的金布伊' } };
      if (kim.level < 77) return { kind: 'doing', step: { text: `把金布伊练到 77 级以上（现在 ${kim.level} 级）`, tip: '77 级以上就行' } };
      return { kind: 'todo', step: { text: '带 77 级以上的金布伊找伊那多', where: at(top, 28, 16, '伊那多'), tip: '从道场柜台买入场卷重新上 12 楼' } };
    },
  },
  {
    // sa70/feast（EventNo -1，看道具）：赛尔 4000(96,62) 30 级以上、做完成人仪式给委托书；带着委托书和不可思议的贝壳找加鲁卡的白熊卡莉 200(60,443)
    // 拿白熊的牙 → 回赛尔换 3 瓶赛家的气力药。委托书在身上时卡莉附近 200(43~271,425~494) 会出 60~70 级的熊
    id: 'lfeast', title: G + '赛尔的委托：白熊的牙（能反复做）', level: 60,
    state: (c) => {
      const sai = at(4000, 96, 62, '赛尔');
      if (c.has('白熊的牙')) return itemNeed(c, '赛尔的委托书', sai, '赛尔可再给委托书') || { kind: 'doing', step: { text: '白熊的牙交给赛尔', where: sai, tip: '白熊的牙和赛尔的委托书都带着' } };
      if (c.has('赛尔的委托书')) return c.has('不可思议的贝壳')
        ? { kind: 'doing', step: { text: '去加鲁卡找白熊卡莉', where: at(200, 60, 443, '卡莉'), tip: '带着委托书这一片会遇到 60~70 级的熊' } }
        : { kind: 'doing', step: { text: '先弄一个不可思议的贝壳（不然听不懂卡莉说话）', where: at(4000, 71, 97, '玛丽娜丝的商人') } };
      if (c.has('赛家的气力药')) return { kind: 'done', reward: '赛家的气力药 ×3（全体气力回 60 左右）' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      return { kind: 'todo', step: { text: '找卡鲁它那的赛尔', where: sai } };
    },
  },
  {
    // sa70/evening：哈尔利 3000(112,65) 给委托信 → 萨姆吉尔的医生 1005(11,13) 给爱困草（genout/msg_1005_11_13）
    // → 咍罗山的医生 20105(16,20) 磨成药粉 → 回哈尔利换安眠药
    id: 'levening', title: G + '哈尔利的安眠药（能反复做）', level: 50,
    state: (c) => {
      const har = at(3000, 112, 65, '哈尔利');
      if (c.has('研磨好的药粉')) return itemNeed(c, '哈尔利的委托信', har, '哈尔利可再给委托信') || { kind: 'doing', step: { text: '药粉交给加加村的哈尔利', where: har, tip: '药粉和哈尔利的委托信都带着' } };
      if (c.has('爱困草')) return { kind: 'doing', step: { text: '找咍罗山的医生磨药', where: at(20105, 16, 20, '咍罗山的医生') } };
      if (c.has('哈尔利的委托信')) return { kind: 'doing', step: { text: '去萨姆吉尔找医生要爱困草', where: at(1005, 11, 13, '萨姆吉尔的医生') } };
      if (c.has('安眠药')) return { kind: 'done', reward: '安眠药（让敌人睡 10 回合左右）' };
      return { kind: 'todo', step: { text: '找加加村的哈尔利', where: har } };
    },
  },
  {
    // sa70/coin：皮洛 3300(65,68)（做完成人仪式）给断掉的钥匙 → 造斧专家哈恩 20508(12,11) 修好 → 回皮洛换回魂之玉
    id: 'lcoin', title: G + '皮洛的钥匙（能反复做）', level: 50,
    state: (c) => {
      const piro = at(3300, 65, 68, '皮洛');
      if (c.has('修好的钥匙')) return { kind: 'doing', step: { text: '修好的钥匙还给皮洛', where: piro } };
      if (c.has('断掉的钥匙')) return { kind: 'doing', step: { text: '找造斧专家哈恩修钥匙', where: at(20508, 12, 11, '造斧专家哈恩') } };
      if (c.has('回魂之玉')) return { kind: 'done', reward: '回魂之玉（气绝时回 600 耐久）' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      return { kind: 'todo', step: { text: '找乌鲁力村的皮洛', where: piro } };
    },
  },
  {
    // sa70/beers：阿喇吉 1000(117,101) 给酸坏的水果酒 → 塔姆塔姆的布鲁斯 3100(55,89) 给花卉用小铲子 → 带铲子在吉鲁岛 300(55~190,197~328)
    // 打 80 级的酿酒花掉香味扑鼻的花（遇敌组要带铲子才出）→ 布鲁斯换高级烧酒 → 阿喇吉换酩酊草。
    // 另一条路（香普尔山山洞哥达，换超级魅力橘子）的奖品编号是私服段，攻略里标了拿不准，这里不带路
    id: 'lbeers', title: G + '阿喇吉的酒（能反复做）', level: 80,
    state: (c) => {
      const ara = at(1000, 117, 101, '阿喇吉'), bru = at(3100, 55, 89, '布鲁斯');
      if (c.has('高级烧酒')) return { kind: 'doing', step: { text: '高级烧酒交给萨姆吉尔的阿喇吉', where: ara } };
      if (c.has('酸坏的水果酒') && c.has('花卉用小铲子')) return c.has('香味扑鼻的花')
        ? { kind: 'doing', step: { text: '花和酒交给布鲁斯', where: bru } }
        : { kind: 'doing', step: { text: '去吉鲁岛打酿酒花拿香味扑鼻的花', where: at(300, 120, 230, '吉鲁岛酿酒花出没处'), tip: '带着铲子才会遇到，酿酒花 80 级' } };
      if (c.has('酸坏的水果酒')) return { kind: 'doing', step: { text: '酒拿给塔姆塔姆的布鲁斯', where: bru } };
      if (c.has('酩酊草')) return { kind: 'done', reward: '酩酊草（合成素材）' };
      return { kind: 'todo', step: { text: '找萨姆吉尔的阿喇吉', where: ara } };
    },
  },
  {
    // sa70/holy：克雷 3100(56,34)；咍罗山 20105(25,20) 的光之圣石是 100 级的战斗（holypk.arg，enemy 2254），打赢掉碎片 → 克雷换光之石
    id: 'lholy', title: G + '克雷的光之石（能反复做）', level: 100,
    state: (c) => {
      const kre = at(3100, 56, 34, '克雷');
      if (c.has('光之圣石的碎片')) return { kind: 'doing', step: { text: '碎片交给克雷', where: kre } };
      if (c.has('光之石')) return { kind: 'done', reward: '光之石（单体每回合回 50 气力，3 回合）' };
      return { kind: 'todo', step: { text: '去咍罗山打光之圣石拿碎片', where: at(20105, 25, 20, '光之圣石'), tip: '光之圣石 100 级；打完把碎片交给塔姆塔姆的克雷' } };
    },
  },
  {
    // sa70/collect：史比 2000(71,112) 和哈尔利 3400(63,43) 同一份脚本。
    // 近藏的棍棒 + 合成弓箭8/合成投掷斧头8/合成回旋标8/合成石8 → 乱射弓；愿藏的斧头 + 合成斧头8/合成枪8/合成棍棒8/合成爪8 → 双尖枪
    id: 'lcollect', title: '史比的武器收集（能反复做）', level: 50,
    state: (c) => {
      const spi = at(2000, 71, 112, '史比');
      const bow = ['近藏的棍棒', '合成弓箭 8', '合成投掷斧头 8', '合成回旋标 8', '合成石 8'];
      const spear = ['愿藏的斧头', '合成斧头 8', '合成枪 8', '合成棍棒 8', '合成爪 8'];
      if (bow.every((n) => c.has(n))) return { kind: 'doing', step: { text: '五样交给史比换乱射弓', where: spi } };
      if (spear.every((n) => c.has(n))) return { kind: 'doing', step: { text: '五样交给史比换双尖枪', where: spi } };
      if (c.has('乱射弓') || c.has('双尖枪')) return { kind: 'done', reward: '乱射弓（毒雾的精灵 Lv4）/ 双尖枪（混迷的精灵 Lv4）' };
      if (c.has('近藏的棍棒')) return { kind: 'doing', step: { text: `还差：${bow.filter((n) => !c.has(n)).join('、')}`, tip: '合成武器 8 要用宠物加工合出来' } };
      if (c.has('愿藏的斧头')) return { kind: 'doing', step: { text: `还差：${spear.filter((n) => !c.has(n)).join('、')}`, tip: '合成武器 8 要用宠物加工合出来' } };
      return { kind: 'todo', step: { text: '先拿到近藏的棍棒或愿藏的斧头', where: spi, tip: '近藏、愿藏是盗贼三兄弟（13 号）里的两个，打他们掉' } };
    },
  },
  {
    // sa70/crisis：凯丽 2000(78,75) 收 1 级的邦洛洛克斯（PET<2-331）换铁壁之石
    id: 'lcrisis', title: '凯丽的邦洛洛克斯（能反复做）', level: 50,
    state: (c) => {
      if (c.has('铁壁之石')) return { kind: 'done', reward: '铁壁之石（复活守精灵，气绝回 500 耐久）' };
      const p = c.pets.find((q) => q.name === '邦洛洛克斯' && q.level < 2);
      if (p) return { kind: 'doing', step: { text: '1 级邦洛洛克斯交给凯丽', where: at(2000, 78, 75, '凯丽') } };
      return { kind: 'todo', step: { text: '带一只 1 级的邦洛洛克斯找凯丽', where: at(2000, 78, 75, '凯丽'), tip: '只收 1 级的，抓到别练' } };
    },
  },
  {
    // sa70/dance：莉儿 1000(63,43) 收贝鲁卡的皮毛、贝鲁伊卡的皮毛（加鲁卡南边 200(150~237,791~964) 的贝鲁卡 14~20 级掉）
    // 和格鲁西斯的皮毛（吉鲁岛 300 的格鲁西斯 40~43 级掉），换莉儿的爱心糖果
    id: 'ldance', title: '莉儿的爱心糖果（能反复做）', level: 45,
    state: (c) => {
      const lil = at(1000, 63, 43, '莉儿');
      const need = ['贝鲁卡的皮毛', '贝鲁伊卡的皮毛', '格鲁西斯的皮毛'].filter((n) => !c.has(n));
      if (!need.length) return { kind: 'doing', step: { text: '三张皮毛交给莉儿', where: lil } };
      if (c.has('莉儿的爱心糖果')) return { kind: 'done', reward: '莉儿的爱心糖果（全异常回复）' };
      if (need.length < 3) {
        const w = need[0] === '格鲁西斯的皮毛' ? at(300, 200, 300, '吉鲁岛格鲁西斯出没处') : at(200, 190, 900, '加鲁卡南边的贝鲁卡');
        return { kind: 'doing', step: { text: `还差：${need.join('、')}`, where: w } };
      }
      return { kind: 'todo', step: { text: '找萨姆吉尔的莉儿', where: lil, tip: '要三张皮毛：贝鲁卡、贝鲁伊卡（加鲁卡南边）、格鲁西斯（吉鲁岛）' } };
    },
  },
  {
    // sa70/romance：契雷多 1300(62,44) 收合成爪 7 给挖珊瑚用的爪 → 泪之海海底 817(142~163,69~83) 带着爪会遇 50 级珊瑚奇格拉，掉鲜艳的红珊瑚 → 换家传的烤香菇。
    // 泪之海海底从加鲁卡南岸 200(100~104,1021) 下去
    id: 'lromance', title: '契雷多的红珊瑚（能反复做）', level: 55,
    state: (c) => {
      const chi = at(1300, 62, 44, '契雷多');
      if (c.has('鲜艳的红珊瑚')) {
        const claw = itemNeed(c, '挖珊瑚用的爪', undefined, '持有红珊瑚却没挖珊瑚爪时，契雷多只问爪去了哪里，不能直接用合成爪 7 重换；此时不确定从哪拿'); if (claw) return claw;
        return { kind: 'doing', step: { text: '红珊瑚交给契雷多', where: chi, tip: '鲜艳的红珊瑚和挖珊瑚用的爪都带着' } };
      }
      if (c.has('挖珊瑚用的爪')) return { kind: 'doing', step: { text: '去泪之海海底打珊瑚奇格拉', where: at(817, 152, 76, '泪之海海底珊瑚区'), tip: '入口在加鲁卡南岸 200(102,1021)；带着爪才会遇到' } };
      if (c.has('家传的烤香菇')) return { kind: 'done', reward: '家传的烤香菇（回 1000 耐久左右）' };
      const need = itemNeed(c, '合成爪 7', undefined, '用宠物加工合成，具体配方不确定从哪拿'); if (need) return { ...need, kind: 'todo' };
      return { kind: 'todo', step: { text: '带一把合成爪 7 找霍特尔村的契雷多', where: chi, tip: '合成爪 7 用宠物加工合出来' } };
    },
  },
  {
    // sa70/sleep：猎宠者 1200(50,31) 给海主人爱吃的草 → 带着草去奇努伊的海底通路 31401，会遇到 80 级百年海主人，掉百年海主人的肉 → 换毒蛇的肉
    id: 'lsleep', title: '猎宠者的毒蛇肉（能反复做）', level: 80,
    state: (c) => {
      const hun = at(1200, 50, 31, '猎宠者');
      if (c.has('百年海主人的肉')) return { kind: 'doing', step: { text: '肉交给柯尔克村的猎宠者', where: hun } };
      if (c.has('海主人爱吃的草')) return { kind: 'doing', step: { text: '去奇努伊的海底通路打百年海主人', where: at(31401, 60, 20, '奇努伊的海底通路'), tip: '带着草才会遇到，百年海主人 80 级；这条路在奇努伊那边，带路可能找不到，得自己坐船过去' } };
      if (c.has('毒蛇的肉')) return { kind: 'done', reward: '毒蛇的肉（让敌人中毒 10 回合左右）' };
      return { kind: 'todo', step: { text: '找柯尔克村的猎宠者', where: hun } };
    },
  },
  {
    // sa70/treasure：凯拉斯 1000(31,69) 收泪之海海底 5 个宝箱里的东西（黄金图腾像、古老的勾玉、传说的竖琴、金砂、透明的水晶）换随机首饰。
    // 宝箱要宝箱钥匙开（817 的多尔克/史比特 40~50 级等掉），开过的宝箱会挪到别处（treasure2~6.arg 的 NPCPOINT）
    id: 'ltreasure', title: '凯拉斯的沉船宝藏（能反复做）', level: 65,
    state: (c) => {
      const kai = at(1000, 31, 69, '凯拉斯');
      const box: [string, Where][] = [
        ['黄金图腾像', at(817, 148, 26, '宝箱')], ['古老的勾玉', at(817, 148, 35, '宝箱')], ['传说的竖琴', at(817, 153, 44, '宝箱')],
        ['金砂', at(817, 242, 72, '宝箱')], ['透明的水晶', at(817, 237, 98, '宝箱')],
      ];
      const miss = box.filter(([n]) => !c.has(n));
      if (!miss.length) return { kind: 'doing', step: { text: '五样宝物交给凯拉斯', where: kai } };
      if (hasAny(c, '和弦的首饰', '力击之戒', '静心手环')) return { kind: 'done', reward: '和弦的首饰 / 力击之戒 / 静心手环（随机一个）' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      const key = itemNeed(c, '宝箱钥匙', at(817, 152, 76, '泪之海海底'), '海底多尔克、史比特等怪掉宝箱钥匙；入口加鲁卡南岸 200(102,1021)，每开一个箱子收一把'); if (key) return { ...key, kind: miss.length < 5 ? 'doing' : 'todo' };
      const [n, w] = miss[0];
      return { kind: miss.length < 5 ? 'doing' : 'todo', step: { text: `泪之海海底开宝箱拿${n}（还差 ${miss.length} 样）`, where: w, tip: c.has('宝箱钥匙') ? '宝箱被别人开过会挪地方，原地没有就在海底找找' : '先在海底打多尔克、史比特掉宝箱钥匙；入口在加鲁卡南岸 200(102,1021)' } };
    },
  },
  {
    // sa70/true：迪克 1400(94,73)（做完成人仪式）给治愈之水；带着治愈之水、格尔顿的肉（吉鲁岛格尔顿掉）、奇宝的肉（萨伊那斯奇宝掉）
    // 去奇努伊 6000(62,53) 打 80 级尊尼（true2.arg，打赢收这三样给特效药）→ 迪克换疯狂药草
    id: 'ltrue', title: '迪克的特效药（能反复做）', level: 80,
    state: (c) => {
      const dik = at(1400, 94, 73, '迪克');
      if (c.has('特效药')) return { kind: 'doing', step: { text: '特效药交给卡坦的迪克', where: dik } };
      if (c.has('治愈之水')) {
        const need = ['格尔顿的肉', '奇宝的肉'].filter((n) => !c.has(n));
        if (need.length) return { kind: 'doing', step: { text: `还差：${need.join('、')}`, tip: '格尔顿的肉在吉鲁岛打格尔顿掉，奇宝的肉在萨伊那斯打奇宝掉' } };
        return { kind: 'doing', step: { text: '去奇努伊找尊尼打一场', where: at(6000, 62, 53, '尊尼'), tip: '尊尼 80 级；奇努伊要坐飞机过去，带路可能找不到' } };
      }
      if (c.has('疯狂药草')) return { kind: 'done', reward: '疯狂药草（让敌人混乱 10 回合左右）' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      return { kind: 'todo', step: { text: '找卡坦的迪克', where: dik } };
    },
  },

  // ───────────── 第二个岛（加鲁卡） ─────────────
  {
    // 39 号（jaruga/event/ruri*）：拉鲁 3413(16,18)（做完成人仪式）接 39 给拉鲁的项链 → 伊布 200(158,1005) 给雅哈奴的日记
    // → 琉璃洞窟入口 200(359,671) 要 65 级、不能组队 → 3 楼大地的审判 21003(34,10) 认 39 号进行中放行 → 最底层女神蒂亚特 21015(10,8)
    // 收日记和项链给大地的羁绊（结 39）。洞里怪 53~66 级
    id: 'l39', title: G + '琉璃洞窟的女神（39 号）', level: 65,
    state: (c) => {
      const gate = at(200, 359, 671, '琉璃洞窟入口守卫');
      if (c.end(39)) return { kind: 'done', reward: '大地的羁绊 [地]（防 +5 魅 +3），魅力 +1' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (c.now(39)) {
        if (!c.has('拉鲁的项链')) return { kind: 'doing', step: { text: '项链丢了，回拉鲁那再要一条', where: at(3413, 16, 18, '拉鲁') } };
        if (!c.has('雅哈奴的日记')) return { kind: 'doing', step: { text: '找伊布拿雅哈奴的日记', where: at(200, 158, 1005, '伊布') } };
        if (c.level < 65) return { kind: 'doing', step: { text: '练到 65 级再进琉璃洞窟', place: '加鲁卡' } };
        return { kind: 'doing', step: { text: '进琉璃洞窟，到最底层找女神蒂亚特', where: inFloors(c, 21001, 21015) ? at(21015, 10, 8, '女神蒂亚特') : gate, tip: '一个人进（不能组队）；带着大地之羽能在最底层开大袋子或小袋子拿武器' } };
      }
      return { kind: 'todo', step: { text: '找拉鲁听雅哈奴的故事', where: at(3413, 16, 18, '拉鲁'), tip: '拉鲁的家从加鲁卡 200(229,988) 进' } };
    },
  },
  {
    // 46 号（jaruga/event/hekisei*）：水的使者 3400(63,72) 65 级以上、做完 39/40/42 其中一个才接。
    // 要三样：深蓝色石头（吉鲁岛地下3楼 30305 的 80 级怪掉）、群青的水（吉鲁的海底通道 31302(27,31) 菲伊给）、
    // 两样带到碧青 15 楼 → 过水苍 15 楼一路往上到水苍 8 楼 21308，过门见贤者(20,3) 换碧青水晶 → 回碧青 15 楼女神艾妮基 21215(25,30) 换水的戒指（结 46）。
    // 碧青入口 200(73,696) 要 65 级、做完成人仪式。碧青、水苍里怪 55~65 级
    id: 'l46', title: G + '碧青与水苍的水晶（46 号）', level: 80,
    state: (c) => {
      const gate = at(200, 73, 696, '碧青入口守卫');
      const inside = inFloors(c, 21201, 21215) || inFloors(c, 21301, 21315);
      if (c.end(46)) return { kind: 'done', reward: '水的戒指 [水]（魅 +3），魅力 +1' };
      if (c.has('碧青水晶')) return { kind: 'doing', step: { text: '碧青水晶交给碧青 15 楼的女神艾妮基', where: inside ? at(21215, 25, 30, '女神艾妮基') : gate } };
      if (c.now(46)) {
        const need = ['深蓝色石头', '群青的水'].filter((n) => !c.has(n));
        if (need[0] === '深蓝色石头') return { kind: 'doing', step: { text: '去吉鲁岛地下 3 楼打怪拿深蓝色石头', where: at(30305, 30, 30, '地下3楼'), tip: '那边怪 80 级以上；吉鲁岛带路可能找不到，自己过去' } };
        if (need[0] === '群青的水') return { kind: 'doing', step: { text: '去吉鲁的海底通道找菲伊要群青的水', where: at(31302, 27, 31, '菲伊') } };
        return { kind: 'doing', step: { text: '进碧青到 15 楼，转进水苍一路往上找贤者', where: inside ? at(21308, 20, 3, '贤者') : gate, tip: '碧青 15 楼和水苍 15 楼相通，水苍 8 楼的门要带着两样东西才让过' } };
      }
      if (!c.end(39) && !c.end(40) && !c.end(42)) return { kind: 'locked', step: { text: '先做完琉璃洞窟（39 号）或玄黄（41、42 号）' } };
      if (c.level < 65) return { kind: 'locked', step: { text: '65 级以后找奇喀喀村的水的使者' } };
      return { kind: 'todo', step: { text: '找奇喀喀村的水的使者', where: at(3400, 63, 72, '水的使者') } };
    },
  },
  {
    // JOT（jaruga/event/oev_*）：加加村询问台 3000(85,93) 报名拿通过证明石；12 站各说看板答案；
    // 终点 A 路线卡鲁它那检查人员(A) 4000(54,47)，B 路线加加检查人员(B) 3000(111,100)，交第 12 站的证明石领宠物和随机道具
    id: 'ljot', title: G + '加鲁卡巡回全岛活动（JOT，每日一次）', level: 40,
    state: (c) => {
      const b = c.end(2);
      const route = b ? JOT_B : JOT_A;
      const memos = c.memo('通过证明石');
      if (!memos.length) return { kind: 'todo', step: { text: '加加村询问台报名 JOT', where: at(3000, 85, 93, 'JOT 询问台'), tip: b ? '你做过送花送贝壳，走 B 路线' : '你没做过送花送贝壳，走 A 路线' } };
      let n = 0; for (const m of memos) { const k = /第\s*(\d+)\s*检查点/.exec(m); if (k) n = Math.max(n, +k[1]); }
      // 12-17 老板：和 SOT 一样缩短，过 3 站就能去终点领奖（tools/server_build/fix_data_text.py fix_errands）
      if (n >= 3) return { kind: 'doing', step: { tip: `过 3 站领奖，另得 150 积分。终点旁（${b ? '113,100' : '52,47'}）换签，萨姆吉尔村（62,92）抽宠`, text: '去终点领奖', where: b ? at(3000, 111, 100, '检查人员(B)') : at(4000, 54, 47, '检查人员(A)') } };
      const [w, ans] = route[n];
      return { kind: 'doing', step: { text: `第 ${n + 1} 站（${b ? 'B' : 'A'} 路线）：找检查员说话就过`, where: w, tip: `原版要说口令「${ans}」，12-17 起点他说话就行；过 3 站就能去终点领奖；不能跳站` } };
    },
  },
  {
    // 136 号（sa60/tear）：夕姬 200(106,1011) 只在晚上（TIME=0）、80 级以上、做完成人仪式才理人。
    // 夕姬给白星女戒 → 泪之海海底 817(189,513) 的入口进海底洞窟 8027，洛林换克斯林首饰 → 回夕姬换洛林的信
    // → 同一个入口进 8028 洛林，被传到 8029，带着不可思议的贝壳跟 140 级杰夫打（tear2.arg）→ 打赢进 8015 破帽子拿白星男戒
    // → 晚上交夕姬，换 5 颗泪之石（结 136）。817 去 (189,513) 要穿过 120~140 级的海域
    id: 'l136', title: G + '夕姬的眼泪（136 号）', level: 130,
    state: (c) => {
      const yuki = at(200, 106, 1011, '夕姬');
      const door = at(817, 189, 513, '泪之海海底的洞窟入口');
      const night = '夕姬只在晚上出来说话';
      if (c.end(136)) return { kind: 'done', reward: '泪之石 ×5（用了能提升基本能力）' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (c.has('白星．男戒') && c.has('洛林的信')) return { kind: 'doing', step: { text: '晚上把男戒和信交给夕姬', where: yuki, tip: night } };
      if (c.has('洛林的信')) {
        if (c.floor !== 8015) { const need = shellNeed(c); if (need) return need; }
        if (c.floor === 8029) return { kind: 'doing', step: { text: '跟杰夫打一场', where: at(8029, 5, 11, '杰夫'), tip: '硬仗：杰夫 140 级、成长 6；先满级并准备转生强宠；要带着不可思议的贝壳才肯打' } };
        if (c.floor === 8015) return { kind: 'doing', step: { text: '翻破帽子', where: at(8015, 10, 7, '破帽子') } };
        return { kind: 'doing', step: { text: '带着信回海底洞窟找洛林', where: c.floor === 8028 ? at(8028, 10, 7, '洛林') : door, tip: '记得带不可思议的贝壳' } };
      }
      if (c.has('克斯林首饰')) return { kind: 'doing', step: { text: '晚上把首饰拿给夕姬看', where: yuki, tip: night } };
      if (c.has('白星．女戒')) return { kind: 'doing', step: { text: '去泪之海海底的洞窟找洛林', where: c.floor === 8027 ? at(8027, 10, 7, '洛林') : door, tip: '泪之海海底从加鲁卡南岸 200(102,1021) 下去，往南一路都是 120~140 级的怪' } };
      if (c.level < 80) return { kind: 'locked', step: { text: '80 级以后晚上找夕姬' } };
      return { kind: 'todo', step: { text: '晚上找加鲁卡南岸的夕姬', where: yuki, tip: night + '；后面要打 140 级的杰夫，先满级并准备转生强宠再做' } };
    },
  },
];
