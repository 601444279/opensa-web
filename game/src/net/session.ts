import { petLabel } from '../ui/pet_label.ts';
// 一次游戏连接：登录、进游戏，把服务端发来的消息翻译成"我在哪、周围有谁、谁动了"这类事件。
// 只管联网和解析，不碰画面。
import { MSG, DEFAULT_PKEY, RUNNING_KEY, encodeClientMessage, decodeServerLine, destring, deint, fromGbk, toGbk, toUtf8, unescapeStr, escapeStr } from './saproto.ts';
import type { Field, ServerMessage } from './saproto.ts';
import { StatusStore, a62toi } from './status.ts';

export const OBJ_ITEM = -2;
export const OBJ_GOLD = -3;
export const isGroundObj = (kind: number) => kind === OBJ_ITEM || kind === OBJ_GOLD;

export interface SelfPos { floor: number; mapW: number; mapH: number; x: number; y: number }
export interface WorldObject {
  id: string;        // 服务端给的对象编号（62 进制文本，原样当 key 用）
  kind: number;      // 1=玩家，3=宠物，OBJ_ITEM/OBJ_GOLD=地面道具/石币，其余是各种 NPC
  x: number; y: number; dir: number;
  gfx: number;       // 造型编号
  level: number;
  /** 名字颜色号（C 包第 9 段，服务端 char.h CHAR_COLOR，对应 FONT_PAL；玩家按转生数发：0 白 4 黄 5 绿 1 青 6 红 2 紫） */
  nameColor?: number;
  name: string;
  /** 自己写的称号（C 包第 11 段，服务端 char.c:4423 CHAR_OWNTITLE） */
  title?: string;
  /** 家族名（C 包第 15 段），没有是空 */
  family?: string;
  /** 职业 0 无 1 勇士 2 巫师 3 猎人、职业等级、学习点数（C 包第 18~20 段，服务端补丁 0070 开了才有） */
  prof?: number; profLv?: number; profPt?: number;
}
export interface ActionEvent { id: string; x: number; y: number; action: number; dir: number }
/** 服务端弹出的窗口（NPC 对话、选项、商店等）。text 已去掉转义并转成正常文字 */
// 0253：图号跟随每一行发奖结果，不根据背包位置或名称猜测。
export function shrineWindow(text: string) {
  const art: number[] = [];
  const clean = text.replace(/^@gfx(-?\d+):(.*)$/gm, (_, id, line: string) => {
    art.push(Number(id));
    if (Number(id) >= 0) return line;
    return line.replace(/^(【稀有】|【极品】)?宠物 [·路] ([^ （]+)/, (full, _grade, name) =>
      full.replace(name, petLabel({ name, gfx: -Number(id) })));
  });
  if (!art.length) return { text };
  // 部分奖品行的中点被转码成“路”，只修正固定分隔符。
  const result = clean.replace(/^((?:【稀有】|【极品】)?(?:宠物|装备)) 路 /gm, '$1 · ')
    .replace(/ 路 代收 /g, ' · 代收 ');
  return { text: result, prizeArt: art };
}

export interface ServerWindow { prizeArt?: number[]; type: number; buttons: number; seqno: number; objindex: number; text: string }
// 窗口种类（client/stoneage/systeminc/login.h）和按钮（server/gmsv/include/char.h）
export const WIN = { MESSAGE: 0, LINEINPUT: 1, SELECT: 2, PETSELECT: 3, SHOPMENU: 6, SHOPMAIN: 7, LIMITSHOPMAIN: 8, WIDEMESSAGE: 10, WIDELINEINPUT: 11, POOLMAIN: 13, SHOWRIDEPET: 30, PETFUSION: 40 } as const;
/** 一块矩形区域的事件层：events 按行排列，宽 x2-x1（服务端 map/readmap.c MAP_getdataFromRECT） */
export interface MapEvents { fixedPalette?: boolean; floor: number; x1: number; y1: number; x2: number; y2: number; events: number[] }
/** 聊天栏的一行。speaker 是说话的对象编号（62 进制文本），系统提示为空 */
export interface ChatLine { speaker: string; text: string; color: number; channel: string }
export const BTN = { OK: 1, CANCEL: 2, YES: 4, NO: 8, PREV: 16, NEXT: 32 } as const;
/** FS 开关的位（server include/char_base.h CHAR_FS_*） */
export const FS_FLAG = { PARTY: 1, DUEL: 2, PARTYCHAT: 4, TRADECARD: 8, TRADE: 16 } as const;

/** 名片表的一格（服务端 char/addressbook.c ADDRESSBOOK_sendAddressbookTable：使用中|名字|等级|DP|在线(服务器号，0 离线)|脸图|转生[|0]） */
export interface AddressCard { name: string; level: number; dp: number; online: number; face: number; trn: number; use: number }
/** 名片表一共 80 格（服务端 ADDRESSBOOK_MAX，最后一格留着不用；原版客户端一页 4 张、20 页） */
export const ADDRESS_MAX = 80;

/** 战斗结算（原版 netproc.cpp lssproto_RS_recv）：pet 为 -2 是人物自己，0~4 是宠物格 */
export interface BattleResult { gains: { pet: number; levelUp: boolean; exp: number }[]; items: string[] }

export type Circuit = { tamLimit?: number; pirate?: number; rebirth?: number; seen: number; pity: number; points: number; village: number; cardState?: number; explore?: number[]; hunt?: number[]; daily?: number; gear?: number; circuitGear?: number; guildGear?: number; angel?: number[]; dexAwards?: number; dexSeen?: number[] };

export interface SessionEvents {
  onLearningPoints?: (gain: number) => void;
  onSkillProgress?: (name: string, level: number) => void;
  onSelf?: (pos: SelfPos) => void;            // 自己的位置（登录、切地图、被服务端纠正时）
  onObjects?: (objs: WorldObject[]) => void;  // 视野里出现或更新的对象
  /** 事件标记：end[i]/now[i] 是第 i 组 32 个事件（事件 n 在第 n>>5 组第 n&31 位），来自补丁 0019 */
  onTravel?: (data: number[]) => void;
  onGameTime?: (seconds: number, canSet?: boolean) => void;
  onNoEnemy?: (enabled: boolean) => void;
  onExpRate?: (percent: number, accepted?: boolean) => void;
  onShrine?: (pets: number[]) => void;
  onQuestFlags?: (end: number[], now: number[], habitats?: number, circuit?: Circuit) => void;
  onAction?: (ev: ActionEvent) => void;       // 某个对象做了动作（走路、转身等）
  onRemove?: (ids: string[]) => void;         // 对象离开视野
  onWindow?: (w: ServerWindow) => void;       // 服务端弹窗
  /** 精灵召唤发起结果（补丁 0115 回的 "@AG ok 名字" / "@AG no 原因"） */
  onMaley?: (values: number[]) => void;
  onMarket?: (text: string) => void;
  onDexFailure?: (reason: string) => void;
  onAngelReply?: (text: string) => void;
  onMapEvents?: (m: MapEvents) => void;
  onEncounterResult?: (result: number, field: number) => void;   // EN 的回复：result>0 表示进战斗，field 是战斗背景
  onBattle?: (line: string) => void;          // 战斗消息（B 开头的一行文本）
  onBattleResult?: (r: BattleResult) => void; // 战斗结算（RS）
  /** XYD：服务端说“你在地图上的这个位置”。战斗里收到说明服务端已经让人离开了战斗（例如人物倒下判负） */
  onPlaceSelf?: (x: number, y: number, dir: number) => void;
  onStatus?: (kind: string) => void;         // 自己的数值、道具栏、宠物有变化（kind：P/I/K），数据在 session.status
  onChat?: (c: ChatLine) => void;
  onParty?: (request: number, ok: number) => void;   // 组队请求的结果
  /** 交易消息（TD）：按 | 拆开、每段去掉转义并转成正常文字。第一段是种类：C 开窗、T 对方放东西/确认、W 关窗 */
  onTrade?: (fields: string[]) => void;             // 聊天栏的一行（别人说话、NPC 说话、系统提示）
  /** PS 的回复：平时用宠物技能的结果（ok=1 成功） */
  onPetSkillResult?: (ok: number, pet: number, skill: number) => void;
  /** 整张名片表（AB）：80 格，空格是 null */
  onAddressBook?: (cards: (AddressCard | null)[]) => void;
  /** 名片表里一格变了（ABI）：交换了名片、删了、对方上线下线 */
  onAddressCard?: (index: number, card: AddressCard | null) => void;
  /** 收到信（MSG）：index 是寄信人在我名片表里的格号；fields 已按 | 拆开、去转义、转成正常文字：
   *  普通信 [日期, 内容, "-1"]；宠物邮件 [日期, 内容, 宠物图号, 宠物等级, 宠物名字, 带的道具图号(-1 没带)] */
  onMail?: (index: number, fields: string[], color: number) => void;
  /** 家族消息（FM 93）：按 | 拆开、每段去转义转成正常文字。第一段是种类：S 列表/详情、B 银行、C 频道、L 让位、R 骑宠 */
  onFamily?: (fields: string[]) => void;
  /** 平时用职业技能后服务端回的动画号（BATTLESKILL 111） */
  onSkillAnim?: (anim: number) => void;
  /** 状态说明（RESIST 109）：地水火风抗性、地水火风熟练度 */
  onResist?: (v: number[]) => void;
  /** 服务端叫放的音效（SE：x|y|编号|开关；本服只有巴士、飞机、船的 NPC 发，原版 netproc.cpp lssproto_SE_recv） */
  onSe?: (no: number) => void;
  onLog?: (text: string) => void;
  onClose?: () => void;
}

/** 账号下的一个角色（角色列表里的一项） */
export interface CharSlot {
  slot: number; name: string; wireName: string; face: number; gfx: number; level: number;
  hp: number; atk: number; def: number; agi: number; charm: number; dp: number; attrs: number[]; logins: number; place: string;
}
/** 建角色要发的东西。stats：体力/腕力/耐力/速度；attrs：地/水/火/风；hometown 0~3 萨姆吉尔/玛丽娜丝/加加/卡鲁它那村（服务端 char_data.c 的 elders） */
export interface NewChar { slot: number; name: string; gfx: number; face: number; stats: number[]; attrs: number[]; hometown: number }
/** 登录各步的错误，kind 让界面知道出在哪一步 */
export class LoginError extends Error {
  rejected = false;
  kind: 'connect' | 'password' | 'create' | 'enter';
  constructor(kind: 'connect' | 'password' | 'create' | 'enter', message: string) { super(message); this.kind = kind; }
}
/** 脸图编号 → 人物造型编号（服务端 char_data.c CHAR_checkFaceImageNumber 的反算）：
 *  造型 = 100000 + 第几个人物×20 + 颜色×5，脸 = 30000 + 第几个人物×100 + 颜色×25 + 眼×5 + 嘴 */
export function gfxFromFace(face: number): number {
  const f = face - 30000;
  if (f < 0 || f >= 1200) return 100000;
  return 100000 + Math.floor(f / 100) * 20 + Math.floor((f % 100) / 25) * 5;
}

/** 协议里的字符串是"一个字符一个字节"的 GBK，这里去掉转义、转成正常文字 */
const readable = (s: string): string => fromGbk(unescapeStr(s));

/** 解析 C 包对象列表：1=角色/NPC/宠物，2=地面道具（OBJTYPE_ITEM），3=地面石币（OBJTYPE_GOLD）。 */
export function parseWorldObjects(s: string): WorldObject[] {
  const out: WorldObject[] = [];
  for (const item of s.split(',')) {
    const p = item.split('|');
    if (p[0] === '1' && p.length >= 10) {
      out.push({
        kind: +p[1], id: p[2], x: +p[3], y: +p[4], dir: +p[5], gfx: +p[6], level: +p[7],
        nameColor: +(p[8] ?? 0) || 0, name: readable(p[9]),
        title: readable(p[10] ?? ''), family: readable(p[14] ?? ''),
        prof: +(p[17] ?? 0) || 0, profLv: +(p[18] ?? 0) || 0, profPt: +(p[19] ?? 0) || 0,
      });
    } else if (p[0] === '2' && p.length >= 7) {
      out.push({
        kind: OBJ_ITEM, id: p[1], x: +p[2], y: +p[3], dir: 0, gfx: +p[4], level: 0,
        nameColor: +p[5] || 0, name: readable(p[6]),
      });
    } else if (p[0] === '3' && p.length >= 5) {
      const amount = +p[4] || 0;
      out.push({
        kind: OBJ_GOLD, id: p[1], x: +p[2], y: +p[3], dir: 0, gfx: 0, level: 0,
        nameColor: 4, name: `${amount} 石币`,
      });
    }
  }
  return out;
}

/** 名片表的一格：从 t[i] 开始 7 段（使用中|名字|等级|DP|在线|脸图|转生），使用中是空或 0 就是空格 */
function parseCard(t: string[], i: number): AddressCard | null {
  const use = parseInt(t[i] ?? '', 10);
  if (!(use > 0)) return null;
  return { use, name: readable(t[i + 1] ?? ''), level: +t[i + 2] || 0, dp: +t[i + 3] || 0, online: +t[i + 4] || 0, face: +t[i + 5] || 0, trn: +t[i + 6] || 0 };
}
/** 整张名片表：服务端编译开关不同，每格是 8 段（_NEW_SA80，最后多个 0）或 7 段。原版客户端按 8 段读；
 *  这里两种都试，挑“每格的使用中、等级、脸图都是数字”的那种 */
function parseAddressBook(data: string): (AddressCard | null)[] {
  const t = data.split('|');
  const ok = (stride: number) => {
    for (let i = 0; i < ADDRESS_MAX; i++) {
      const b = i * stride, u = t[b] ?? '';
      if (u === '') continue;
      if (!/^\d+$/.test(u) || !/^-?\d+$/.test(t[b + 2] ?? '') || !/^-?\d+$/.test(t[b + 5] ?? '')) return false;
      if (stride === 8 && !/^\d*$/.test(t[b + 7] ?? '')) return false;
    }
    return true;
  };
  const stride = ok(8) ? 8 : 7;
  return Array.from({ length: ADDRESS_MAX }, (_, i) => parseCard(t, i * stride));
}

// 一个页面内的玩家与伙伴共用连接分组，刷新即失效。
export const pageGroup = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
export class Session {
  private dexSeen?: number[];
  private ws!: WebSocket;
  private pending = new Uint8Array(0);
  private greeted = false;
  private hello = '';   // 问候里的字；服务端不让登录时（同一台机器还有别的连接停在登录画面）会写“服务器繁忙”
  private key = RUNNING_KEY;
  private waiters: { func: number; resolve: (m: ServerMessage) => void; reject: (e: Error) => void }[] = [];
  private events: SessionEvents;
  selfName = '';
  /** 服务端认定的自己的位置（回复弹窗时要带上，和服务端不一致会被忽略） */
  pos = { x: 0, y: 0 };
  /** 自己的数值、道具、宠物 */
  status = new StatusStore((s) => readable(s));
  /** 调试用：收到的每条消息都交给它 */
  onPacket: ((m: ServerMessage) => void) | null = null;

  constructor(events: SessionEvents = {}) { this.events = events; }

  private log(t: string) { this.events.onLog?.(t); }

  private connect(url: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(url);
      this.ws.binaryType = 'arraybuffer';
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new LoginError('connect', '连不上游戏服务端。'));
      this.ws.onclose = () => { this.events.onClose?.(); this.waiters.splice(0).forEach((w) => w.reject(new Error('连接断开'))); };
      this.ws.onmessage = (ev) => this.onBytes(new Uint8Array(ev.data as ArrayBuffer));
    });
  }

  private onBytes(chunk: Uint8Array) {
    const merged = new Uint8Array(this.pending.length + chunk.length);
    merged.set(this.pending); merged.set(chunk, this.pending.length);
    let buf = merged;
    if (!this.greeted) { // 刚连上时服务端先发一小段以 0 结尾的问候
      const z = buf.indexOf(0);
      if (z < 0) { this.pending = buf; return; }
      this.hello = new TextDecoder().decode(buf.subarray(0, z)).trim();
      buf = buf.subarray(z + 1); this.greeted = true;
    }
    let nl: number;
    while ((nl = buf.indexOf(10)) >= 0) {
      const line = buf.subarray(0, nl); buf = buf.subarray(nl + 1);
      if (!line.length) continue;
      const m = decodeServerLine(line);
      if (m && m.func != null) this.dispatch(m);
    }
    this.pending = buf.slice();
  }

  private send(func: number, fields: Field[], key = this.key) {
    this.ws.send(new TextEncoder().encode(encodeClientMessage(func, fields, key)));
  }

  private waitFor(func: number, ms = 10000): Promise<ServerMessage> {
    return new Promise((resolve, reject) => {
      const w = { func, resolve: (m: ServerMessage) => { clearTimeout(t); resolve(m); }, reject };
      const t = setTimeout(() => { this.waiters.splice(this.waiters.indexOf(w), 1); reject(new Error('服务端没有回应')); }, ms);
      this.waiters.push(w);
    });
  }

  private str(m: ServerMessage, i: number): string { return destring(m.raw[i] ?? '', this.key) ?? ''; }
  private int(m: ServerMessage, i: number): number { return deint(m.raw[i] ?? '', this.key) ?? 0; }

  private dispatch(m: ServerMessage) {
    this.onPacket?.(m);
    const i = this.waiters.findIndex((w) => w.func === m.func);
    if (i >= 0) { this.waiters.splice(i, 1)[0].resolve(m); return; }
    switch (m.func) {
      case MSG.M_R: {
        // 数据：名字\z调色板|地表,…|物件,…|事件,…（62 进制，空表示 0）
        const parts = this.str(m, 5).split('|');
        const events = (parts[3] ?? '').split(',').map((t) => (t ? a62toi(t) : 0));
        const palette = unescapeStr(parts[0]).split('|')[1]?.trim();
        const fixedPalette = !!palette && Number(palette) >= 0;
        this.events.onMapEvents?.({ fixedPalette, floor: this.int(m, 0), x1: this.int(m, 1), y1: this.int(m, 2), x2: this.int(m, 3), y2: this.int(m, 4), events });
        break;
      }
      case MSG.EN_R: this.events.onEncounterResult?.(this.int(m, 0), this.int(m, 1)); break;
      case MSG.B_R: this.events.onBattle?.(readable(this.str(m, 0))); break;
      case MSG.XYD_R: this.events.onPlaceSelf?.(this.int(m, 0), this.int(m, 1), this.int(m, 2)); break;
      case MSG.RS_R: {
        // 每人一段 宠物格|是否升级|经验(62 进制)，逗号隔开；最后一段是捡到的道具名（| 隔开）
        const parts = this.str(m, 0).split(',');
        const items = (parts.pop() ?? '').split('|').map((t) => readable(t)).filter(Boolean);
        const gains = parts.filter(Boolean).map((t) => { const [pet, lv, exp] = t.split('|'); return { pet: Number(pet), levelUp: lv === '1', exp: a62toi(exp ?? '0') }; });
        this.events.onBattleResult?.({ gains, items });
        break;
      }
      // 选出战宠物的回复：宠物格, 成功与否（gmsv_server_recv.c GmsvServer_KS_recv）
      case MSG.PS_R: this.events.onPetSkillResult?.(this.int(m, 0), this.int(m, 1), this.int(m, 2)); break;
      case MSG.PETST_R: { const no = this.int(m, 0); if (no >= 0 && no < 5) { this.status.petState[no] = this.int(m, 1); if (this.status.battlePet === no) this.status.battlePet = -1; } this.events.onStatus?.('K'); break; }
      case MSG.KS_R:
        if (this.int(m, 1)) this.status.battlePet = this.int(m, 0);
        // 服务端不让出战（pet.c PET_SelectBattleEntryPet：人还在战斗里或刚打完、宠物倒下了、格子不对）。
        // 原版 netproc.cpp lssproto_KS_recv 失败时什么都不说，像点了没反应，这里补一句（老板 12-10 提）
        else if (this.int(m, 0) >= 0) this.events.onChat?.({ speaker: '', text: '这只宠物现在不能出战（倒下了要先找护士治疗，或战斗刚结束）。', color: 4, channel: '' });
        this.events.onStatus?.('K'); break;
      case MSG.I_R: this.status.applyItemDelta(this.str(m, 0)); this.events.onStatus?.('I'); break;
      case MSG.SKUP_R: this.status.skillUpPoints = this.int(m, 0); this.events.onStatus?.('P'); break;
      case MSG.SI_R: this.status.swapItems(this.int(m, 0), this.int(m, 1)); this.events.onStatus?.('I'); break;
      case MSG.TK_R: this.onTalk(this.int(m, 0), this.str(m, 1), this.int(m, 2)); break;
      case MSG.WN_R: {
        const seqno = this.int(m, 2), text = readable(this.str(m, 4));
        // 原版宠技罐头窗口只传宠物格。复用选项窗，保留空格和真实技能槽顺序。
        if (seqno === 470 && this.int(m, 0) === 41) {
          const no = Number(text), pet = this.status.pets[no];
          if (!pet) break;
          const slots = Array.from({ length: pet.maxSkill }, (_, i) =>
            `${i + 1}. ${this.status.petSkills[no]?.find(k => k.slot === i)?.name || '空位'}`);
          this.events.onWindow?.({ type: WIN.SELECT, buttons: BTN.CANCEL, seqno, objindex: this.int(m, 3),
            text: [`给${pet.freeName || pet.name}选择技能格，已有技能会被替换`, ...slots].join('\n') });
          break;
        }
        this.events.onWindow?.({ type: this.int(m, 0), buttons: this.int(m, 1), seqno, objindex: this.int(m, 3),
          ...(seqno === 28751 ? shrineWindow(text) : { text }) });
        break;
      }
      case MSG.S_R: this.onStatus(this.str(m, 0)); break;
      case MSG.FS_R: this.status.flags = this.int(m, 0); this.events.onStatus?.('F'); break;
      // 组队的回复：request(1 加入 0 离队), 成功与否。队伍成员的变化另外走 S 消息的 N
      case MSG.PR_R: this.events.onParty?.(this.int(m, 0), this.int(m, 1)); break;
      case MSG.AB_R: this.events.onAddressBook?.(parseAddressBook(this.str(m, 0))); break;
      case MSG.ABI_R: this.events.onAddressCard?.(this.int(m, 0), parseCard(this.str(m, 1).split('|'), 0)); break;
      // 信的内容在服务端拼成“日期|内容|…”，内容本身是转义过的，所以先按 | 拆再去转义（原版 lssproto_MSG_recv 也是这样）
      case MSG.MSG_R: this.events.onMail?.(this.int(m, 0), this.str(m, 1).split('|').map((f) => readable(f)), this.int(m, 2)); break;
      case MSG.TD_R: this.events.onTrade?.(this.str(m, 0).split('|').map((f) => readable(f))); break;
      case MSG.C_R: this.onObjects(this.str(m, 0)); break;
      case MSG.FM_R: this.events.onFamily?.(this.str(m, 0).split('|').map((f) => readable(f))); break;
      case MSG.BATTLESKILL_R: this.events.onSkillAnim?.(parseInt(this.str(m, 0), 10) || 0); break;
      case MSG.SE_R: if (this.int(m, 3)) this.events.onSe?.(this.int(m, 2)); break;
      case MSG.RESIST_R: this.events.onResist?.(this.str(m, 0).split('|').map((v) => +v || 0)); break;
      case MSG.CA_R: this.onActions(this.str(m, 0)); break;
      case MSG.CD_R: this.events.onRemove?.(this.str(m, 0).split(',').filter(Boolean)); break;
    }
  }

  // 聊天：P|文字|字号，或开了频道时 P|频道|文字|字号（server char_talk.c CHAR_talkToCli）。
  // P|TK|… P|TE|… 是选人用的特殊消息，不显示。index 是说话者的对象编号（数字），-1 为系统。
  private onTalk(index: number, msg: string, color: number) {
    if (!msg.startsWith('P|')) return;
    const p = msg.split('|');
    let channel = '', text: string;
    if (p.length >= 4 && /^[A-Z]{1,2}$/.test(p[1])) { channel = p[1]; text = p[2]; } else text = p[1] ?? '';
    if (channel === 'TK' || channel === 'TE') return;
    if (index < 0 && /^@CLOCK [0-9]+$/.test(text)) {
      this.events.onGameTime?.(Number(text.slice(7)));
      return;
    }
    if (index < 0 && text.startsWith('@TR ')) {
      this.events.onTravel?.(text.slice(4).split(' ').map(Number));
      return;
    }
    if (index < 0 && (text === '@NE 1' || text === '@NE 0')) {
      this.events.onNoEnemy?.(text === '@NE 1');
      return;
    }
    // 补丁 0019 的回复：事件标记（任务面板用），不进聊天框
    if (index < 0 && text.startsWith('@XR ')) {
      const ack = /^@XR (\d+) ([01])$/.exec(unescapeStr(text));
      if (ack) this.events.onExpRate?.(Number(ack[1]), ack[2] === '1');
      return;
    }
    if (index < 0 && text.startsWith('@DS ')) {
      const parts = unescapeStr(text).slice(4).trim().split(' ');
      this.dexSeen = parts.length === 15 && parts.every(n => /^[0-9a-f]{1,8}$/.test(n))
        ? parts.map(n => parseInt(n, 16)) : undefined;
      return;
    }
    if (index < 0 && text.startsWith('@QS ')) {
      const seconds = unescapeStr(text).match(/ t=(\d+)/);
      if (seconds) this.events.onGameTime?.(Number(seconds[1]), unescapeStr(text).includes(" g=1"));
      const rate = unescapeStr(text).match(/ x=(\d+)/);
      if (rate) this.events.onExpRate?.(Number(rate[1]));
      const word = (k: string) => (unescapeStr(text).match(new RegExp(` ${k}=([0-9a-f,]+)`))?.[1] ?? '').split(',').map((h) => parseInt(h, 16) >>> 0);
      const habitats = unescapeStr(text).match(/ h=([0-9a-f]+)/)?.[1];
      if (unescapeStr(text).includes(' z=')) this.events.onShrine?.(word('z'));
      const side = word('side');
      if (side.length >= 2) {
        this.status.scout = !!side[0];
        this.status.guildMade = !!side[2];
        this.status.gearLookup = !!side[3];
        this.status.waterFill = side[1];
      }
      this.status.tamLimit = side[4] || undefined;
      this.status.angelHero = side.length > 5 ? !!side[5] : undefined;
      const c = word('c');
      const circuit = c.length === 4 ? { tamLimit: this.status.tamLimit, rebirth: unescapeStr(text).includes(' b=') ? word('b')[0] : undefined, seen: c[0], pity: c[1], points: c[2], village: c[3], pirate: word('pir')[0], explore: word('ex'), hunt: word('hunt'), cardState: word('a')[0], dexAwards: word('d')[0] & 0xffff, dexSeen: this.dexSeen, daily: word('r')[0], gear: word('u')[0], circuitGear: word('j')[0], guildGear: word('k')[0], angel: word('m') } : undefined;
      this.dexSeen = undefined;
      this.events.onQuestFlags?.(word('e'), word('n'), habitats == null ? undefined : parseInt(habitats, 16), circuit);
      return;
    }
    // 补丁 0087 的回复：队友间直接挪道具的结果，不进聊天框
    // 补丁 0115 的回复：精灵召唤发起结果（ok 使者名字 / no 原因），不进聊天框
    if (index < 0 && text.startsWith('@ML ')) { this.events.onMaley?.(readable(text).slice(4).split(',').map(Number)); return; }
    if (index < 0 && text.startsWith('@MK ')) { this.events.onMarket?.(readable(text).slice(4)); return; }
    if (index < 0 && text.startsWith('@DX ')) { this.events.onDexFailure?.(unescapeStr(text).slice(4).trim()); return; }
    if (index < 0 && text.startsWith('@AG ')) { this.events.onAngelReply?.(unescapeStr(text).slice(4).trim()); return; }
    if (index < 0 && text.startsWith('@RF ')) {
      const [, request, mask] = text.trim().split(' ');
      if (Number(request) === this.rideRequest) {
        const done = this.rideReply;
        this.rideReply = undefined;
        done?.(Number(mask));
      }
      return;
    }
    if (index < 0 && text.startsWith('@GV ')) { const f = this.gvWait; this.gvWait = null; f?.(unescapeStr(text).slice(4).trim()); return; }
    const shown = readable(text);
    // 统一由技能表跨整点触发，避免重复显示服务端的文字通知。
    if (index < 0 && /^.+技能熟练度上升为\d+[。.]?$/.test(shown)) return;
    // 服务端 char_talk.c:1155 会把 GM 指令原文回显给玩家，过滤控制台回显，避免聊天栏露出口令或刷屏
    if (index < 0 && (shown.startsWith('您使用GM命令[') || /^玩家.+的(等级|体力|腕力|耐力|敏捷)设置为/.test(shown) || /^把名称:.+账号:.+c[1-4]\s+传送到/.test(shown))) {
      return;
    }
    this.events.onChat?.({ speaker: index < 0 ? '' : String(index), text: shown, color, channel });
  }

  // 状态消息有很多种，按首字母区分。C 是位置：地图编号|地图宽|地图高|x|y；其余交给 StatusStore
  private onStatus(s: string) {
    if (s[0] !== 'C') {
      const previous = this.status.proSkills;
      const k = this.status.apply(s);
      if (k === 'S') for (const skill of this.status.proSkills) {
        if (!skill) continue;
        const level = Math.floor(skill.level);
        if (previous.some(old => old?.id === skill.id && old.level < level)) {
          this.events.onSkillProgress?.(skill.name, level);
        }
      }
      if (k) this.events.onStatus?.(k);
      return;
    }
    const [floor, mapW, mapH, x, y] = s.slice(1).split('|').map(Number);
    this.pos = { x, y };
    this.events.onSelf?.({ floor, mapW, mapH, x, y });
  }

  // 每个对象：
  //   1|种类|编号|x|y|朝向|造型|等级|名字颜色|名字|称号|能否穿越|高度|弹出名字颜色|家族名|骑宠名|骑宠等级|职业|职业等级|学习点数|…
  //   2|编号|x|y|图号|名字颜色|名字（地面道具，服务端 char.c OBJTYPE_ITEM）
  //   3|编号|x|y|数量（地面石币，服务端 char.c OBJTYPE_GOLD）
  // 多个对象用逗号隔开（服务端 char.c CHAR_makeCStringFromCharIndex；原版 netproc.cpp lssproto_C_recv）。
  // 职业三栏原版只从自己那条拿（pc.cpp setPcParam），这里也一样：是自己就记进 status.prof
  private onObjects(s: string) {
    const out = parseWorldObjects(s);
    let me = false;
    for (const o of out) {
      if (o.kind === 1 && this.selfName && o.name === this.selfName) {
        const previous = this.status.prof;
        this.status.prof = { cls: o.prof ?? 0, level: o.profLv ?? 0, point: o.profPt ?? 0 };
        const current = this.status.prof;
        if (current.cls && previous.cls === current.cls && current.point > previous.point) {
          this.events.onLearningPoints?.(current.point - previous.point);
        }
        me = true;
      }
    }
    if (out.length) this.events.onObjects?.(out);
    if (me) this.events.onStatus?.('R');
  }

  // 每个动作：编号|x|y|动作|朝向
  private onActions(s: string) {
    for (const item of s.split(',')) {
      const p = item.split('|');
      if (p.length < 5) continue;
      this.events.onAction?.({ id: p[0], x: +p[1], y: +p[2], action: +p[3], dir: +p[4] });
    }
  }

  /** 登录并进入游戏。账号没有这个角色时会先用默认造型建一个（命令行机器人用；网页走 login → createChar → charLogin）。 */
  async enter(url: string, user: string, pass: string, charName: string): Promise<void> {
    const list = await this.login(url, user, pass);
    if (!list.some((c) => c.name === charName)) {
      const slot = list.some((c) => c.slot === 0) ? 1 : 0;
      await this.createChar({ slot, name: charName, gfx: 100000, face: 30000, stats: [10, 5, 3, 2], attrs: [10, 0, 0, 0], hometown: 0 });
    }
    await this.charLogin(charName);
  }

  /** 连上服务端并登录账号，返回账号下的角色（最多 2 个）。失败时抛出的错误信息是给玩家看的中文。 */
  async login(url: string, user: string, pass: string): Promise<CharSlot[]> {
    await this.connect(url);
    this.key = user + RUNNING_KEY;
    this.send(MSG.CLIENTLOGIN, [['s', user], ['s', pass]], DEFAULT_PKEY); // 只有这一条用固定密钥
    let m: ServerMessage;
    // 转接层开着、游戏服务端没开时，WebSocket 能连上，但马上被关掉、连问候都没有
    try { m = await this.waitFor(MSG.CLIENTLOGIN_R); } catch {
      this.close();   // 登录失败也要关掉连接：服务端对同一 IP 还停在登录阶段的连接只放一个，留着会挡住下一次登录
      if (!this.greeted) throw new LoginError('connect', '连不上游戏服务端。');
      if (/繁忙|已有/.test(this.hello)) throw new LoginError('connect', '游戏服务端说现在忙，没让登录。多半是别的石器网页还停在登录或选人物画面：把其他石器网页关掉，等几秒再登录。');
      throw new LoginError('password', '账号或密码不对。');
    }
    if (this.str(m, 0) !== 'ok') {
      this.close();
      const error = new LoginError('password', '账号或密码不对。');
      error.rejected = true;
      throw error;
    }
    // 通知本机 gateway 本连接对应的账号（仅文本控制帧，不发给 gmsv；伙伴 GM 接口用）
    try { if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ __owner: user, group: pageGroup })); } catch { /* 忽略 */ }
    this.log('登录成功');
    return this.charList();
  }

  /** 取角色列表（原版 netproc.cpp lssproto_CharList_recv）：名字|选项|名字|选项…，选项转义过，里面又是 | 分隔：
   *  存档位|脸图|等级|血|攻|防|敏|魅力|dp|地|水|火|风|登录次数|名字|所在地（服务端 char.c CHAR_makeOptionString） */
  async charList(): Promise<CharSlot[]> {
    this.send(MSG.CHARLIST, []);
    let m: ServerMessage;
    try { m = await this.waitFor(MSG.CHARLIST_R); } catch { throw new LoginError('password', '账号或密码不对。'); }
    const data = this.str(m, 1);
    if (this.str(m, 0) !== 'successful') {
      // 账号库里密码对不上时服务端在这里拒绝（saac 返回 failed + 原因）
      throw new LoginError('password', readable(data) || '账号或密码不对。');
    }
    const t = data.split('|');
    const out: CharSlot[] = [];
    for (let i = 0; i + 1 < t.length; i += 2) {
      if (!t[i]) continue;
      const o = unescapeStr(t[i + 1]).split('|');
      const face = +o[1] || 0;
      out.push({
        slot: +o[0] || 0, wireName: unescapeStr(t[i]), name: readable(t[i]), face, gfx: gfxFromFace(face), level: +o[2] || 0,
        hp: +o[3] || 0, atk: +o[4] || 0, def: +o[5] || 0, agi: +o[6] || 0, charm: +o[7] || 0, dp: +o[8] || 0,
        attrs: [+o[9] || 0, +o[10] || 0, +o[11] || 0, +o[12] || 0], logins: +o[13] || 0, place: readable(o[15] ?? '').split('|')[0],
      });
    }
    return out.sort((a, b) => a.slot - b.slot);
  }

  /** 建角色（原版 login.cpp editCharParam → netproc.cpp createNewCharStart）。规则见 ui/charmake.ts 开头 */
  async createChar(c: NewChar): Promise<void> {
    this.send(MSG.CREATENEWCHAR, [['i', c.slot], ['s', escapeStr(toGbk(c.name))], ['i', c.gfx], ['i', c.face],
      ['i', c.stats[0]], ['i', c.stats[1]], ['i', c.stats[2]], ['i', c.stats[3]],
      ['i', c.attrs[0]], ['i', c.attrs[1]], ['i', c.attrs[2]], ['i', c.attrs[3]], ['i', c.hometown]]);
    // 记下出生村（任务引导要用：2 号送花萨姆吉尔/卡鲁它那出生找日美子、玛丽娜丝/加加出生找弥生，服务端 SP=出生村位）
    try { localStorage.setItem(`sa.hometown.${c.name}`, String(c.hometown)); } catch { /* 无痕模式 */ }
    const m = await this.waitFor(MSG.CREATENEWCHAR_R);
    if (this.str(m, 0) !== 'successful') {
      const why = readable(this.str(m, 1)).trim();
      throw new LoginError('create', why ? '服务端不同意建这个角色：' + why : '服务端不同意建这个角色（造型、点数或属性不合规）。');
    }
    this.log('已建角色 ' + c.name);
  }

  /** 删除人物（原版 login.cpp DelCharGraColorWin → netproc.cpp delCharStart：发名字和窗口里输入的安全码）。
   *  服务端（gmsv_server_recv.c CharDelete_recv → saac charDeleteCallback）删掉存档；安全码只有开了物品宠物锁
   *  （_ITEM_PET_LOCKED，我们的 saac 没开）才核对。失败原版只说「人物无法删除.」 */
  async deleteChar(charName: string, safePass: string): Promise<void> {
    this.send(MSG.CHARDELETE, [['s', escapeStr(toGbk(charName))], ['s', escapeStr(toGbk(safePass))]]);
    const m = await this.waitFor(MSG.CHARDELETE_R, 15000);
    if (this.str(m, 0) !== 'successful') throw new LoginError('create', '人物无法删除。');
    this.log('已删除角色 ' + charName);
  }

  /** 用账号下的某个角色进入游戏 */
  async charLogin(charName: string): Promise<void> {
    this.selfName = charName;
    // 角色名在协议里是 GBK 字节串（中文名直接塞进去会被拆成乱字节，服务端报“非法字符”）
    this.send(MSG.CHARLOGIN, [['s', escapeStr(toGbk(charName))]]);
    const m = await this.waitFor(MSG.CHARLOGIN_R, 20000);
    if (this.str(m, 0) !== 'successful') throw new LoginError('enter', '进入游戏没成功：' + readable(this.str(m, 1)));
    this.log('已进入游戏');
  }

  /** 从 (x, y) 朝 dir 方向走一步。方向 0 是 y-1，顺时针到 7。 */
  /** 原地请服务端开一场遇敌战斗（补丁 0094：走路消息方向串 "gcgc"，服务端每 3 秒最多认一次） */
  stayEncount() { this.send(MSG.W, [['i', this.pos.x], ['i', this.pos.y], ['s', 'gcgc']]); }

  walk(x: number, y: number, dir: number) {
    this.send(MSG.W, [['i', x], ['i', y], ['s', String.fromCharCode(97 + dir)]]);
    const d = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]][dir];
    this.pos = { x: x + d[0], y: y + d[1] };
  }

  private evSeq = 0;
  /** 踩到事件格（传送点等）时告诉服务端，由服务端决定传送去哪（原版 system/map.cpp 的 _sendWarpEvent） */
  event(ev: number, x: number, y: number, dir = -1) {
    this.send(MSG.EV, [['i', ev], ['i', this.evSeq++], ['i', x], ['i', y], ['i', dir]]);
  }

  /** 遇敌：请服务端开一场战斗（原版 map.cpp _sendEncount）。
   *  注意：本服务端不收 EN，每发一次服务端记一次“找不到客户端接口”，一个连接满 100 次被踢线，所以现在没人调用；留着只为对照原版协议 */
  /** 登出（原版 _CHAR_NEWLOGOUT）：0 原地登出，服务端随后断线；1 回记录点，服务端把人（队长连同队员）传回最后说过话的村长那里 */
  charLogout(flg: 0 | 1) { this.send(MSG.CHARLOGOUT, [['i', flg]]); }
  encounter() { this.send(MSG.EN, [['i', this.pos.x], ['i', this.pos.y]]); }

  /** 战斗指令（原版 battle_menu.cpp 发的 B 消息，见 ui/battle.ts） */
  battleCommand(cmd: string) { this.send(MSG.B, [['s', cmd]]); }
  /** 战斗结束、回到地图（原版 battle_proc.cpp 退场动画播完时发） */
  battleOut() { this.send(MSG.EO, [['i', 0]]); }

  /** 朝 dir 方向"看"：面前 1~2 格的 NPC 会回一个弹窗（原版点 NPC 就是发这个，见 system/pc.cpp） */
  look(dir: number) { this.send(MSG.L, [['i', dir]]); }

  /** 使用道具栏第 slot 格的道具，对象 0 是自己、1~5 是宠物（原版 menu.cpp 双击道具） */
  /** 平时用宠物技能（原版 PetSkill 窗口 → lssproto_PS_send）。加工/料理时 data 是参加合成的道具格，用 | 隔开 */
  petSkill(pet: number, skill: number, data: string, to = -1) { this.send(MSG.PS, [['i', pet], ['i', skill], ['i', to], ['s', data]]); }

  /** 选出战宠物（宠物格 0~4，-1 表示都不出战） */
  selectPet(no: number) { this.send(MSG.KS, [['i', no]]); }
  /** 宠物状态（原版宠物一览窗左边的状态钮）：0 休息 1 等待 4 邮件；本地先记上，服务端回 PETST 再确认 */
  petState(no: number, st: number) { this.status.petState[no] = st; this.send(MSG.PETST, [['i', no], ['i', st]]); }
  /** 宠物改名（原版 client/stoneage/system/chat.cpp:911 lssproto_KN_send → common/gmsv_server_recv.c:2086 GmsvServer_KN_recv）。
   *  服务端按 UTF-8 码点校验（最多 16 字），成功回 S 消息 K 增量包（CHAR_K_STRING_USERPETNAME）；空串恢复原名 */
  renamePet(havepetindex: number, name: string) { this.send(MSG.KN, [['i', havepetindex], ['s', toUtf8(name)]]); }
  /** 自己写称号（原版 client/stoneage/system/chat.cpp:892 lssproto_FT_send → common/gmsv_server_recv.c:833 GmsvServer_FT_recv）。
   *  服务端按字节限制 strlen(data) <= 12，用 GBK 传可写 6 个汉字或 12 个英文；成功回 S 消息 P 增量包（CHAR_P_STRING_OWNTITLE）和周围 C 包 */
  setOwnTitle(title: string) { this.send(MSG.FT, [['s', toGbk(title)]]); }

  /** 用一点升级点数：0 体力 1 腕力 2 耐力 3 速度（原版 menu.cpp 状态窗口点 +） */
  skillUp(stat: number) { this.send(MSG.SKUP, [['i', stat]]); }

  /** 把道具从 from 格挪到 to 格：挪到 0~8 是装备，从 0~8 挪到背包是卸下（原版 menu.cpp 拖道具发 MI） */
  movePetItem(pet: number, from: number) {
    this.send(MSG.PETITEM, [['i', this.pos.x], ['i', this.pos.y], ['i', pet], ['i', from], ['i', -1]]);
  }
  moveItem(from: number, to: number) { this.send(MSG.MI, [['i', from], ['i', to]]); }

  /** 把道具丢在脚下（原版 lssproto_DI_send(x, y, 道具格)） */
  dropItem(slot: number) { this.send(MSG.DI, [['i', this.pos.x], ['i', this.pos.y], ['i', slot]]); }
  pickUp(dir: number) { this.send(MSG.PI, [['i', this.pos.x], ['i', this.pos.y], ['i', dir]]); }
  /** 把宠物丢在脚下（原版 lssproto_DP_send(x, y, 宠物格 0~4)；骑着、出战中的服务端自己挡） */
  dropPet(slot: number) { this.send(MSG.DP, [['i', this.pos.x], ['i', this.pos.y], ['i', slot]]); }

  /** 平时用精灵（server gmsv_server_recv.c:2043 GmsvServer_MU_recv；目标同道具：0 自己、1~5 宠物、6~10 队友） */
  useMagic(slot: number, target = 0) { this.send(MSG.MU, [['i', this.pos.x], ['i', this.pos.y], ['i', slot], ['i', target]]); }
  useItem(slot: number, target = 0) {
    this.send(MSG.ID, [['i', this.pos.x], ['i', this.pos.y], ['i', slot], ['i', target]]);
  }

  /** 队长把自己背包一格整格放给队友（give）或从队友背包拿回（take）：服务端补丁 0087 的 "@give/@take 队里第几个 背包格"，
   *  不走交易、不离队。回 "ok 到了第几格" 或 "no 原因"（party 不是队长/不在队里，slot，item，full 背包满，timeout 没回）。
   *  givepet/takepet 是补丁 0088：整只宠物挪，slot 是宠物栏 0~4（多一个 ride 骑着的不挪）。 */
  partyMoveItem(kind: 'give' | 'take' | 'givepet' | 'takepet', who: number, slot: number): Promise<string> {
    return this.moveReply(`@${kind} ${who} ${slot}`);
  }

  passBetween(pet: boolean, from: number, to: number, slot: number) {
    return this.moveReply(`@${pet ? 'passpet' : 'passitem'} ${from} ${to} ${slot}`);
  }

  sortPets(from: number, slot: number, pet: number, to: number, dest: number, other: number) {
    return this.moveReply(`@petsort ${from} ${slot} ${pet} ${to} ${dest} ${other}`);
  }

  companionStyle(slot: number, next = -1, old = -1, fee = -1, drop = 0) {
    return this.moveReply(`@style ${slot} ${next} ${old} ${fee} ${drop}`);
  }

  private moveReply(command: string): Promise<string> {
    if (this.gvWait) return Promise.resolve('no busy');
    return new Promise((res) => {
      const timer = setTimeout(() => { if (this.gvWait === done) this.gvWait = null; res('no timeout'); }, 4000);
      const done = (t: string) => { clearTimeout(timer); res(t); };
      this.gvWait = done;
      this.talk(command);
    });
  }
  private gvWait: ((t: string) => void) | null = null;

  private rideRequest = 0;
  private rideReply?: (mask: number) => void;
  previewRiders(source: number, slot: number, done: (mask: number) => void) {
    this.rideReply = done;
    this.talk(`@ridefit ${source} ${slot} ${++this.rideRequest}`);
  }

  /** 精灵召唤：自己当勇者、队里合格的伙伴当使者（服务端补丁 0115），结果走 onAngelReply */
  angelCall() { this.talk('@angel'); }

  /** 要事件标记（服务端补丁 0019：说 "@quest" 只回给自己，回复走 onQuestFlags） */
  requestQuestFlags() { this.talk('@quest'); }

  /** 说一句话（周围 3 格内能听到，和原版默认音量一样） */
  talk(text: string, area = 3) {
    this.send(MSG.TK, [['i', this.pos.x], ['i', this.pos.y], ['s', 'P|' + escapeStr(toGbk(text))], ['i', 0], ['i', area]]);
  }

  /** 原地转身，不移动（原版 cnvServDir(dir,1)：方向字母用大写） */
  turn(dir: number) {
    this.send(MSG.W, [['i', this.pos.x], ['i', this.pos.y], ['s', String.fromCharCode(65 + dir)]]);
  }

  /** 做人物动作（actionno 0~12；原版 client/stoneage/system/field.cpp:4234 lssproto_AC_send，服务端 common/gmsv_server_recv.c:2008 GmsvServer_AC_recv → char/char.c:6094 CHAR_sendAction） */
  action(actionno: number) {
    this.send(MSG.AC, [['i', this.pos.x], ['i', this.pos.y], ['i', actionno]]);
  }

  /** 回复服务端弹窗。select 是按下的按钮（BTN 里的值，选列表项时为 0），data 是选中的行号或输入的文字 */
  windowReply(w: ServerWindow, select: number, data: string, pos = this.pos) {
    if (w.seqno === 470 && select === 0) data = String(Number(data) - 1);
    this.send(MSG.WN, [['i', pos.x], ['i', pos.y], ['i', w.seqno], ['i', w.objindex], ['i', select], ['s', escapeStr(toGbk(data))]]);
  }

  /** 组队：request=1 加入面前（朝向那一格）玩家的队伍，0 离队（队长离队就散队）。原版 field.cpp 组队按钮 */
  party(request: 0 | 1) { this.send(MSG.PR, [['i', this.pos.x], ['i', this.pos.y], ['i', request]]); }
  /** 交易（server char/trade.c CHAR_Trade）：整句原样发，名字转成 GBK。格式见 ui/trade.ts 开头 */
  trade(msg: string) { this.send(MSG.TD, [['s', toGbk(msg)]]); }
  /** 要整张名片表（服务端回 AB；登录时服务端也会主动发一次） */
  addressBook() { this.send(MSG.AB, []); }
  /** 跟面前（朝向那一格）的玩家交换名片（原版 field.cpp 名片钮 → lssproto_AAB_send）。对方要开着“交换名片”开关 */
  exchangeCard() { this.send(MSG.AAB, [['i', this.pos.x], ['i', this.pos.y]]); }
  /** 删掉名片表第 index 格（服务端删完回整张表） */
  deleteCard(index: number) { this.send(MSG.DAB, [['i', index]]); }
  /** 写信给名片表第 index 格的人（原版 menu.cpp MAIL_WND_SEND：内容先 makeEscapeString，字色 FONT_PAL_WHITE=0） */
  sendMail(index: number, text: string, color = 0) { this.send(MSG.MSG, [['i', index], ['s', escapeStr(toGbk(text))], ['i', color]]); }
  /** 宠物邮件：让第 pet 格宠物（要先设成“邮件”状态）带着第 item 格道具（-1 不带）把信送过去 */
  petMail(index: number, pet: number, item: number, text: string, color = 0) {
    this.send(MSG.PMSG, [['i', index], ['i', pet], ['i', item], ['s', escapeStr(toGbk(text))], ['i', color]]);
  }
  /** 家族消息（FM 94）：整句原样转成 GBK 发。里面玩家打的字（家族名、主旨）调用方先 escapeStr。格式见 ui/family.ts 开头 */
  family(msg: string) { this.send(MSG.FM, [['s', toGbk(msg)]]); }
  /** 平时用职业技能：技能表第 slot 格（原版 lssproto_BATTLESKILL_send） */
  battleSkill(slot: number) { this.send(MSG.BATTLESKILL, [['i', slot]]); }
  /** 要状态说明（抗性、熟练度），服务端回 RESIST（原版人物窗「狀態說明」） */
  resist() { this.send(MSG.RESIST, [['s', '']]); }
  /** 骑宠：slot 是宠物格，-1 是下来（服务端 family.c CHAR_Family 的 'r'）。要先在骑乘训练师那学过 */
  ride(slot: number) { this.send(MSG.FM, [['s', `R|P|${slot}`]]); }
  /** 请服务端把我的真实位置发回来（离队后用，原版 netproc.cpp lssproto_PR_recv 发 SP） */
  syncPos(dir = 0) { this.send(MSG.SP, [['i', this.pos.x], ['i', this.pos.y], ['i', dir]]); }
  /** 开关（FS_FLAG 的位一起发，服务端按整组设置）。登录时服务端会先发一次当前值 */
  setFlags(flags: number) { this.send(MSG.FS, [['i', flags]]); }

  close() { this.ws?.close(); }
}
