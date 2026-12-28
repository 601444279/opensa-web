// M9 AI 伙伴（1~4）：基础配置与本机持久化（浏览器保留本机副本，正式服按角色加密同步）。
import { roleAccount, legacyAccount } from './account.ts';
import { skey } from '../store.ts';

export interface CompanionHome { floor: number; x: number; y: number; place: string }
/** 伙伴 1 站位：萨姆吉尔村（1000）中心广场，记录点 (92, 99) 旁两格 */
export const COMPANION1_HOME: CompanionHome = { floor: 1000, x: 90, y: 99, place: '萨姆吉尔村广场' };

const bit = (arr: number[], n: number) => (((arr[n >> 5] ?? 0) >>> (n & 31)) & 1) === 1;
/** 四个伙伴（路线图-里程碑9：12-10 定解锁，12-16 老板要 2~4 做进游戏）：
 *  站在各自村子记录点旁两格；hometown 是建角色时的出生村（0 萨姆吉尔 1 玛丽娜丝 2 加加 3 卡鲁它那）。 */
export interface CompanionDef {
  idx: number;
  home: CompanionHome;
  hometown: number;
  /** 老板任务标记（e 完成、n 进行中）满足就解锁 */
  unlock: (end: number[], now: number[]) => boolean;
  /** 解锁时弹的提示：谁说的、说什么 */
  intro: { speaker: string; text: string };
}
export const COMPANION_DEFS: CompanionDef[] = [
  { idx: 1, home: COMPANION1_HOME, hometown: 0,
    unlock: (e, n) => bit(e, 15) || bit(n, 16),
    intro: { speaker: '恐龙博士哈鲁', text: '30 级的贝鲁卡不好对付，一个人去太危险，萨姆吉尔村广场有个想出去闯闯的年轻人，去找他帮忙吧。' } },
  { idx: 2, home: { floor: 2000, x: 63, y: 58, place: '玛丽娜丝渔村广场' }, hometown: 1,
    unlock: (e) => bit(e, 13),
    intro: { speaker: '老人萨顿', text: '你连盗贼三兄弟都对付得了！玛丽娜丝渔村广场有个年轻人一直想找人一起冒险，去看看吧。' } },
  { idx: 3, home: { floor: 3000, x: 92, y: 97, place: '加加村广场' }, hometown: 2,
    unlock: (e) => bit(e, 21),
    intro: { speaker: '村长的女儿沙拉', text: '谢谢你帮我和强恩！加加村广场有个很能打的人在找同伴，下面的洞窟越来越难，带上他吧。' } },
  { idx: 4, home: { floor: 4000, x: 64, y: 55, place: '卡鲁它那村广场' }, hometown: 3,
    unlock: (e) => bit(e, 41) || bit(e, 42),
    intro: { speaker: '卡鲁它那村的传闻', text: '听说玄黄洞窟的风之竖琴被你拿到了。卡鲁它那村广场有个高手想跟你一起走，去找他吧。' } },
];

/** 伙伴建角时按队伍缺项随机选择。造型/脸图公式照建角色界面 charmake.ts：
 *  12 个人物 × 4 种颜色，造型 = 100000 + 人物×20 + 颜色×5，脸图 = 30000 + 人物×100 + 颜色×25 + 眼×5 + 嘴 */
export interface CompanionLook { who: number; color: number; eye: number; mouth: number }
export const lookGfx = (l: CompanionLook) => 100000 + l.who * 20 + l.color * 5;
export const lookFace = (l: CompanionLook) => 30000 + l.who * 100 + l.color * 25 + l.eye * 5 + l.mouth;
const rnd = (n: number) => Math.floor(Math.random() * n);
function randomLook(): CompanionLook { return { who: rnd(12), color: rnd(4), eye: 0, mouth: 0 }; } // 眼睛嘴巴照建角色界面固定 0（charmake.ts 第 3 行）

/** 四种老虎（造型 100327~100330）按「人物×颜色」分谁能骑，每种人物每种颜色只能骑其中一只（服务端 char_base.c ridePetTable 算出来的）。
 *  TIGER_OF[人物][颜色] = 第几只老虎（0 是 100327） */
const TIGER_OF = [[2, 0, 3, 1], [1, 2, 0, 3], [1, 3, 0, 2], [2, 0, 3, 1], [1, 0, 3, 2], [2, 1, 3, 0], [0, 3, 1, 2], [0, 2, 3, 1], [3, 2, 0, 1], [1, 3, 2, 0], [2, 1, 0, 3], [3, 0, 2, 1]];
/** 从头像图号反推人物和颜色（脸图 = 30000 + 人物×100 + 颜色×25 + …） */
export function lookFromFace(face: number): CompanionLook | null {
  if (face < 30000 || face >= 31200) return null;
  return { who: Math.floor((face - 30000) / 100), color: Math.floor(((face - 30000) % 100) / 25), eye: 0, mouth: 0 };
}
// ridePetTable 中每种基础人物恰好对应一组限定坐骑。
const MOUNT_OF = [100352, 100396, 100351, 100353, 100396, 100353,
                  100354, 100354, 100352, 100351, 100353, 100396];
const LOOKS = TIGER_OF.flatMap((row, who) => row.map((_, color) => ({ who, color, eye: 0, mouth: 0 })));
export const mount = (l: CompanionLook) => MOUNT_OF[l.who];
export const tigerNames = ['绿虎', '黄虎', '红虎', '金虎'];
export const tiger = (l: CompanionLook) => TIGER_OF[l.who][l.color];

// 只抽仍能凑齐五组坐骑、四虎和四色的造型，避免最后一人无解。
export function pickTeamLook(team: CompanionLook[]): CompanionLook {
  const missing = (party: CompanionLook[]) => LOOKS.filter(l => !party.some(p => mount(p) === mount(l)));
  function canFinish(party: CompanionLook[]): boolean {
    const left = 5 - party.length;
    const colors = new Set(party.map(l => l.color)).size;
    const tigers = new Set(party.map(tiger)).size;
    if (colors + left < 4 || tigers + left < 4) return false;
    if (!left) return new Set(party.map(mount)).size === 5;
    const choices = missing(party);
    // 未来补位的顺序无关，只需要试第一组的所有配色。
    return choices.some(l => mount(l) === mount(choices[0]) && canFinish([...party, l]));
  }
  const candidates = missing(team);
  const valid = candidates.filter(l => canFinish([...team, l]));
  if (valid.length) return { ...valid[rnd(valid.length)] };

  // 老队伍已有重复组时，尽量补缺，保留已招募角色。
  const score = (l: CompanionLook) => (team.some(p => tiger(p) === tiger(l)) ? 0 : 2)
    + (team.some(p => p.color === l.color) ? 0 : 1);
  const top = Math.max(...candidates.map(score));
  const best = candidates.filter(l => score(l) === top);
  return { ...best[rnd(best.length)] };
}

/** 性格：决定属性加点和说话口气（入队对话、入队/重登回队/逃跑走散回队/离队时说的话） */
export const PERSONALITIES = {
  hot: { name: '热血', intro: '一直想离开村子出去闯闯，浑身力气没处使！', ask: '30 级的贝鲁卡？听着就带劲，带上我！', askAny: '听说你很能打，带上我，一起去打更强的家伙！', join: '走走走，先打哪个？', back: '我回来啦，接着干！', rejoin: '刚才跑散了，我这就赶回来啦！', leave: '那我先回广场练练拳，想我了就来找我。' },
  calm: { name: '沉稳', intro: '在村里待了很久，想到外面看看。', ask: '一个人去抓 30 级的贝鲁卡太冒险了，我陪你去。', askAny: '前面的路越来越难走，我陪你一起去。', join: '准备好了，跟在你后面。', back: '我在，继续吧。', rejoin: '刚才走散了，我回到队里了。', leave: '我回广场等你，需要时再来。' },
  shy: { name: '腼腆', intro: '那个……我、我也想出去冒险……', ask: '贝鲁卡有点可怕……不过跟你一起的话，我愿意去。', askAny: '我、我也想变强……可以让我跟着你吗？', join: '请、请多关照！', back: '我、我回来了……', rejoin: '呼……总算找到你了，我回来了……', leave: '我先回广场了……记得来找我哦。' },
  jolly: { name: '乐天', intro: '哈哈，在村里闲得都快长蘑菇了！', ask: '抓贝鲁卡？好玩好玩，算我一个！', askAny: '一个人冒险多无聊，算我一个！', join: '出发出发！今天一定是好日子～', back: '嘿嘿，想我了吧？', rejoin: '哈哈差点走丢，我又跟上啦～', leave: '好嘞，我回广场晒太阳去～' },
} as const;
export type PersonalityId = keyof typeof PERSONALITIES;
const PIDS = Object.keys(PERSONALITIES) as PersonalityId[];

/** 原创中文名池（避免与原版 NPC 重名） */
const NAME_POOL = ['阿石', '岩风', '岚歌', '山野', '苍木', '赤羽', '星岩', '青川', '风鸣', '野火'];

export interface CompanionSave {
  /** 派生账号名（<老板账号前13位>_p1） */
  account: string;
  /** 自动生成的伙伴登录密码，随队伍资料加密同步 */
  pass: string;
  /** 服务端角色真实名（建角时定下） */
  charName: string;
  /** 老板给起的显示名（默认同 charName；改名后同步更新界面和角色称号） */
  displayName: string;
  /** 是否已招募入队（刷新/重登自动回队依据） */
  joined: boolean;
  /** 是否曾弹过博士提示语 */
  introShown: boolean;
  /** 是否已完成首次定级（加入时 = 老板等级 - 2，最低 1） */
  levelInited: boolean;
  /** 外观随服务端存档更新，性格不变 */
  look: CompanionLook;
  personality: PersonalityId;
}

function randomPass(len = 10): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/** 起名避开已有伙伴的名字（几个伙伴不重名） */
function pickName(avoid: string[] = []): string {
  const pool = NAME_POOL.filter((n) => !avoid.includes(n));
  const from = pool.length ? pool : NAME_POOL;
  return from[Math.floor(Math.random() * from.length)];
}

function saveKey(ownerUser: string, ownerChar: string, idx = 1): string {
  return skey(`sa.companion${idx}.${ownerUser}.${ownerChar}`);
}

/** 已经建过角色的其它伙伴的长相（招募过或升过级的才算建过） */
export function otherCompanionLooks(ownerUser: string, ownerChar: string, idx: number): CompanionLook[] {
  const out: CompanionLook[] = [];
  for (const d of COMPANION_DEFS) {
    if (d.idx === idx) continue;
    try { const raw = localStorage.getItem(saveKey(ownerUser, ownerChar, d.idx)); if (raw) { const p = JSON.parse(raw) as Partial<CompanionSave>; if (p.look && (p.joined || p.levelInited)) out.push(p.look); } } catch { /* ignore */ }
  }
  return out;
}

/** 本机已有的其它伙伴名字（新伙伴起名避开） */
export function otherCompanionNames(ownerUser: string, ownerChar: string, idx: number): string[] {
  const out: string[] = [];
  for (const d of COMPANION_DEFS) {
    if (d.idx === idx) continue;
    try { const raw = localStorage.getItem(saveKey(ownerUser, ownerChar, d.idx)); if (raw) { const p = JSON.parse(raw) as Partial<CompanionSave>; if (p.charName) out.push(p.charName); if (p.displayName) out.push(p.displayName); } } catch { /* ignore */ }
  }
  return out;
}

export function loadCompanionSave(ownerUser: string, ownerChar: string, idx = 1): CompanionSave {
  const key = saveKey(ownerUser, ownerChar, idx);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CompanionSave>;
      if (parsed.account && parsed.pass && parsed.charName) {
        // 16 位旧号从未通过服务端的长度检查，只修正这一类无效记录。
        if (parsed.account.length >= 16 && parsed.account === legacyAccount(ownerUser, idx)) {
          parsed.account = roleAccount(ownerUser, ownerChar, idx);
          localStorage.setItem(key, JSON.stringify(parsed));
        }
        return {
          account: parsed.account,
          pass: parsed.pass,
          charName: parsed.charName,
          displayName: parsed.displayName || parsed.charName,
          joined: !!parsed.joined,
          introShown: !!parsed.introShown,
          levelInited: !!parsed.levelInited,
          look: parsed.look ?? randomLook(),
          personality: parsed.personality && parsed.personality in PERSONALITIES ? parsed.personality : PIDS[rnd(PIDS.length)],
        };
      }
    }
  } catch { /* 隐私模式或旧数据损坏 */ }
  const name = pickName(otherCompanionNames(ownerUser, ownerChar, idx));
  const available = new Set(PIDS);
  for (const d of COMPANION_DEFS) {
    if (d.idx === idx) continue;
    try {
      const raw = localStorage.getItem(saveKey(ownerUser, ownerChar, d.idx));
      if (raw) available.delete(JSON.parse(raw).personality);
    } catch { /* 忽略损坏的旧记录 */ }
  }
  const fresh: CompanionSave = {
    account: roleAccount(ownerUser, ownerChar, idx),
    pass: randomPass(),
    charName: name,
    displayName: name,
    joined: false,
    introShown: false,
    levelInited: false,
    look: randomLook(),
    personality: [...available][rnd(available.size)],
  };
  saveCompanion(ownerUser, ownerChar, fresh, idx);
  return fresh;
}

export function saveCompanion(ownerUser: string, ownerChar: string, data: CompanionSave, idx = 1): void {
  try {
    localStorage.setItem(saveKey(ownerUser, ownerChar, idx), JSON.stringify(data));
  } catch { /* 隐私模式忽略 */ }
}
