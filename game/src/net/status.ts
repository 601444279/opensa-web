// 自己的状态：人物数值、道具栏、宠物。照原版客户端 system/netproc.cpp 的 lssproto_S_recv / lssproto_I_recv 解析。
// 状态消息按首字母分类：P 人物，M 血/气/经验，I 整个道具栏，K<n> 第 n 只宠物；道具单格变化走单独的 I 消息（消息号 22）。

/** 62 进制（原版 tool.cpp a62toi） */
export function a62toi(s: string): number {
  let ret = 0, sign = 1;
  for (const c of s) {
    ret *= 62;
    if (c >= '0' && c <= '9') ret += c.charCodeAt(0) - 48;
    else if (c >= 'a' && c <= 'z') ret += c.charCodeAt(0) - 97 + 10;
    else if (c >= 'A' && c <= 'Z') ret += c.charCodeAt(0) - 65 + 36;
    else if (c === '-') sign = -1;
    else return 0;
  }
  return ret * sign;
}

/** 数字 -> 62 进制文本（对象编号在 C/CA 消息里就是这样写的，原版 tool.cpp 的反操作） */
export function itoa62(n: number): string {
  const D = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  if (n === 0) return '0';
  let s = '', v = Math.abs(n);
  while (v > 0) { s = D[v % 62] + s; v = Math.floor(v / 62); }
  return (n < 0 ? '-' : '') + s;
}

export interface PlayerStatus {
  hp: number; maxHp: number; mp: number; maxMp: number;
  vital: number; str: number; tgh: number; dex: number;
  exp: number; maxExp: number; level: number;
  atk: number; def: number; quick: number; charm: number; luck: number;
  earth: number; water: number; fire: number; wind: number;
  gold: number; name: string; freeName: string; dp: number; titleNo: number; transmigration: number;
  /** 正骑着的宠物格，-1 没骑；learnride 是学过的骑乘等级上限（0 没学） */
  ridePetNo: number; learnride: number; baseGraNo: number;
}
export interface Item {
  slot: number; name: string; name2: string; color: number; memo: string; gfx: number;
  field: number; target: number; level: number; flags: number; durability: string; pile: number; type: number;
}
/** 精灵（法术）：来自装备上的道具，编号就是装备位 0~8（server char.c 的 J 状态） */
export interface Magic { slot: number; mp: number; field: number; target: number; deadOk: boolean; name: string; memo: string }
/** 宠物技能（server char.c 的 W 状态），每只宠物最多 7 个 */
export interface PetSkill { slot: number; id: number; field: number; target: number; name: string; memo: string }
/** 队伍里的一个人（server char.c 的 N 状态）：第 0 格是队长 */
export interface PartyMember { slot: number; id: number; level: number; maxHp: number; hp: number; mp: number; name: string }
/** 自己的家族（S 消息 F：家族名|职位|频道|精灵|big4fm，服务端 char.c CHAR_send_F_StatusString；原版 netproc.cpp）。
 *  job：-1 没家族 1 一般成员 2 待审核 3 族长 4 长老；channel：-1 没开族长广播，5 开着；sprite 0 光明精灵 1 黑暗精灵 */
export interface FamilyInfo { name: string; job: number; channel: number; sprite: number; big4: number }
/** 职业技能表的一格（S 消息 S：每格 使用旗标|技能编号|目标|页别|图标|耗气|熟练度|名字|说明，共 26 格；服务端 char.c + skill.c）。
 *  use：0 平时用 1 战斗里用；kind：1 战斗页 2 辅助页 3 进阶页；level：熟练度 0~100 */
export interface ProSkill { slot: number; use: number; id: number; target: number; kind: number; icon: number; mp: number; level: number; name: string; memo: string }
export const PRO_SKILL_MAX = 26;
export interface Pet {
  no: number; gfx: number; hp: number; maxHp: number; mp: number; maxMp: number; exp: number; maxExp: number;
  level: number; atk: number; def: number; quick: number; name: string; freeName: string;
  ai: number; earth: number; water: number; fire: number; wind: number; maxSkill: number;
  /** 能否改名：1 可改，0 不可改（CHAR_K_STRING_CHANGENAMEFLG；原版 menu.cpp:11480 changeNameFlag） */
  changeName?: number;
  /** 宠物转生次数（全量 K 包 t[19]，server char.c CHAR_makeStatusString 'K'） */
  transmigration?: number;
  /** 抓到/得到时的 血/攻/防/敏/等级（服务端 _PETCOM_，补丁 0075 打开；老宠物是 0），算成长率用 */
  yhp?: number; yatk?: number; ydef?: number; yquick?: number; ylv?: number;
  /** 宠物模板号（enemybase）和成长档 0~5（补丁 0075 带在全量 K 末尾） */
  petId?: number; petRank?: number; allocPoint?: number; peakGrowth?: number; perfectTurn?: number;
  growthData?: string;
  /** 委托收宠认定的初始等级。负数表示剧情宠，不可交。 */
  orderLevel?: number;
  gearHp?: number; gearAtk?: number; gearDef?: number; gearQuick?: number;
}

// P 消息按位掩码给出变化的字段，顺序从第 1 位开始（第 0 位为 1 表示全部字段都在）
const P_FIELDS = ['hp', 'maxHp', 'mp', 'maxMp', 'vital', 'str', 'tgh', 'dex', 'exp', 'maxExp', 'level', 'atk', 'def', 'quick', 'charm', 'luck',
  'earth', 'water', 'fire', 'wind', 'gold', 'titleNo', 'dp', 'transmigration', 'name', 'freeName', 'ridePetNo', 'learnride', 'baseGraNo', 'skywalker', 'sign'];
const P_FULL = ['hp', 'maxHp', 'mp', 'maxMp', 'vital', 'str', 'tgh', 'dex', 'exp', 'maxExp', 'level', 'atk', 'def', 'quick', 'charm', 'luck',
  'earth', 'water', 'fire', 'wind', 'gold', 'titleNo', 'dp', 'transmigration', 'ridePetNo', 'learnride', 'baseGraNo', 'lowsride', 'name', 'freeName'];
const K_FIELDS = ['gfx', 'hp', 'maxHp', 'mp', 'maxMp', 'exp', 'maxExp', 'level', 'atk', 'def', 'quick', 'ai', 'earth', 'water', 'fire', 'wind', 'maxSkill', 'changeName', 'name', 'freeName',
  'yhp', 'yatk', 'ydef', 'yquick', 'ylv'];
const TEXT_FIELDS = new Set(['name', 'freeName']);

/** 一格道具 13 个字段（server item.c ITEM_makeItemStatusString，本服开了 _ITEM_PILENUMS 和 _ALCHEMIST） */
export const ITEM_FIELDS = 13;
/** 前 9 格是装备位，之后 45 格是背包（_ITEM_EQUITSPACE + _EQUIT_NEWGLOVE + _NEW_ITEM_） */
export const EQUIP_SLOTS = 9;
/** 各转随身石币上限，与服务端 CHAR_MAXGOLDHAVE 一致。 */
export const GOLD_MAX = 100_000_000;

export class StatusStore {
  player: Partial<PlayerStatus> = {};
  jade = 0;
  sidequest = 0;
  scout?: boolean;
  guildMade?: boolean;
  gearLookup?: boolean;
  tamLimit?: number;
  angelHero?: boolean;
  waterFill = 0;
  sideSpots: number[] = [];
  wreckBoxes: number[] = [];
  ocean = 0;
  palace = 0;
  palaceNeed = 0;
  seaweed = 0;
  bess = false;
  banquet = false;
  kitchen = false;
  coral = false;
  workshop?: { state: number; gold: number; prices: number[] };
  private workPrices: number[] = [];
  pantry?: { state: number; gold: number; prices: number[] };
  dishes = new Set<number>();
  appraisal: Record<string, number> = {};
  items: (Item | null)[] = [];
  petGear: (Item | null)[][] = [[], [], [], [], []];
  pets: (Pet | null)[] = [null, null, null, null, null];
  /** 精灵，按装备位存（没有精灵的位是 null） */
  magics: (Magic | null)[] = [];
  /** 每只宠物的技能栏 */
  petSkills: PetSkill[][] = [[], [], [], [], []];
  /** 升级后还没分配的能力点数（服务端 SKUP 消息） */
  skillUpPoints = 0;
  /** 头像图号（原版 pc.faceGraNo，进游戏时从角色列表里取；服务端的 P 消息里没有） */
  face = 0;
  /** 出战宠物在第几格，-1 表示没有（服务端 KS 回复确认后才改） */
  battlePet = -1;
  /** 每只宠物的状态（原版 pc.selectPetNo / mailPetNo）：0 休息 1 等待 4 邮件。服务端只记在工作区不存档，进游戏都是休息 */
  petState = [0, 0, 0, 0, 0];
  /** 队伍：按格子放，第 0 格是队长；没组队时全是 null */
  party: (PartyMember | null)[] = [null, null, null, null, null];
  /** FS 开关（允许组队、交易等），服务端登录时发来 */
  flags = 0;
  /** 家族（没有家族时 name 为空、job -1） */
  family: FamilyInfo = { name: '', job: -1, channel: -1, sprite: 0, big4: 0 };
  /** 职业：cls 0 无 1 勇士 2 巫师 3 猎人；level 职业等级；point 剩下的学习点数（来自 C 包里自己那条） */
  prof = { cls: 0, level: 0, point: 0 };
  /** 职业技能表（按格号，空格是 null） */
  proSkills: (ProSkill | null)[] = [];
  /** 当前区域的遇敌概率（百分比）：每走一步不遇敌，概率慢慢从 min 涨到 max（原版 map.cpp _checkEncount） */
  encounter = { min: 0, max: 0 };
  manorMask = 0;
  private text: (s: string) => string;
  constructor(text: (s: string) => string) { this.text = text; }

  /** 处理一条 S 消息，返回变化的种类（'P' / 'I' / 'K'），不认识的返回 '' */
  apply(s: string): string {
    if (s.startsWith('MANOR|')) {
      const [, mask, award] = s.split('|').map(Number);
      this.manorMask = mask & 1023;
      return award >= 0 && award < 10 ? 'MANOR:' + award : 'MANOR';
    }
    if (s.startsWith('REFINE|')) {
      // 服务端按固定成分顺序发送。-1 未学，0 到 100 为已学鉴定的熟练度。
      const atoms = ['石','木','骨','牙','皮','爪','贝壳','壳','线','花','黏土','鳞','叶','水晶'];
      const values = s.split('|').slice(1);
      this.appraisal = Object.fromEntries(atoms.map((atom, i) => [atom, Number(values[i] || -1)]));
      return 'REFINE';
    }
    if (s.startsWith('TOOLS|')) {
      this.coral = s === 'TOOLS|1';
      return 'DISH';
    }
    if (s.startsWith('MATLIST|')) {
      const [,offset,...rows] = s.split('|');
      if (offset === '0') this.workPrices = [];
      for (const row of rows) {
        const [id,price] = row.split(':').map(Number);
        this.workPrices[id] = price;
      }
      return '';
    }
    if (s.startsWith('WORKSHOP|')) {
      const [,state,gold] = s.split('|').map(Number);
      this.workshop = { state, gold, prices: this.workPrices };
      this.workPrices = [];
      return 'DISH';
    }
    if (s.startsWith('KITCHEN|')) {
      this.kitchen = s === 'KITCHEN|1';
      return 'DISH';
    }
    if (s.startsWith('PANTRY|')) {
      const [state,gold,...prices] = s.split('|').slice(1).map(Number);
      this.pantry = { state, gold, prices };
      return 'DISH';
    }
    if (s.startsWith('WRECK|')) {
      const [state,...points] = s.slice(6).split('|').map(Number);
      if ([10,16,19,34,67,70,88,91,109].includes(points.length) && [state,...points].every(Number.isSafeInteger)) {
        this.sidequest = state;
        this.wreckBoxes = points.slice(0,10);
        this.sideSpots = points.slice(10);
      }
      return 'DISH';
    }
    if (s.startsWith('OCEAN|')) {
      this.ocean = Number(s.slice(6)) & 31;
      return 'DISH';
    }
    if (s.startsWith('PAL|')) {
      const [,flags,need] = s.split('|');
      this.palace = Number(flags) || 0;
      this.palaceNeed = Number(need) || 0;
      return 'DISH';
    }
    if (s.startsWith('SEA|')) {
      this.seaweed = s === 'SEA|3' ? 3 : s === 'SEA|1' ? 1 : 0;
      return 'DISH';
    }
    if (s.startsWith('BESS|')) {
      this.bess = s === 'BESS|1';
      return 'DISH';
    }
    if (s.startsWith('FEAST|')) {
      this.banquet = s === 'FEAST|1';
      return 'DISH';
    }
    if (s.startsWith('JADE|')) {
      this.jade = Number(s.slice(5));
      return 'DISH';
    }
    if (s === 'DISH' || s.startsWith('DISH|')) {
      this.dishes = new Set(s.split('|').slice(1).map(Number));
      return 'DISH';
    }
    const kind = s[0];
    const body = s.slice(1);
    if (kind === 'P') {
      const t = body.split('|');
      const kubun = a62toi(t[0]);
      const p = this.player as Record<string, number | string>;
      if (kubun === 1) P_FULL.forEach((f, i) => { p[f] = TEXT_FIELDS.has(f) ? this.text(t[i + 1] ?? '') : Number(t[i + 1]); });
      else {
        let i = 1;
        P_FIELDS.forEach((f, bit) => { if (kubun & (1 << (bit + 1))) { p[f] = TEXT_FIELDS.has(f) ? this.text(t[i] ?? '') : Number(t[i]); i++; } });
      }
      if (kubun !== 1 && (kubun & (1 << 29))) {
        const gfx = Number(p.baseGraNo);
        if (gfx >= 100000 && gfx < 100240 && gfx % 5 === 0) {
          const detail = this.face >= 30000 && this.face < 31200 ? (this.face - 30000) % 25 : 0;
          this.face = 30000 + (gfx - 100000) * 5 + detail;
        }
      }
      return 'P';
    }
    if (kind === 'E') {
      const [min, max] = body.split('|').map(Number);
      this.encounter = { min: min || 0, max: max || 0 };
      return 'E';
    }
    if (kind === 'M') {
      const [hp, mp, exp] = body.split('|').map(Number);
      Object.assign(this.player, { hp, mp, exp });
      return 'P';
    }
    if (kind === 'I') {
      const t = body.split('|');
      this.items = [];
      for (let slot = 0; slot * ITEM_FIELDS < t.length; slot++) this.items[slot] = this.parseItem(slot, t.slice(slot * ITEM_FIELDS, (slot + 1) * ITEM_FIELDS));
      return 'I';
    }
    if (kind === 'J') {
      // J<装备位>|有无|耗气|场合|对象|名字|说明|（对象 ≥100 表示能对倒下的人用）
      const slot = Number(body[0]);
      const t = body.slice(2).split('|');
      if (t[0] !== '1') { this.magics[slot] = null; return 'J'; }
      const target = Number(t[3]);
      this.magics[slot] = { slot, mp: Number(t[1]), field: Number(t[2]), target: target % 100, deadOk: target >= 100, name: this.text(t[4] ?? ''), memo: this.text(t[5] ?? '') };
      return 'J';
    }
    if (kind === 'W') {
      // W<宠物格>|技能编号|场合|对象|名字|说明|…（每个技能 5 段，名字为空的格子没有技能）
      const no = Number(body[0]);
      const t = body.slice(2).split('|');
      const list: PetSkill[] = [];
      for (let i = 0; i * 5 + 4 <= t.length; i++) {
        const name = this.text(t[i * 5 + 3] ?? '');
        if (!name) continue;
        list.push({ slot: i, id: Number(t[i * 5]), field: Number(t[i * 5 + 1]), target: Number(t[i * 5 + 2]), name, memo: this.text(t[i * 5 + 4] ?? '') });
      }
      this.petSkills[no] = list;
      return 'W';
    }
    if (kind === 'N') {
      // N<格>|kubun|编号|等级|血上限|血|气|名字（kubun=1 全量，0 表示这一格的人离队了，其余按位给变化的字段）
      const no = Number(body[0]);
      const t = body.slice(2).split('|');
      const kubun = a62toi(t[0]);
      if (kubun === 0) { this.party[no] = null; if (this.party.filter(Boolean).length <= 1) this.party = [null, null, null, null, null]; return 'N'; }
      const m = (this.party[no] ?? { slot: no, id: 0, level: 0, maxHp: 0, hp: 0, mp: 0, name: '' }) as unknown as Record<string, number | string>;
      const F = ['id', 'level', 'maxHp', 'hp', 'mp', 'name'];
      if (kubun === 1) F.forEach((f, i) => { m[f] = f === 'name' ? this.text(t[i + 1] ?? '') : Number(t[i + 1]); });
      else { let i = 1; F.forEach((f, bit) => { if (kubun & (1 << (bit + 1))) { m[f] = f === 'name' ? this.text(t[i] ?? '') : Number(t[i]); i++; } }); }
      m.slot = no;
      this.party[no] = m as unknown as PartyMember;
      return 'N';
    }
    if (kind === 'F') {
      const t = body.split('|');
      const job = parseInt(t[1] ?? '', 10);
      this.family = { name: this.text(t[0] ?? ''), job: Number.isNaN(job) ? -1 : job, channel: parseInt(t[2] ?? '-1', 10), sprite: +t[3] || 0, big4: +t[4] || 0 };
      if (!this.family.name) this.family.job = -1;
      return 'FM';
    }
    if (kind === 'S') {
      // 空格子服务端只写两段“||”，后面的格会错位（原版固定按 i×9 读）：这里按段往前走，读到使用旗标是空就当空格、只跳 2 段
      const t = body.split('|');
      const list: (ProSkill | null)[] = [];
      let i = 0;
      for (let slot = 0; slot < PRO_SKILL_MAX && i < t.length; slot++) {
        if (t[i] === '' && (t[i + 1] ?? '') === '') { list.push(null); i += 2; continue; }
        const f = t.slice(i, i + 9); i += 9;
        list.push({ slot, use: +f[0] || 0, id: +f[1] || 0, target: +f[2] || 0, kind: +f[3] || 0, icon: +f[4] || 0, mp: +f[5] || 0, level: +f[6] || 0, name: this.text(f[7] ?? ''), memo: this.text(f[8] ?? '') });
      }
      this.proSkills = list;
      return 'S';
    }
    if (kind === 'K') {
      const no = Number(body[0]);
      const t = body.slice(2).split('|');
      const kubun = a62toi(t[0]);
      if (kubun === 0) { this.petGear[no] = []; this.pets[no] = null; return 'K'; }
      const pet = (this.pets[no] ?? { no }) as unknown as Record<string, number | string>;
      if (kubun === 1) {
        // 全量：前 18 个数字字段（t[1..18]），t[19] 是转生次数，开 _PET_STATUS_FUSION_FIELD 时 t[20] 是融合标志，再往后是名字
        K_FIELDS.slice(0, 18).forEach((f, i) => { pet[f] = Number(t[i + 1]); });
        pet.transmigration = Number(t[19]) || 0;
        let k = 20;
        while (k < t.length && /^-?\d+$/.test(t[k])) k++;
        pet.name = this.text(t[k] ?? ''); pet.freeName = this.text(t[k + 1] ?? '');
        // 名字后面：_PETCOM_ 的 抓到时 血|攻|防|敏|等级、_NEW_RIDEPETS 的能不能骑、补丁 0075 的 模板号|成长档（server char.c CHAR_makeStatusString 'K'）
        // 0196 在成长档后追加四项成长点，旧服尾随的空字段不能当作 0。
        // 0220 在成长点之后只发送已装备格，格式同背包单格更新。
        this.petGear[no] = [];
        for (let i = k + 11; i + ITEM_FIELDS < t.length && t[i]; i += ITEM_FIELDS + 1) {
          const slot = Number(t[i]);
          if (Number.isInteger(slot) && slot >= 0 && slot < 7)
            this.petGear[no][slot] = this.parseItem(slot, t.slice(i + 1, i + 1 + ITEM_FIELDS));
        }
        delete pet.growthData;
        const growth = t[t.length - (t.at(-1) === '' ? 4 : 3)];
        if (growth?.startsWith('G')) pet.growthData = growth.slice(1);
        delete pet.peakGrowth;
        delete pet.perfectTurn;
        delete pet.orderLevel;
        const end = t.length - (t.at(-1) === '' ? 1 : 0);
        const last = t[end - 1] ?? '';
        const hasOrder = /^Q-?\d+$/.test(last);
        if (hasOrder) pet.orderLevel = Number(last.slice(1));
        const peak = /^P(\d+)\/(\d+)(?:\/(\d+))?$/.exec(t[end - (hasOrder ? 2 : 1)] ?? '');
        if (peak && +peak[3] > 0) pet.perfectTurn = +peak[3];
        if (peak && +peak[2] > 0) pet.peakGrowth = +peak[1] / +peak[2];
        // 宠装的实际加成计入战斗面板，不计入升级成长。
        pet.gearHp = pet.gearAtk = pet.gearDef = pet.gearQuick = 0;
        for (const item of this.petGear[no]) {
          if (!item) continue;
          pet.gearHp += Number(item.memo.match(/HP([+-]\d+)/)?.[1] ?? 0);
          pet.gearAtk += Number(item.memo.match(/ATK([+-]\d+)/)?.[1] ?? 0);
          pet.gearDef += Number(item.memo.match(/DEF([+-]\d+)/)?.[1] ?? 0);
          pet.gearQuick += Number(item.memo.match(/SPD([+-]\d+)/)?.[1] ?? 0);
        }
        delete pet.allocPoint;
        const tail = t.slice(k + 2, k + 11).map(Number);
        if (tail.length >= 8 && tail.slice(0, 8).every(Number.isFinite)) {
          [pet.yhp, pet.yatk, pet.ydef, pet.yquick, pet.ylv] = tail.slice(0, 5);
          pet.petId = tail[6]; pet.petRank = tail[7];
          if (Number.isInteger(tail[8]) && tail[8] > 0 && tail[8] <= 0xffffffff) pet.allocPoint = tail[8];
        }
      } else {
        let i = 1;
        K_FIELDS.forEach((f, bit) => { if (kubun & (1 << (bit + 1))) { pet[f] = TEXT_FIELDS.has(f) ? this.text(t[i] ?? '') : Number(t[i]); i++; } });
      }
      pet.no = no;
      this.pets[no] = pet as unknown as Pet;
      return 'K';
    }
    return '';
  }

  /** 道具单格变化（消息号 22）：格号|13 个字段|格号|… */
  applyItemDelta(s: string) {
    const t = s.split('|');
    for (let i = 0; i + ITEM_FIELDS < t.length + 1; i += ITEM_FIELDS + 1) {
      if (t[i] === '') break;
      const slot = Number(t[i]);
      this.items[slot] = this.parseItem(slot, t.slice(i + 1, i + 1 + ITEM_FIELDS));
    }
  }

  /** 两格道具对调（原版 netproc.cpp lssproto_SI_recv） */
  swapItems(a: number, b: number) {
    const x = this.items[a] ?? null, y = this.items[b] ?? null;
    this.items[a] = y ? { ...y, slot: a } : null;
    this.items[b] = x ? { ...x, slot: b } : null;
  }

  private parseItem(slot: number, f: string[]): Item | null {
    if (!f[0]) return null;
    const id = (+f[8] >>> 11) - 1;
    const key = id === 1718 ? '海贼王之钥·装备' : id === 1719 ? '海贼王之钥·宠技' : '';
    const lesson = id === 19564 ? '仅赫拉克勒斯可学习大地铠甲' :
      id === 2398 || id === 22882 ? '仅美拉可学习铁壁' : '';
    return { slot, name: key || this.text(f[0]), name2: key || this.text(f[1] ?? ''), color: +f[2], memo: lesson || this.text(f[3] ?? '').replace(/会心一击(?:率上升|率)?\s*([+＋]\s*\d+)%?/g, '会心值 $1'), gfx: +f[4], field: +f[5], target: +f[6],
      level: +f[7], flags: +f[8], durability: this.text(f[9] ?? ''), pile: +f[10], type: +f[12] };
  }
}
