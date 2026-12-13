// 任务面板（按 Q）：已接的任务、现在这一步做什么、去哪里（地图名 + 坐标），点“带路”自动走过去。
// 进度从服务端的事件标记读（补丁 0019：说 "@quest" 服务端只回给自己 ENDEV/NOWEV 两组标记），
// 标记里看不出的细节（三兄弟打了几个、环岛活动到第几站）看身上的道具。
// 任务内容照 第一个岛事件攻略.md、第二个岛事件攻略.md（标题带【加鲁卡】）手工整理；地图名由素材服务给（world.floorName）。
import { claimSlot } from './skin.ts';
import type { StatusStore } from '../net/status.ts';
// 建议等级：tools/quest_levels.mjs 按真实路线（地图能走的格子 + 无条件传送）经过的服务端遇敌区算出来（12-11 老板：“送花送贝壳路上 1 级肯定被打死”）
import QUEST_LV from '../data/quest_levels.json' with { type: 'json' };

interface Where { floor: number; x: number; y: number; who: string }
interface Step { text: string; where?: Where; tip?: string; /** 练级点的短名（“先在村外练到 10 级”） */ place?: string }
type Kind = 'doing' | 'todo' | 'done' | 'locked';
interface QState { kind: Kind; step?: Step; reward?: string }
interface Ctx { end: (n: number) => boolean; now: (n: number) => boolean; has: (name: string) => boolean; count: (name: string) => number; pets: { name: string; shown: string; level: number }[]; memo: (name: string) => string[]; level: number; floor: number; x: number; y: number; hp: number; maxHp: number; learnride: number; gold: number; name: string; companion: { name: string; joined: boolean; floor: number; x: number; y: number } | null }
interface QuestDef { id: string; title: string; level: number; state: (c: Ctx) => QState }

/** 出生村 0~3（萨姆吉尔、玛丽娜丝、加加、卡鲁它那），建角色时记在本机（session.ts createChar）；不知道给 -1 */
function homeOf(c: Ctx): number { try { const v = localStorage.getItem(`sa.hometown.${c.name}`); return v == null ? -1 : +v; } catch { return -1; } }
const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });

// 环岛活动（SOT）D 路线：第 i 站在哪、旁边看板上问题的答案（攻略 8.2）
const SOT_D: [Where, string][] = [
  [at(100, 727, 500, '检查员 D-1'), '千穗'],
  [at(100, 670, 245, '检查员 D-2'), 'ＢＡＲ　Ｓｉｌｋｙ　ＣＬＵＢ（全角字母和全角空格）'],
  [at(11103, 45, 16, '盗贼的基地 B3 检查员 D-3'), '岩石炖肉'],
  [at(10404, 37, 7, '迷幻洞窟 检查员 D-4'), '西扎卡'],
  [at(100, 290, 96, '检查员 D-5'), '妮尔'],
  [at(10602, 39, 3, '东柯尔克坑道 2F 检查员 D-6'), '17（半角数字）'],
  [at(100, 428, 543, '检查员 D-7'), '强恩一族'],
  [at(11002, 27, 42, '柯奥山的小洞窟 2F 检查员 D-8'), '达克尔'],
  [at(10912, 35, 4, '柯尔克的大坑道 2F 检查员 D-9'), '查罕吉鲁兄弟'],
  [at(10006, 8, 86, '阿布的洞窟 B6 检查员 D-10'), '邦洛洛克斯'],
  [at(10703, 58, 26, '盗贼的洞窟 B3 检查员 D-11'), '携带方便的三明治'],
  [at(100, 74, 489, '检查员 D-12'), '83岁'],
];
// 里奥捉迷藏：里奥按固定顺序换地方（位置记在 NPC 身上，服务端重启会从头来）
// 里奥躲的地方：服务端 sainasu/event/rion 的 NpcWarp 表，按顺序轮（npc_exchangeman.c NPC_EventWarpNpc：每被找到一次挪到下一个，
// 15 个转一圈）。一开始在 100(167,398)，第 1 次被找到后去第 1 个，所以“已找到 n 次”时他在第 n 个。
// 服务端重启会让他回到 167,398、从头轮（12-11 老板：第二次找到了地方没人——原来少了 5 个位置、序号还错了一位）
const RION: Where[] = [
  at(100, 215, 91, '里奥'), at(100, 581, 332, '里奥'), at(1000, 126, 63, '里奥'), at(100, 454, 120, '里奥'), at(100, 656, 628, '里奥'),
  at(100, 661, 627, '里奥'), at(100, 536, 117, '里奥'), at(100, 117, 639, '里奥'), at(100, 562, 357, '里奥'), at(1200, 35, 61, '里奥'),
  at(100, 349, 343, '里奥'), at(100, 154, 383, '里奥'), at(100, 416, 474, '里奥'), at(100, 651, 686, '里奥'), at(100, 167, 398, '里奥'),
];

export const QUESTS: QuestDef[] = [
  {
    id: 'e2', title: '送花送贝壳（2 号）', level: 1,
    // 萨姆吉尔/卡鲁它那出生：日美子给花 → 交弥生换贝壳；玛丽娜丝/加加出生反过来：弥生给贝壳 → 交日美子换花（event02_1/02_2 的 SP 条件）
    state: (c) => c.end(2) ? { kind: 'done', reward: homeOf(c) === 1 || homeOf(c) === 2 ? '仙尼亚的花' : '不可思议的贝壳' }
      : c.now(2) && c.has('不可思议的贝壳') && !c.has('仙尼亚的花') ? { kind: 'doing', step: { text: '把贝壳交给日美子', where: at(1000, 57, 124, '日美子'), tip: '别再点弥生，会丢贝壳' } }
      : c.now(2) ? { kind: 'doing', step: { text: '把仙尼亚的花交给弥生', where: at(2000, 54, 97, '弥生'), tip: '别再点日美子，会丢花' } }
        : homeOf(c) === 1 || homeOf(c) === 2
          ? { kind: 'todo', step: { text: '找弥生，答应帮忙', where: at(2000, 54, 97, '弥生'), tip: '玛丽娜丝、加加出生的从弥生开始' } }
          : { kind: 'todo', step: { text: '找日美子，答应帮忙', where: at(1000, 57, 124, '日美子'), tip: homeOf(c) < 0 ? '她只说天气就是出生村不对，改找玛丽娜丝的弥生' : undefined } },
  },
  {
    id: 'e3', title: '亚姆亚姆的斧头（3、5 号）', level: 1,
    state: (c) => c.end(5) ? { kind: 'done', reward: '改良的亚姆亚姆的斧头（攻 +35，25 级才能装）' }
      : c.now(5) ? { kind: 'doing', step: { text: '把马提的信交给亚姆亚姆', where: at(1400, 69, 89, '亚姆亚姆') } }
        : c.end(3) ? { kind: 'doing', step: { text: '再和马提说话', where: at(1300, 18, 42, '马提') } }
          : c.now(3) ? { kind: 'doing', step: { text: '把斧头送给马提', where: at(1300, 18, 42, '马提'), tip: '斧头离手就消失' } }
            : { kind: 'todo', step: { text: '找亚姆亚姆', where: at(1400, 69, 89, '亚姆亚姆') } },
  },
  {
    id: 'e15', title: '恐龙博士的鲁尼帖斯（15 号）', level: 10,
    state: (c) => c.end(15) ? { kind: 'done', reward: '随机一件首饰或护身符' }
      : c.now(15) ? { kind: 'doing', step: { text: '交一只 15 级鲁尼帖斯', where: at(11006, 11, 11, '恐龙博士哈鲁'), tip: '鲁尼帖斯在萨伊那斯北边野外' } }
        : { kind: 'todo', step: { text: '找恐龙博士哈鲁', where: at(11006, 11, 11, '恐龙博士哈鲁') } },
  },
  {
    id: 'e13', title: '萨顿的传家宝（13 号，盗贼三兄弟）', level: 16,
    state: (c) => {
      if (c.end(13)) return { kind: 'done', reward: '萨顿家的秘药' };
      if (!c.now(13)) return { kind: 'todo', step: { text: '找老人萨顿，答应帮忙', where: at(1112, 16, 15, '老人萨顿') } };
      const boss: [string, Step][] = [
        ['萨顿家的衣服', { text: '打赢怪力的小阵', where: at(10701, 23, 51, '怪力的小阵') }],
        ['萨顿家的斧头', { text: '打赢铁帜的小守', where: at(10703, 6, 63, '铁帜的小守') }],
        ['萨顿家的头盔', { text: '打赢疾风的咪雅', where: at(10705, 44, 41, '疾风的咪雅') }],
      ];
      for (const [item, step] of boss) if (!c.has(item)) return { kind: 'doing', step };
      return { kind: 'doing', step: { text: '传家宝交给萨顿', where: at(1112, 16, 15, '老人萨顿') } };
    },
  },
  {
    id: 'e16', title: '恐龙博士的贝鲁卡（16 号）', level: 16,
    state: (c) => c.end(16) ? { kind: 'done', reward: '宠物布克布克' }
      : !c.end(15) ? { kind: 'locked', step: { text: '先做完 15 号' } }
        : c.companion && !c.companion.joined ? { kind: 'doing', step: { text: `去萨姆吉尔村广场找${c.companion.name}`, where: at(c.companion.floor, c.companion.x, c.companion.y, c.companion.name), tip: '和他说话邀请入队，一起去抓 30 级贝鲁卡' } }
          : c.now(16) ? { kind: 'doing', step: { text: '交一只 30 级贝鲁卡', where: at(11006, 11, 11, '恐龙博士哈鲁'), tip: '贝鲁卡在加鲁卡南边野外' } }
            : { kind: 'todo', step: { text: '再找博士接委托', where: at(11006, 11, 11, '恐龙博士哈鲁') } },
  },
  {
    id: 'e4', title: '成人仪式（4 号）', level: 30,
    state: (c) => c.end(4) ? { kind: 'done', reward: '仪之兜（防 +15，30 级装）' }
      : c.now(4) ? (c.has('仪的玉')
        ? { kind: 'doing', step: { text: '带 15 个仪的玉见审判', where: at(10204, 14, 6, '仪式的审判') } }
        : { kind: 'doing', step: { text: '找差使拿 15 个仪的玉', where: at(10204, 188, 13, '仪式审判的差使'), tip: '先空出 15 格背包' } })
        : { kind: 'todo', step: { text: '找仪的值班者', where: at(10202, 31, 13, '仪的值班者') } },
  },
  {
    id: 'e9', title: '三村的守护石（9～12 号）', level: 30,
    state: (c) => {
      if (c.end(9)) return { kind: 'done', reward: '黄色大首饰、芙雷雅Lv1铠6、勾玉，魅力 +1' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (!c.now(9)) return { kind: 'todo', step: { text: '找柯尔克村的村姑', where: at(1200, 97, 75, '柯尔克村的村姑') } };
      if (c.end(10) && c.end(11) && c.end(12)) return { kind: 'doing', step: { text: '回去找村姑领谢礼', where: at(1200, 97, 75, '柯尔克村的村姑') } };
      if (c.has('卡坦的保护石')) return { kind: 'doing', step: { text: '卡坦保护石交出去', tip: '先交卡坦的，反了霍特尔不收', where: at(1400, 71, 76, '卡坦的年轻人') } };
      if (c.has('霍特尔的保护石')) return { kind: 'doing', step: { text: '霍特尔保护石交出去', where: at(1300, 65, 65, '霍特尔村的村姑') } };
      if (!c.now(10) && !c.end(10)) return { kind: 'doing', step: { text: '找霍特尔村的村姑', where: at(1300, 65, 65, '霍特尔村的村姑') } };
      if (!c.now(11) && !c.end(11)) return { kind: 'doing', step: { text: '找卡坦的年轻人', where: at(1400, 71, 76, '卡坦的年轻人') } };
      return { kind: 'doing', step: { text: '盗贼基地找族长要石头', where: at(100, 443, 127, '盗贼（暗号门）'), tip: '在盗贼面前说“在卡坦有梦德”' } };
    },
  },
  {
    id: 'sot', title: '萨伊那斯环岛活动（SOT，D 路线）', level: 1,
    state: (c) => {
      const memos = c.memo('检查石');
      if (!memos.length) return { kind: 'todo', step: { text: 'SOT 柜台报名', where: at(1000, 33, 56, 'ＳＯＴ柜台') } };
      let n = 0; for (const m of memos) { const k = /第\s*(\d+)\s*检查点/.exec(m); if (k) n = Math.max(n, +k[1]); }
      if (n >= 12) return { kind: 'doing', step: { text: '找检查员(D) 领奖', where: at(2000, 88, 116, '检查员(D)') } };
      const [w, ans] = SOT_D[n];
      return { kind: 'doing', step: { text: `第 ${n + 1} 站：说「${ans}」`, where: w } };
    },
  },
  {
    id: 'rion', title: '里奥捉迷藏', level: 1,
    state: (c) => {
      const memos = c.memo('里奥的愿藏娃娃');
      if (!memos.length) return { kind: 'todo', step: { text: '找里奥，陪他捉迷藏', where: at(100, 167, 398, '里奥') } };
      let n = 0; for (const m of memos) { const k = /(\d+)\s*\/\s*10/.exec(m); if (k) n = Math.max(n, +k[1]); }
      return { kind: 'doing', step: { text: `再找里奥（已找到 ${n} 次）`, where: RION[(n + RION.length - 1) % RION.length], tip: '没看到他：服务端重启过的话，他会回到萨伊那斯 167,398 原位' } };
    },
  },
  {
    // 学骑宠（12-11 老板要引导）：官服没有这个任务，是骑乘训练师按顺序缴费升班（server npc_riderman.c；
    // 4 个训练师 萨姆吉尔庄园 1040(61,45)、玛丽娜丝 2030(55,16)、加加 3030(50,21)、卡鲁它那 4030(16,35)，family/riderman.create）。
    // 初级 5000 → 能骑 40 级以下，中级 10000 → 80，高级 15000 → 120，特级 20000 → 全部。骑的时候宠物忠诚要 100、等级不超过人物 +5
    id: 'ride', title: '学骑宠（骑乘训练师）', level: 15,
    state: (c) => {
      const T = at(1040, 61, 45, '骑乘训练师');
      const cls: [number, string, number, number][] = [[0, '初级班', 5000, 40], [40, '中级班', 10000, 80], [80, '高级班', 15000, 120], [120, '特级班', 20000, 200]];
      const k = cls.find(([lr]) => c.learnride <= lr);
      if (!k) return { kind: 'done', reward: '骑乘全部学完' };
      const [, name, cost, cap] = k;
      if (c.learnride > 0 && c.level < c.learnride - 5) return { kind: 'done', reward: `能骑 ${c.learnride} 级以下的骑宠` };
      const tip = c.gold < cost ? `要 ${cost} 石币，现在 ${c.gold}` : '骑之前宠物忠诚要 100，等级不超过你 +5';
      return { kind: 'todo', step: { text: `学${name}（${cost} 石币，能骑 ${cap >= 200 ? '所有' : cap + ' 级以下'}）`, where: T, tip } };
    },
  },
];

// ---- 第二个岛加鲁卡（第二个岛事件攻略.md）----
const G = '【加鲁卡】';
QUESTS.push(
  {
    id: 'g1', title: G + '哈罗山的草药（1 号）', level: 1,
    state: (c) => c.end(1) ? { kind: 'done', reward: '老爷爷的护身符（全部异常耐性 +2）' }
      : c.has('哈罗的香草') ? { kind: 'doing', step: { text: '香草交给小姑娘', where: at(3110, 16, 15, '村庄小姑娘') } }
        : c.now(1) ? { kind: 'doing', step: { text: '找山顶的医生拿草药', where: at(20105, 16, 20, '咍罗山的医生') } }
          : { kind: 'todo', step: { text: '帮小姑娘找草药', where: at(3110, 16, 15, '村庄小姑娘') } },
  },
  {
    id: 'g6', title: G + '不可思议的贝壳和乌力的情书（6、7、8 号）', level: 10,
    state: (c) => {
      if (c.end(8)) return { kind: 'done', reward: '宠物特洛昆、红玉的手环' };
      const yo = at(20401, 14, 10, '乌力斯凯');
      if (c.has('乌力美的信')) return { kind: 'doing', step: { text: '回信交给乌力斯凯', where: yo } };
      if (c.end(7)) return { kind: 'doing', step: { text: '再和乌力美说话', where: at(20406, 36, 34, '乌力美') } };
      if (c.has('乌力斯凯的信')) return c.has('月光花')
        ? { kind: 'doing', step: { text: '信和月光花给乌力美', where: at(20406, 36, 34, '乌力美') } }
        : { kind: 'doing', step: { text: '先去花店拿月光花', where: at(20404, 44, 13, '乌力花店') } };
      if (c.end(6)) return { kind: 'doing', step: { text: '帮乌力斯凯送信', where: yo, tip: '身上没贝壳听不懂乌力说话' } };
      const n = c.count('不可思议的贝壳');
      // 商人要等接了 6 号才给贝壳（没接时点他没反应，M8 实测），所以先去接
      if (!c.now(6)) return { kind: 'todo', step: { text: '找年青人，答应帮忙', where: at(20401, 12, 13, '年青人') } };
      if (n >= 2) return { kind: 'doing', step: { text: '带 2 个贝壳给年青人', where: at(20401, 12, 13, '年青人'), tip: '留 1 个贝壳，7、8 号要用' } };
      return { kind: 'todo', step: { text: n ? '再要一个贝壳' : '找商人要 2 个贝壳', where: at(4000, 71, 97, '玛丽娜丝的商人'), tip: '只拿 1 个就做不了 7、8 号' } };
    },
  },
  {
    id: 'g17', title: G + '龙的巢穴（17 号）', level: 40,
    state: (c) => {
      if (c.end(17)) return { kind: 'done', reward: '龙之衣 / 龙之枪 / 龙之铠 选一件' };
      const jade: [string, string, Where][] = [
        ['疾速的龙的玉', '疾速之龙', at(20804, 33, 5, '龙的巢穴 4 楼')],
        ['刚气的龙的玉', '刚气之龙', at(20805, 36, 4, '龙的巢穴 5 楼')],
        ['钢格的龙的玉', '刚格之龙', at(20806, 46, 13, '龙的巢穴 6 楼')],
      ];
      const miss = jade.filter(([j]) => !c.has(j));
      if (!miss.length) return { kind: 'doing', step: { text: '龙玉给守卫，换装备', where: at(20807, 11, 37, '关卡守卫'), tip: '三样装备只能选一样' } };
      if (!c.has('龙的魅力之笛')) return { kind: 'todo', step: { text: '找守护者要笛子', where: at(20801, 13, 63, '守护者') } };
      const [j, dragon, w] = miss[0];
      return { kind: 'doing', step: { text: `打赢${dragon}（还差 ${miss.length} 颗）`, where: w, tip: '带着笛子在这层打怪，龙才会出' } };
    },
  },
  {
    id: 'g18', title: G + '樵夫巴尔的斧头（18、19 号）', level: 15,
    state: (c) => {
      const haan = at(20508, 12, 11, '造斧专家哈恩'), baru = at(3300, 60, 75, '樵夫巴尔');
      if (c.end(18)) return c.has('折断的斧头')
        ? { kind: 'doing', step: { text: '（可选）斧头给哈恩改造', where: haan } }
        : { kind: 'done', reward: '巴尔的推荐书（去加加村打工）、哈恩改造的斧头' };
      if (c.has('哈恩的斧头')) return { kind: 'doing', step: { text: '斧头交给樵夫巴尔', where: baru } };
      const pot = c.memo('哈恩的壶');
      if (pot.some((m) => m.includes('水满'))) return { kind: 'doing', step: { text: '满壶交给哈恩', where: haan } };
      if (pot.length) return { kind: 'doing', step: { text: '去洞窟最底层装水', where: at(20507, 32, 29, '看守用水的科巴尔特') } };
      if (c.has('斧头制作依赖书')) return { kind: 'doing', step: { text: '找锻冶场的哈恩', where: haan } };
      return { kind: 'todo', step: { text: '巴尔要一把好斧头', where: baru } };
    },
  },
  {
    id: 'gwood', title: G + '木材商的打工（能反复做）', level: 15,
    state: (c) => {
      const sai = at(3000, 114, 69, '木材商人赛尚');
      if (c.has('采伐许可证')) {
        const n = c.count('良质的木材');
        return { kind: 'doing', step: { text: `去森林打木材（${n} 根）`, where: n >= 5 ? sai : at(200, 700, 420, '加加村东边的森林') } };
      }
      if (c.has('巴尔的推荐书')) return { kind: 'doing', step: { text: '推荐书交给木材商人', where: sai } };
      return { kind: c.end(18) ? 'done' : 'locked', step: { text: '先做樵夫巴尔的斧头' }, reward: '木材换过石币了（推荐书交一次就收走）' };
    },
  },
  {
    id: 'g20', title: G + '奇喀喀村长的女儿（20、21、22 号）', level: 35,
    state: (c) => {
      const jide = at(3406, 27, 14, '吉德'), qiang = at(20607, 68, 5, '强恩'), sala = at(20608, 9, 3, '沙拉');
      if (c.end(21)) return { kind: 'done', reward: '山贼的小东西（强恩随机给）、卡娜的木笛（复活精灵 Lv2）' };
      if (c.has('给双亲的信')) return { kind: 'doing', step: { text: '信交给吉德', where: jide } };
      if (c.end(22)) return { kind: 'doing', step: { text: '再找沙拉拿信', where: sala } };
      if (c.now(21)) return { kind: 'doing', step: { text: '跟强恩夫妻说一声', where: at(20607, 71, 7, '强恩的妻子') } };
      if (c.end(20)) return { kind: 'doing', step: { text: '发饰交给沙拉', where: sala } };
      if (c.now(20)) return c.has('母亲的发饰')
        ? { kind: 'doing', step: { text: '去山贼窝找强恩', where: qiang, tip: '7 楼要打一场三对一决斗' } }
        : { kind: 'doing', step: { text: '找吉德的儿子拿发饰', where: at(3406, 28, 17, '吉德的儿子') } };
      if (c.has('开在奇喀喀的花')) return { kind: 'doing', step: { text: '戴着花找吉德', where: jide, tip: '别再点凯伊，花会被收回' } };
      return { kind: 'todo', step: { text: '帮凯伊劝吉德', where: at(3400, 59, 66, '吉德的朋友凯伊') } };
    },
  },
  {
    id: 'gjba', title: G + 'JBA 认定证（考饲育员）', level: 35,
    state: (c) => c.has('JBA认定证') ? { kind: 'done', reward: 'JBA认定证（魅 +3，以后从 3 楼直接进本部）' }
      : { kind: 'todo', step: { text: '走到 8 楼找审查员打一场', where: at(20710, 6, 3, 'JBA人员'), tip: '洞里的人很强，最好组队' } },
  },
  {
    id: 'gpara', title: G + '麻痹解药（能反复做）', level: 20,
    state: (c) => {
      if (c.has('麻痹解药')) return { kind: 'doing', step: { text: '解药交给小孩的父亲', where: at(3305, 15, 14, '小孩的父亲') } };
      const bones = c.count('逃走呼拔拔的骨');
      if (bones >= 10) return { kind: 'doing', step: { text: '找药剂师做解药', where: at(3305, 12, 14, '乌鲁力的药剂师') } };
      if (c.has('克萨拉奇的竖琴')) return { kind: 'doing', step: { text: `打逃走呼拔拔攒骨（${bones}/10）`, where: at(200, 650, 670, '多多和乌鲁力之间的悬崖') } };
      if (c.has('阿萨Lv3鸣子')) return { kind: 'done', reward: '阿萨Lv3鸣子（魅 +3、大地精灵 Lv3）' };
      return { kind: 'todo', step: { text: '对吉萨拉奇说“果实鸡尾酒”', where: at(3200, 85, 53, '吉萨拉奇') } };
    },
  },
  {
    id: 'gmaren', title: G + '马伦的卡特利奴（能反复做）', level: 15,
    state: (c) => {
      const maren = at(3412, 15, 15, '大哭特哭的马伦');
      if (c.has('加特利奴喜爱的食物')) {
        const p = c.pets.find((q) => q.name.includes('特利奴'));
        if (p) return { kind: 'doing', step: { text: '卡特利奴交给马伦', where: maren, tip: p.shown === p.name ? '别改名，改了只给毒蘑菇' : '改过名只给毒蘑菇，改回原名' } };
        return { kind: 'doing', step: { text: '带着食物去花田抓卡特利奴', where: at(200, 290, 920, '奇喀喀北边的花田') } };
      }
      if (c.has('马伦的葡萄') || c.has('马伦的毒蘑菇')) return { kind: 'done', reward: '马伦的葡萄 / 毒蘑菇（战斗中用）' };
      return { kind: 'todo', step: { text: '马伦的加特力奴跑了', where: maren } };
    },
  },
);

/** 不靠事件标记的指引：练级去哪、怎么去第二个岛 */
function guides(c: Ctx): Step[] {
  const out: Step[] = [];
  const lv = c.level;
  if (lv < 15) out.push({ text: `在村外野外打怪`, place: '村外', where: at(100, 628, 490, '萨姆吉尔村西门外') });
  else if (lv < 20) out.push({ text: '去柯奥山小洞窟 5 楼练', place: '柯奥山小洞窟 5 楼', where: at(11005, 45, 30, '柯奥山的小洞窟 5 楼') });
  else if (lv < 23) out.push({ text: '去海底通路地下 2 楼练', place: '海底通路 2 楼', where: at(10202, 9, 7, '海底通路地下 2 楼入口'), tip: '没带宠物打不过' });
  else if (lv < 25) out.push({ text: '去往柯尔克的道路 2 楼练', place: '往柯尔克的道路 2 楼', where: at(10102, 46, 44, '往柯尔克的道路 2 楼入口') });
  else if (lv < 27) out.push({ text: '去往柯尔克的道路 3 楼练', place: '往柯尔克的道路 3 楼', where: at(10103, 13, 8, '往柯尔克的道路 3 楼入口') });
  else if (lv < 30) out.push({ text: '去阿布的洞窟地下 5 楼练', place: '阿布的洞窟 5 楼', where: at(10005, 47, 23, '阿布的洞窟地下 5 楼入口') });
  // 30~50 级在第二个岛（第二个岛事件攻略.md 第 13 节，M8 实测：同级宠物 + 仪之兜、重的铠、杉的手环）
  else if (lv < 38) out.push({ text: '去龙的巢穴 2 楼练', place: '龙的巢穴 2 楼', where: at(20802, 10, 3, '龙的巢穴 2 楼入口') });
  else if (lv < 45) out.push({ text: '去龙的巢穴 3 楼练', place: '龙的巢穴 3 楼', where: at(20803, 21, 7, '龙的巢穴 3 楼入口') });
  else if (lv < 50) out.push({ text: '留在龙的巢穴 3 楼练', place: '龙的巢穴 3 楼', where: at(20803, 21, 7, '龙的巢穴 3 楼入口') });
  if (lv >= 15) {
    if (c.floor === 200 || (c.floor >= 3000 && c.floor < 5000)) out.push({ text: '回第一个岛：走海底通路' });
    else if (c.has('通行证')) out.push({ text: '去第二个岛：出示通行证', where: at(10202, 22, 28, '海底洞窟关卡') });
    else out.push({ text: '买通行证去第二个岛', where: at(1100, 86, 107, '贩卖通行证') });
  }
  return out;
}

// ---- 新手指引：现在可以干嘛（12-11 老板：“不然不知道当前可以干嘛，也不知道推荐的任务”）----
/** 医院护士（data/npc 里各村 *05 医院的护士，野外两岛各有几个） */
const NURSE: Where[] = [
  at(1005, 17, 13, '萨姆吉尔的护士'), at(1105, 18, 13, '柯奥的护士'), at(1205, 13, 7, '柯尔克的护士'), at(1405, 13, 13, '卡坦的护士'), at(2005, 23, 9, '玛丽娜丝的护士'),
  at(100, 343, 464, '森林的护士'), at(100, 180, 339, '洞窟前的护士'),
  at(3005, 18, 17, '加加的护士'), at(3105, 12, 13, '塔姆塔姆的护士'), at(3205, 16, 13, '多多的护士'), at(3305, 21, 16, '乌鲁力的护士'), at(3405, 18, 12, '奇喀喀的护士'), at(4005, 18, 16, '卡鲁它那的护士'),
  at(200, 405, 374, '森林的护士'), at(200, 449, 985, '海岸的护士'),
];
const onIsland2 = (f: number) => f === 200 || f === 201 || (f >= 3000 && f < 5000) || f >= 20000;
/** 离自己最近的护士：同一个村（门牌号前两位一样）> 同一片野外按距离 > 本岛的主村 */
function nearestNurse(c: Ctx): Where {
  const village = NURSE.find((n) => n.floor >= 1000 && Math.floor(n.floor / 100) === Math.floor(c.floor / 100));
  if (village) return village;
  const field = NURSE.filter((n) => n.floor === c.floor).sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y));
  if (field.length) return field[0];
  return onIsland2(c.floor) ? NURSE[11] : NURSE[1];
}
/** 能反复做的、活动类的，不当主线推荐 */
const SIDE = new Set(['sot', 'rion', 'gwood', 'gpara', 'gmaren']);
interface Rec { title: string; step: Step; qid?: string }
/** 一次只推荐一件事：先保命（血少回医院）→ 没宠物先抓 → 进行中的任务 → 等级够、在本岛、离得近的主线 → 练级点 */
function recommend(rows: Row[], c: Ctx): Rec {
  if (c.maxHp > 0 && c.hp < c.maxHp * 0.3) {
    const n = nearestNurse(c);
    return { title: '回医院', step: { text: '血少：先去医院补血', where: n } };
  }
  if (!c.pets.length) return { title: '抓宠物', step: { text: '先去野外抓一只宠物', where: c.floor === 200 || c.floor >= 3000 && c.floor < 5000 ? at(200, 405, 380, '加鲁卡野外') : at(100, 628, 490, '萨姆吉尔村西门外'), tip: '打到血少再按“捕捉”' } };
  const isl = onIsland2(c.floor);
  const here = (r: Row) => !!r.s.step?.where && onIsland2(r.s.step.where.floor) === isl;
  const near = (r: Row) => (r.s.step?.where?.floor === c.floor ? 0 : 1);
  const doing = rows.filter((r) => r.s.kind === 'doing' && r.s.step?.where && !SIDE.has(r.q.id) && c.level >= suggestLv(r.q)).sort((a, b) => Number(here(b)) - Number(here(a)) || near(a) - near(b));
  if (doing.length) return { title: doing[0].q.title, step: doing[0].s.step!, qid: doing[0].q.id };
  // 比自己低 15 级以上的小任务往后放（30 级先推成人仪式，不推 1 级的送花）；同一档里离得近的先、等级高的先
  const stale = (r: Row) => Number(c.level - r.q.level > 15);
  const todo = rows.filter((r) => r.s.kind === 'todo' && c.level >= suggestLv(r.q) && here(r) && !SIDE.has(r.q.id)).sort((a, b) => stale(a) - stale(b) || near(a) - near(b) || b.q.level - a.q.level);
  if (todo.length) return { title: todo[0].q.title, step: todo[0].s.step!, qid: todo[0].q.id };
  const g = guides(c)[0];
  // 等级不够走任务的路：说清楚练到几级、为了哪个任务
  const wait = rows.filter((r) => (r.s.kind === 'doing' || (r.s.kind === 'todo' && c.level >= r.q.level)) && here(r) && !SIDE.has(r.q.id) && c.level < suggestLv(r.q))
    .sort((a, b) => suggestLv(a.q) - suggestLv(b.q))[0];
  if (wait) return { title: '先练级', step: { ...g, text: `先在${g.place ?? '这里'}练到 ${suggestLv(wait.q)} 级`, tip: undefined } };
  return { title: '练级', step: g };
}

interface QLv { need: number; suggest: number; lo: number; hi: number; via: string[] }
const LV = QUEST_LV as Record<string, QLv>;
/** 建议几级去做：路上的怪最高几级和任务本身要求的等级，取大的 */
/** 自动算不准的手动改（12-11 老板：SOT 1 级就显示能接，其实 12 站里有两站在 32~48 级的地城，自动算只看了报名那一站） */
const LV_FIX: Record<string, number> = { sot: 35 };
const suggestLv = (q: QuestDef) => Math.max(q.level, LV_FIX[q.id] ?? LV[q.id]?.suggest ?? q.level);
/** “建议 10 级以上，路上的怪 1~10 级” */
function lvText(q: QuestDef) { return `${suggestLv(q)} 级`; }

const KIND_NAME: Record<Kind, string> = { doing: '进行中', todo: '可以接', done: '做完了', locked: '还不能接' };
const TRACK_KEY = 'sa.quest.track';

interface Row { q: QuestDef; s: QState }

export class QuestPanel {
  private box: HTMLDivElement;
  private bar: HTMLDivElement;          // 小地图下面的追踪条
  private end: number[] = [];
  private now: number[] = [];
  private got = false;
  private askedAt = 0;
  private status: StatusStore;
  private trackedId: string | null = null;  // 玩家点了“追踪”的任务；没点就显示推荐。每个角色分开存
  private trackedFor = '';
  private get tracked(): string | null {
    const who = this.status.player.name ?? '';
    if (who !== this.trackedFor) { this.trackedFor = who; try { this.trackedId = localStorage.getItem(`${TRACK_KEY}.${who}`); } catch { this.trackedId = null; } }
    return this.trackedId;
  }
  private lastKey = '';
  private showDone = false;
  /** 要标记（发 "@quest"） */
  onRequest: () => void = () => {};
  /** 点了“前往” */
  onGuide: (floor: number, x: number, y: number, label: string) => void = () => {};
  /** 追踪的目标变了（小地图上闪的点） */
  onGoal: (g: { floor: number; x: number; y: number; label: string } | null) => void = () => {};
  floorName: (floor: number) => string = (f) => `地图 ${f}`;
  currentFloor: () => number = () => 0;
  currentPos: () => { x: number; y: number } = () => ({ x: 0, y: 0 });
  /** 伙伴 1 信息（M9：在 e16 交 30 级贝鲁卡前插入“去萨姆吉尔村广场找伙伴”一步，入队后消失） */
  companionInfo: () => { name: string; joined: boolean; floor: number; x: number; y: number } | null = () => null;

  constructor(host: HTMLElement, status: StatusStore) {
    this.status = status;
    this.box = document.createElement('div');
    this.box.className = 'panel'; this.box.id = 'quests'; this.box.hidden = true;
    host.append(this.box);
    this.bar = document.createElement('div');
    this.bar.id = 'qtrack'; this.bar.hidden = true;
    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      if (e.key === 'q' || e.key === 'Q') this.toggle();
    });
    // 进游戏后还没拿到标记就隔几秒要一次（追踪条不开面板也要有内容）
    setInterval(() => { if (!this.got && this.currentFloor()) this.ask(); }, 4000);
    // 走动、换图以后“离得近”的推荐会变，隔几秒重算一次（不发包）
    setInterval(() => { if (this.got) this.updateTracker(); }, 3000);
  }
  /** 追踪条的格子（挂在小地图下面） */
  get trackerEl() { return this.bar; }
  get open() { return !this.box.hidden; }
  toggle() {
    if (this.box.hidden) claimSlot('left', this.box, () => { this.box.hidden = true; });
    this.box.hidden = !this.box.hidden;
    if (!this.box.hidden) { this.ask(); this.render(); }
  }
  private ask() { const t = performance.now(); if (t - this.askedAt < 1200) return; this.askedAt = t; try { this.onRequest(); } catch { /* 还没连上 */ } }
  /** 服务端回了标记 */
  setFlags(end: number[], now: number[]) { this.end = end; this.now = now; this.got = true; if (this.open) this.render(); this.updateTracker(); }
  /** 对话框关了、道具变了：任务可能有进展，重新要一次（追踪条一直要跟着走） */
  refresh() { this.ask(); }

  private ctx(): Ctx {
    const bit = (arr: number[], n: number) => ((arr[n >> 5] ?? 0) >>> (n & 31) & 1) === 1;
    const items = this.status.items.filter(Boolean) as { name: string; memo: string; pile?: number }[];
    return {
      end: (n) => bit(this.end, n), now: (n) => bit(this.now, n),
      has: (name) => items.some((i) => i.name === name),
      pets: this.status.pets.filter(Boolean).map((p) => ({ name: p!.name, shown: p!.freeName || p!.name, level: p!.level })),
      count: (name) => items.filter((i) => i.name === name).reduce((n, i) => n + Math.max(1, i.pile ?? 1), 0),
      memo: (name) => items.filter((i) => i.name === name).map((i) => i.memo),
      level: this.status.player.level ?? 1, floor: this.currentFloor(), ...this.currentPos(),
      hp: this.status.player.hp ?? 0, maxHp: this.status.player.maxHp ?? 0,
      learnride: this.status.player.learnride ?? 0, gold: this.status.player.gold ?? 0, name: this.status.player.name ?? '',
      companion: this.companionInfo(),
    };
  }
  /** 给自动化检查用：每个任务现在的状态 */
  debugStates() { const c = this.ctx(); return QUESTS.map((q) => ({ id: q.id, ...q.state(c), lv: q.level })); }
  debugTracked() { const c = this.ctx(); return this.current(this.rows(c), c); }
  /** 追踪条现在显示什么：玩家点了追踪的任务（还能做），没有就是“现在可以干嘛”的推荐 */
  private current(rows: Row[], c: Ctx): Rec {
    const mine = rows.find((r) => r.q.id === this.tracked);
    if (mine && this.canDo(mine, c) && mine.s.step) return { title: mine.q.title, step: mine.s.step, qid: mine.q.id };
    return recommend(rows, c);
  }

  /** 排好序：同一类里按等级从低到高；人在第二个岛时加鲁卡的排前面 */
  private rows(c: Ctx): Row[] {
    const onG = c.floor === 200 || c.floor === 201 || (c.floor >= 3000 && c.floor < 5000) || c.floor >= 20000;
    const isG = (q: QuestDef) => Number(q.id.startsWith('g'));
    return QUESTS.map((q) => ({ q, s: q.state(c) }))
      .sort((a, b) => (onG ? isG(b.q) - isG(a.q) : 0) || a.q.level - b.q.level);
  }
  private canDo(r: Row, c: Ctx) { return r.s.kind === 'doing' || (r.s.kind === 'todo' && c.level >= r.q.level); }
  /** 追踪哪个：玩家点过的（还能做就一直跟它），没有就挑第一个进行中的，再没有挑等级够的第一个可以接 */
  private pick(rows: Row[], c: Ctx): Row | null {
    const id = this.current(rows, c).qid;
    return rows.find((r) => r.q.id === id) ?? null;
  }
  private track(id: string | null) {
    void this.tracked;   // 先按当前角色读一次
    this.trackedId = id;
    const k = `${TRACK_KEY}.${this.trackedFor}`;
    try { if (id) localStorage.setItem(k, id); else localStorage.removeItem(k); } catch { /* 无痕窗口 */ }
    this.updateTracker();
    if (this.open) this.render();
  }

  private navText = '';
  /** 带路的进展（world.onNav）：只在追踪条里显示当前这一段 */
  setNav(t: string) { if (t === this.navText) return; this.navText = t; this.updateTracker(); }
  /** 小地图下面那条：追踪的任务现在这一步，做完自动换下一步 */
  updateTracker() {
    if (!this.got) return;
    const c = this.ctx(), r = this.current(this.rows(c), c);
    const step = r.step, w = step.where;
    const key = `${r.qid ?? ''}|${step.text}`;
    const changed = key !== this.lastKey && this.lastKey !== '';
    this.lastKey = key;
    this.onGoal(w ? { floor: w.floor, x: w.x, y: w.y, label: w.who } : null);
    this.bar.replaceChildren();
    this.bar.hidden = false;
    const mine = !!r.qid && r.qid === this.tracked;
    this.bar.classList.toggle('rec', !mine);
    const head = el('div', 'qthead');
    head.append(el('span', 'qtname', r.title));
    head.title = '点一下打开任务面板（Q）';
    head.onclick = () => this.toggle();
    this.bar.append(head, el('div', 'qttext', step.text));
    if (w) this.bar.append(this.whereRow(w, true));   // 12-11 老板：追踪条只要 标题 + 一句话 + 前往（带路进展那行也不要了）
    if (changed) { this.bar.classList.remove('qtnew'); void this.bar.offsetWidth; this.bar.classList.add('qtnew'); }
  }

  private whereRow(w: Where, compact = false) {
    const row = el('div', 'qwhere');
    // 12-11 老板：坐标不显示，只写地名 · NPC
    const place = this.floorName(w.floor);
    if (!compact) row.append(el('span', '', place === w.who ? place : `${place} · ${w.who}`));
    const go = el('button', '', '前往');
    go.title = w.floor === this.currentFloor() ? '在这张图上，直接走过去' : '跨地图：按传送门一段段走过去（中间有要道具或等级的关卡会停下来提示）';
    go.onclick = () => this.onGuide(w.floor, w.x, w.y, `${w.who}（${this.floorName(w.floor)}）`);
    row.append(go);
    return row;
  }

  render() {
    const c = this.ctx();
    this.updateTracker();
    this.box.replaceChildren();
    // 标题是木牌图（方向 D），关闭钮放右上角
    const head = el('div', 'qhead');
    head.append(el('div', 'title', '任务'));
    const close = el('button', 'sk-close', '关闭'); close.onclick = () => this.toggle();
    head.append(close);
    this.box.append(head);
    if (!this.got) this.box.append(el('div', 'note', '正在向服务端要任务进度……（要服务端补丁 0019，老服务端没有的话任务都显示“可以接”）'));
    const sec = (title: string) => { const h = el('div', 'qsec', title); this.box.append(h); return h; };
    const rec = this.current(this.rows(c), c);
    sec(this.tracked && rec.qid === this.tracked ? '正在追踪' : '现在可以干嘛');
    { const d = this.stepCard(null, rec.step); d.classList.add('cur'); d.prepend(el('div', 'qtitle', rec.title)); this.box.append(d);
      if (this.tracked) { const b = el('button', 'qtrackbtn', '不追了，看推荐'); b.onclick = () => this.track(null); d.append(b); } }
    sec('练级和去向');
    for (const g of guides(c)) this.box.append(this.stepCard(null, g));
    const rows = this.rows(c), cur = this.pick(rows, c);
    const doing = rows.filter((r) => r.s.kind === 'doing');
    // 12-11 老板：10 级了恐龙博士（能接 10、建议 15）还看不到。够接的等级、离建议等级差 5 级以内就列出来（标签写建议等级）
    const ok = rows.filter((r) => r.s.kind === 'todo' && c.level >= r.q.level && c.level >= suggestLv(r.q) - 5);
    const done = rows.filter((r) => r.s.kind === 'done');
    if (doing.length) { sec('进行中'); for (const r of doing) this.box.append(this.stepCard(r, r.s.step, 'doing', cur)); }
    if (ok.length) { sec('现在能接'); for (const r of ok) this.box.append(this.stepCard(r, r.s.step, 'todo', cur)); }
    // 12-11 老板：等级不够、还不能接的不显示，够级了自己出现在“现在能接”
    if (done.length) {
      const h = sec(`${this.showDone ? '▾' : '▸'} 做完了（${done.length} 个，点开看奖励）`);
      h.classList.add('qfold');
      h.onclick = () => { this.showDone = !this.showDone; this.render(); };
      if (this.showDone) for (const r of done) { const d = el('div', 'qcard dim'); d.append(el('div', 'qtitle', r.q.title), el('div', 'qtext', `奖励：${r.s.reward ?? ''}`)); this.box.append(d); }
    }
  }

  private stepCard(r: Row | null, step?: Step, kind?: Kind, cur?: Row | null) {
    const d = el('div', 'qcard');
    if (r) {
      const t = el('div', 'qtitle');
      t.append(el('span', '', r.q.title));
      const on = cur?.q.id === r.q.id;
      const b = el('button', 'qtrackbtn' + (on ? ' on' : ''), on ? '追踪中' : '追踪');
      b.title = '追踪：小地图下面一直显示这个任务的下一步，小地图上闪目标';
      b.onclick = () => this.track(r.q.id);
      // 建议等级只写个短标签（12-11 老板）
      t.append(el('span', 'qlv' + (kind === 'doing' && (this.status.player.level ?? 1) < suggestLv(r.q) ? ' warn' : ''), lvText(r.q)), b);
      d.append(t);
      if (on) d.classList.add('cur');
    }
    if (step) {
      d.append(el('div', 'qtext', step.text));
      if (step.where) d.append(this.whereRow(step.where));
      if (step.tip) d.append(el('div', 'qtip', '⚠ ' + step.tip));
    }
    return d;
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
