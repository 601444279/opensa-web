// M9 第一个 AI 伙伴：基础配置与本机持久化（密码、名字、入队状态只存 localStorage，不写进仓库）。
import { skey } from '../store.ts';

/** 伙伴 1 站位：萨姆吉尔村（1000）中心广场，记录点 (92, 99) 旁两格 */
export const COMPANION1_HOME = { floor: 1000, x: 90, y: 99, place: '萨姆吉尔村广场' } as const;

/** 伙伴的造型、发色、性格全随机（12-11 老板定）。造型/脸图公式照建角色界面 charmake.ts：
 *  12 个人物 × 4 种颜色，造型 = 100000 + 人物×20 + 颜色×5，脸图 = 30000 + 人物×100 + 颜色×25 + 眼×5 + 嘴 */
export interface CompanionLook { who: number; color: number; eye: number; mouth: number }
export const lookGfx = (l: CompanionLook) => 100000 + l.who * 20 + l.color * 5;
export const lookFace = (l: CompanionLook) => 30000 + l.who * 100 + l.color * 25 + l.eye * 5 + l.mouth;
const rnd = (n: number) => Math.floor(Math.random() * n);
function randomLook(): CompanionLook { return { who: rnd(12), color: rnd(4), eye: 0, mouth: 0 }; } // 眼睛嘴巴照建角色界面固定 0（charmake.ts 第 3 行）

/** 性格：只影响说话口气（入队对话、入队/回队/离队时说的话） */
export const PERSONALITIES = {
  hot: { name: '热血', intro: '一直想离开村子出去闯闯，浑身力气没处使！', ask: '30 级的贝鲁卡？听着就带劲，带上我！', join: '走走走，先打哪个？', back: '我回来啦，接着干！', leave: '那我先回广场练练拳，想我了就来找我。' },
  calm: { name: '沉稳', intro: '在村里待了很久，想到外面看看。', ask: '一个人去抓 30 级的贝鲁卡太冒险了，我陪你去。', join: '准备好了，跟在你后面。', back: '我在，继续吧。', leave: '我回广场等你，需要时再来。' },
  shy: { name: '腼腆', intro: '那个……我、我也想出去冒险……', ask: '贝鲁卡有点可怕……不过跟你一起的话，我愿意去。', join: '请、请多关照！', back: '我、我回来了……', leave: '我先回广场了……记得来找我哦。' },
  jolly: { name: '乐天', intro: '哈哈，在村里闲得都快长蘑菇了！', ask: '抓贝鲁卡？好玩好玩，算我一个！', join: '出发出发！今天一定是好日子～', back: '嘿嘿，想我了吧？', leave: '好嘞，我回广场晒太阳去～' },
} as const;
export type PersonalityId = keyof typeof PERSONALITIES;
const PIDS = Object.keys(PERSONALITIES) as PersonalityId[];

/** 原创中文名池（避免与原版 NPC 重名） */
const NAME_POOL = ['阿石', '岩风', '岚歌', '山野', '苍木', '赤羽', '星岩', '青川', '风鸣', '野火'];

export interface CompanionSave {
  /** 派生账号名（<老板账号前13位>_p1） */
  account: string;
  /** 自动生成的登录密码（只存本机 localStorage） */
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
  /** 随机的造型发色和性格（建角前定下，之后不变） */
  look: CompanionLook;
  personality: PersonalityId;
}

/** 根据老板账号派生伙伴账号：原版服务端只允许字母和数字（带下划线会被拒绝），截取前 14 位再拼 c1 */
export function companionAccount(ownerUser: string, idx = 1): string {
  const base = ownerUser.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14) || 'comp';
  return `${base}c${idx}`;
}

function randomPass(len = 10): string {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < len; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function pickName(): string {
  return NAME_POOL[Math.floor(Math.random() * NAME_POOL.length)];
}

function saveKey(ownerUser: string, ownerChar: string): string {
  return skey(`sa.companion1.${ownerUser}.${ownerChar}`);
}

export function loadCompanionSave(ownerUser: string, ownerChar: string): CompanionSave {
  const key = saveKey(ownerUser, ownerChar);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CompanionSave>;
      if (parsed.account && parsed.pass && parsed.charName) {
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
  const name = pickName();
  const fresh: CompanionSave = {
    account: companionAccount(ownerUser, 1),
    pass: randomPass(),
    charName: name,
    displayName: name,
    joined: false,
    introShown: false,
    levelInited: false,
    look: randomLook(),
    personality: PIDS[rnd(PIDS.length)],
  };
  saveCompanion(ownerUser, ownerChar, fresh);
  return fresh;
}

export function saveCompanion(ownerUser: string, ownerChar: string, data: CompanionSave): void {
  try {
    localStorage.setItem(saveKey(ownerUser, ownerChar), JSON.stringify(data));
  } catch { /* 隐私模式忽略 */ }
}
