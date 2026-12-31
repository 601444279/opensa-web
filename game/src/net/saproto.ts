// 石器时代 8.0 通信协议的编码解码（对照 upstream/BismarckDD-Stoneage/server/gmsv/autil.c 写的）。
// 无第三方依赖，浏览器和 Node 都能直接用（Node 24 可以直接运行这个 .ts 文件）。
//
// 客户端 -> 服务端：明文 "(&;<消息号+13>;字段;...;校验和;#;"，补零到 4 字节整数倍，
//                  XXTEA 加密后转成十六进制文本，一行一条。
// 服务端 -> 客户端：明文 "&;<消息号+23>;字段;...;#;"，循环移位 + 6 位种子 + 逐字节取反，一行一条。
// 刚连上时服务端会先发一小段以 0 字节结尾的问候，要先跳过，之后才是一行一条的消息。
// 字段：整数和字符串各有一套 64 进制编码，并用"个人密钥"逐字符偏移。
//       个人密钥 = 账号 + "shiqi.hk"；只有登录这一条消息用固定的 "shiqi"。

const TABLE = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz{}';
const TEA_KEY_TEXT = '6D27AEB8326A2A8E'; // version.h 里 DENGLUKEY1 的前 16 个字符，按 4 个小端 32 位整数用
export const DEFAULT_PKEY = 'shiqi';
export const RUNNING_KEY = 'shiqi.hk';

const latin = (s: string): Uint8Array => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const text = (b: Uint8Array): string => { let o = ''; for (let i = 0; i < b.length; i++) o += String.fromCharCode(b[i]); return o; };

// ---------- 64 进制 ----------
// mode: 0 不偏移；+1 加密钥；-1 减密钥
function to64(bytes: Uint8Array, key: string | null, mode: number): string {
  const k = key ? latin(key) : null;
  let dw = 0, j = 0, out = '';
  const emit = (v: number) => {
    let x = v & 0x3f;
    if (k) { x = (x + (mode > 0 ? k[j] : 64 - (k[j] % 64))) % 64; j = (j + 1) % k.length; }
    out += TABLE[x];
  };
  for (let i = 0; i < bytes.length; i++) {
    dw = ((bytes[i] & 0xff) << ((i % 3) * 2)) | dw;
    emit(dw);
    dw >>>= 6;
    if (i % 3 === 2) { emit(dw); dw = 0; }
  }
  if (dw) emit(dw);
  return out;
}
function from64(str: string, key: string | null, mode: number): Uint8Array | null {
  const k = key ? latin(key) : null;
  const out: number[] = [];
  let dw = 0, j = 0;
  for (let i = 0; i < str.length; i++) {
    let x = TABLE.indexOf(str[i]);
    if (x < 0) return null;
    if (k) { x = (x + (mode > 0 ? k[j] : 64 - (k[j] % 64))) % 64; j = (j + 1) % k.length; }
    if (i % 4) {
      dw = (x << ((4 - (i % 4)) * 2)) | dw;
      out.push(dw & 0xff);
      dw >>>= 8;
    } else {
      dw = x;
    }
  }
  if (dw) out.push(dw & 0xff);
  return Uint8Array.from(out);
}

// util_swapint：dst[rule[i]-1] = src[i]
function swap4(src: Uint8Array, rule: string): Uint8Array {
  const dst = new Uint8Array(4);
  for (let i = 0; i < 4; i++) dst[rule.charCodeAt(i) - 49] = src[i];
  return dst;
}
const int2bytes = (v: number): Uint8Array => { const b = new Uint8Array(4); new DataView(b.buffer).setInt32(0, v, true); return b; };
const bytes2int = (b: Uint8Array): number => { const p = new Uint8Array(4); p.set(b.subarray(0, 4)); return new DataView(p.buffer).getInt32(0, true); };
const not4 = (b: Uint8Array): Uint8Array => b.map((x) => ~x & 0xff);

// ---------- 字段 ----------
export const mkint = (v: number, key: string): string => to64(not4(swap4(int2bytes(v), '3142')), key, +1);
export const deint = (s: string, key: string): number | null => {
  const raw = from64(s, key, -1);
  if (!raw) return null;
  const p = new Uint8Array(4); p.set(raw.subarray(0, 4));
  return bytes2int(swap4(not4(p), '2413'));
};
// 字符串按字节处理（游戏里是 GBK），这里收发的都是"每个字符一个字节"的串
export const mkstring = (s: string, key: string): string => to64(latin(s), key, -1);
export const destring = (s: string, key: string): string | null => { const raw = from64(s, key, +1); return raw ? text(raw) : null; };

// ---------- XXTEA（客户端发包用）----------
function xxteaEncrypt(v: Uint32Array, k: Uint32Array): void {
  const n = v.length;
  let z = v[n - 1], y = 0, sum = 0, q = Math.floor(6 + 52 / n);
  const DELTA = 0x9e3779b9;
  while (q-- > 0) {
    sum = (sum + DELTA) >>> 0;
    const e = (sum >>> 2) & 3;
    for (let p = 0; p < n; p++) {
      y = v[(p + 1) % n];
      const mx = ((((z >>> 5) ^ (y << 2)) + ((y >>> 3) ^ (z << 4))) ^ ((sum ^ y) + (k[(p & 3) ^ e] ^ z))) >>> 0;
      z = v[p] = (v[p] + mx) >>> 0;
    }
  }
}

/** 组一条发给服务端的消息。fields: [['i', 数字] | ['s', 字符串]]，校验和自动加在最后。 */
export type Field = ['i', number] | ['s', string];
export function encodeClientMessage(func: number, fields: Field[], key: string): string {
  let body = '', sum = 0;
  for (const [t, v] of fields) {
    if (t === 'i') { body += ';' + mkint(v, key); sum += v; }
    else { body += ';' + mkstring(v, key); sum += v.length; }
  }
  body += ';' + mkint(sum, key);
  const plain = `(&;${func + 13}${body};#;`;
  const bytes = latin(plain);
  const words = Math.max(2, Math.ceil(bytes.length / 4));
  const buf = new Uint8Array(words * 4); buf.set(bytes);
  const v = new Uint32Array(buf.buffer);
  const k = new Uint32Array(latin(TEA_KEY_TEXT).buffer as ArrayBuffer);
  xxteaEncrypt(v, k);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join('') + '\n';
}

/** 解一行服务端消息，返回 { func, raw: [未解码的字段...] }；不是完整消息返回 null。 */
export interface ServerMessage { func: number | null; raw: string[]; plain: string }
export function decodeServerLine(lineBytes: Uint8Array): ServerMessage | null {
  const tz = text(lineBytes.map((b) => b ^ 255));
  const seed = from64(tz.slice(0, 6), null, 0);
  if (!seed) return null;
  const p = new Uint8Array(4); p.set(seed.subarray(0, 4));
  const rn = bytes2int(swap4(not4(p), '3142'));
  const rest = tz.slice(6);
  if (!rest.length) return null;
  const split = rest.length - (((rn % rest.length) + rest.length) % rest.length);
  const plain = rest.slice(split) + rest.slice(0, split);
  const parts = plain.split(';');
  if (parts[0] !== '&') return { func: null, raw: parts, plain };
  const end = parts.indexOf('#');
  return { func: parseInt(parts[1], 10) - 23, raw: parts.slice(2, end < 0 ? undefined : end), plain };
}

// 用到的消息号（common/gmsv_server.h）
export const MSG = {
  W: 0, // 走路
  XYD_R: 2,            // 服务端纠正自己的位置
  EV: 3, EV_R: 4,      // 踩到事件格（传送点等）
  EN: 5, EN_R: 7,      // 遇敌：请求 / 结果
  EO: 8,               // 战斗结束，客户端告诉服务端"我离开战斗了"
  RS_R: 12,            // 战斗结算：每人得到的经验、是否升级、捡到的道具
  B: 14, B_R: 15,      // 战斗指令 / 战斗画面数据
  ID: 17,              // 使用道具
  MU: 57,              // 平时用精灵（common/gmsv_server.h:68 LSSPROTO_MU_RECV：x|y|精灵装备位|目标）
  DI: 19,              // 丢道具（自动战斗“自动丢肉”用）
  PI: 18,              // 拾取面前或脚下的物品、宠物
  DP: 21,              // 丢宠物（原版 lssproto_DP_send(x, y, 宠物格)，server gmsv_server_recv.c GmsvServer_DP_recv）
  I_R: 22,             // 道具栏变化
  PETITEM: 127,         // 宠物与主人背包间穿脱
  MI: 23,              // 挪道具（装备、卸下、换格子）
  SI_R: 24,            // 服务端让客户端把两格道具对调（挪道具成功后发）
  L: 34,               // 朝某方向"看"（点 NPC 就是发这个）
  FS: 48, FS_R: 49,    // 开关：允许组队、允许交易等（位见 session.ts FS_FLAG）
  PR: 52, PR_R: 53,    // 组队：加入面前玩家的队伍 / 离队
  TD: 91, TD_R: 92,    // 交易
  FM: 94, FM_R: 93,    // 家族相关（成立、列表、银行、频道…，格式见 ui/family.ts 开头）；骑宠也走这条（R|P|宠物格，R|P|-1 下来）
  RESIST: 108, RESIST_R: 109,          // 状态说明：要地水火风抗性和熟练度（服务端补丁 0070 开的 _NEWREQUESTPROTOCOL）
  BATTLESKILL: 110, BATTLESKILL_R: 111, // 平时用职业技能（技能格号）/ 服务端回一个动画号（_OUTOFBATTLESKILL）
  TK: 35, TK_R: 36,    // 说话 / 收到别人说话
  // 名片和邮件（gmsv_server.h LSSPROTO_MSG_RECV 25 … AAB_RECV 33；那边 _RECV 是服务端收，这里不带 _R 的是客户端发）
  MSG: 25, MSG_R: 26,  // 写信给名片第几格 / 收到信（名片格, 日期|内容|宠物邮件字段…, 字色）
  PMSG: 27,            // 宠物邮件：名片格, 宠物格, 道具格(-1 不带), 内容, 字色
  PME_R: 28,           // 宠物邮件的宠物飞走/飞来动画（没接）
  AB: 29, AB_R: 30,    // 要整张名片表 / 整张名片表（80 格）
  ABI_R: 31,           // 名片表里的一格变了
  DAB: 32,             // 删名片（格号）
  AAB: 33,             // 跟面前的玩家交换名片（x, y）
  KS: 54, KS_R: 55,    // 选出战宠物
  AC: 56,              // 人物动作（x, y, 动作号 0~12；common/gmsv_server.h:67 LSSPROTO_AC_RECV，client/stoneage/proto/protocol.cpp:1852 lssproto_AC_send）
  PETST: 96, PETST_R: 107,   // 宠物状态：休息 0 / 等待 1 / 邮件 4（原版 lssproto_PETST_send；服务端回 宠物格, 状态）
  PS: 58, PS_R: 59,    // 平时用宠物技能（加工、料理）：宠物格|技能格|对象|道具格列表 / 结果
  FT: 62,              // 自己写称号（common/gmsv_server.h:73 LSSPROTO_FT_RECV，client/stoneage/proto/protocol.cpp:1910 lssproto_FT_send）
  SKUP_R: 63, SKUP: 64, // 升级点数：服务端告诉还剩几点 / 客户端加一点（0 体力 1 腕力 2 耐力 3 速度）
  KN: 65,              // 宠物改名（common/gmsv_server.h:76 LSSPROTO_KN_RECV，client/stoneage/proto/protocol.cpp:1928 lssproto_KN_send）
  WN: 67, WN_R: 66,    // 回复服务端弹窗 / 服务端弹窗
  SE_R: 69,            // 音效
  SP: 70,              // 请服务端把我的位置发回来
  M_R: 39, C_R: 41, CA_R: 42, CD_R: 43, S_R: 46, // 地图、周围对象、对象动作、对象消失、自己的状态（_R 结尾的是服务端发来的）
  CLIENTLOGIN: 71, CLIENTLOGIN_R: 72,
  CREATENEWCHAR: 73, CREATENEWCHAR_R: 74,
  CHARDELETE: 75, CHARDELETE_R: 76,   // 删除人物：名字、安全码
  CHARLOGIN: 77, CHARLOGIN_R: 78,
  CHARLIST: 79, CHARLIST_R: 80,
  CHARLOGOUT: 81,      // 登出：0 原地登出（服务端断线），1 回记录点（服务端 _CHAR_NEWLOGOUT，传回最后说过话的村长那里，人还在游戏里）
};

// ---------- 文字：GBK 字节串和转义 ----------
// 协议里的字符串是"一个 JS 字符 = 一个字节"的 GBK 字节串。界面上要的是正常文字，这里负责来回转换。
// 注意：这份服务端源码里写死的提示文字是 UTF-8，而游戏数据（NPC 名字、台词）是 GBK，一句话里可能两种混着
// （比如"NPC名字(GBK)：台词(GBK)"中间的"："是 UTF-8）。规则照原版客户端 systeminc/text_encoding.h 的
// NormalizeChatTextUtf8：整句是合法 UTF-8 就按 UTF-8，否则在全角冒号处切开，各段分别判断；
// 段里再混着的，按 decodeMixed 的规则拆开读。
const gbkDecoder = new TextDecoder('gbk');
const utf8Strict = new TextDecoder('utf-8', { fatal: true });
const bytesOf = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);
const COLON_UTF8 = '\xEF\xBC\x9A';
/** 协议字节串 -> 正常文字（自动分辨 GBK / UTF-8） */
export const fromGbk = (s: string): string => {
  const b = bytesOf(s);
  // 整句是 UTF-8 才按 UTF-8 读。服务端写死的提示只有汉字、全角标点和「·」；读出拉丁/希腊/西里尔字母（U+0080~07FF）的，
  // 其实是短 GBK 名字碰巧也合 UTF-8 规则（「木」C4 BE 会读成「ľ」，「小偷」读成「С͵」），不认
  try { const t = utf8Strict.decode(b); if (!/[\u0080-\u00b6\u00b8-\u07ff]/.test(t)) return t; } catch { /* 不是整句 UTF-8 */ }
  if (s.includes(COLON_UTF8)) return s.split(COLON_UTF8).map((part) => decodeMixed(bytesOf(part))).join('：');
  return decodeMixed(b);
};
/** 一句里 UTF-8 和 GBK 混着（服务端源码里的提示是 UTF-8，拼进去的名字是 GBK，比如"昆伊(GBK)的耐久力回复(UTF-8)22"、
 *  "《(UTF-8)乌力乌力(GBK)》加入了队伍(UTF-8)"）：把整句看成一串"字"，每个位置可以
 *    - 读 1 个英文字节（不算代价，也不改变当前是哪种编码），
 *    - 按 UTF-8 读 1 个汉字/全角标点/符号（代价 1），
 *    - 按 GBK 读 1 个字（常用汉字和全角符号代价 1，其余 2），
 *    - 实在读不了就硬读 1 个字节（代价 10），
 *  UTF-8 和 GBK 之间每切换一次再加 0.6，取总代价最小的读法。（参数是拿服务端 3.5 万行 GBK 数据和 969 条拼名字的提示试出来的，改了要重跑）
 *  同样的字节按 UTF-8 读字更少，所以真 UTF-8 不会被读成一串 GBK 生僻字；单个 UTF-8 字夹在 GBK 中间也不会把后面读歪。 */
const UTF8_CHAR = 1, GBK_COMMON = 1, GBK_RARE = 2, SWITCH = 0.6, BAD = 10;
function utf8At(b: Uint8Array, i: number): number {   // 这里能读出一个"像样的" UTF-8 字就返回字节数，否则 0
  if (b[i] === 0xc2 && (b[i + 1] === 0xb7 || b[i + 1] === 0xa7)) return 2;   // 「·」「§」：交易提示"请稍候，连络X中···"、结婚提示"X§♂Y♀"
  if (b[i] === 0xc3 && b[i + 1] === 0x97) {  // 领奖、腾背包的「× 1」「×17」，其他场合保留 GBK 的「脳」
    const digit = b[i + (b[i + 2] === 0x20 ? 3 : 2)];
    if (digit >= 0x30 && digit <= 0x39) return 2;
  }
  if (!(i + 2 < b.length && b[i] >= 0xe2 && b[i] <= 0xef && (b[i + 1] & 0xc0) === 0x80 && (b[i + 2] & 0xc0) === 0x80)) return 0;
  const cp = ((b[i] & 0x0f) << 12) | ((b[i + 1] & 0x3f) << 6) | (b[i + 2] & 0x3f);
  // 汉字、全角标点（《》、。），以及 ☆★※─ 这类符号（U+2000~2BFF，宠物店菜单的“☆宠物商店☆”就是）
  return (cp >= 0x4e00 && cp <= 0x9fff) || (cp >= 0x3000 && cp <= 0x303f) || (cp >= 0xff00 && cp <= 0xffef) || (cp >= 0x2000 && cp <= 0x2bff) ? 3 : 0;
}
function gbkCost(b: Uint8Array, i: number): number {   // 这里能读出一个 GBK 字就返回代价，否则 0
  const a = b[i], t = b[i + 1];
  if (!(a >= 0x81 && a <= 0xfe && t !== undefined && t >= 0x40 && t <= 0xfe && t !== 0x7f)) return 0;
  if (gbkDecoder.decode(b.subarray(i, i + 2)) === '\ufffd') return 0;
  return (a >= 0xb0 && a <= 0xd7 && t >= 0xa1) || (a >= 0xa1 && a <= 0xa9 && t >= 0xa1) ? GBK_COMMON : GBK_RARE;
}
function decodeMixed(b: Uint8Array): string {
  if (b.every((x) => x < 0x80)) return gbkDecoder.decode(b);
  // best[i][e]：读完前 i 个字节、最后一段是编码 e（0 还没定，1 UTF-8，2 GBK）时的最小代价；from 记回溯
  const n = b.length;
  const best = Array.from({ length: n + 1 }, () => [Infinity, Infinity, Infinity]);
  const from: [number, number, number][][] = Array.from({ length: n + 1 }, () => []);   // [上一个位置, 上一个编码, 这步怎么读 0英文 1UTF-8 2GBK 3硬读]
  best[0][0] = 0;
  const step = (i: number, e: number, j: number, e2: number, cost: number, how: number) => {
    const c = best[i][e] + cost + (e && e2 && e !== e2 ? SWITCH : 0);
    if (c < best[j][e2]) { best[j][e2] = c; from[j][e2] = [i, e, how]; }
  };
  for (let i = 0; i < n; i++) for (let e = 0; e < 3; e++) {
    if (best[i][e] === Infinity) continue;
    if (b[i] < 0x80) { step(i, e, i + 1, e, 0, 0); continue; }
    const u = utf8At(b, i); if (u) step(i, e, i + u, 1, UTF8_CHAR, 1);
    const g = gbkCost(b, i); if (g) step(i, e, i + 2, 2, g, 2);
    step(i, e, i + 1, e, BAD, 3);
  }
  let e = best[n].indexOf(Math.min(...best[n])), j = n;
  const parts: string[] = [];
  while (j > 0) {
    const [i, pe, how] = from[j][e];
    const seg = b.subarray(i, j);
    parts.push(how === 1 ? utf8Strict.decode(seg) : how === 0 ? String.fromCharCode(seg[0]) : gbkDecoder.decode(seg));
    j = i; e = pe;
  }
  return parts.reverse().join('');
}
let gbkTable: Map<string, string> | null = null;
/** 正常文字 -> GBK 字节串（浏览器没有 GBK 编码器，第一次用时把 GBK 双字节码表反查一遍） */
export function toGbk(s: string): string {
  if (!gbkTable) {
    gbkTable = new Map();
    const pair = new Uint8Array(2);
    for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x40; b <= 0xfe; b++) {
      if (b === 0x7f) continue;
      pair[0] = a; pair[1] = b;
      const ch = gbkDecoder.decode(pair);
      if (ch.length === 1 && ch !== '�' && !gbkTable.has(ch)) gbkTable.set(ch, String.fromCharCode(a, b));
    }
  }
  let out = '';
  for (const ch of s) {
    const code = ch.codePointAt(0)!;
    if (code < 0x80) out += ch;
    else out += gbkTable.get(ch) ?? '?';
  }
  return out;
}
const utf8Encoder = new TextEncoder();
/** 正常文字 -> UTF-8 字节串（每字符 1 字节；服务端 GmsvServer_KN_recv 按 UTF-8 码点校验宠物名） */
export const toUtf8 = (s: string): string => text(utf8Encoder.encode(s));

// 原版的转义（client/stoneage/system/tool.cpp 的 escapeChar）：\n -> \n，"," -> \c，"|" -> \z，"\" -> \y
const ESC: Record<string, string> = { n: '\n', c: ',', z: '|', y: '\\' };
const UNESC: Record<string, string> = { '\n': 'n', ',': 'c', '|': 'z', '\\': 'y' };
/** 去掉转义（对字节串操作，和原版一样逐字节） */
export function unescapeStr(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) { i++; out += ESC[s[i]] ?? s[i]; } else out += s[i];
  }
  return out;
}
export const escapeStr = (s: string): string => s.replace(/[\n,|\\]/g, (c) => '\\' + UNESC[c]);
