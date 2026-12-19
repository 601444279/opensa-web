// 转接层：浏览器只能用 WebSocket，原版服务端只收普通 TCP 连接，这里在两者之间原样转发字节。
// 不解析、不修改任何游戏协议内容，协议的编码解码都在客户端（src/net/saproto.ts）。
// 额外提供仅限本机调用的伙伴 GM 小接口（POST /gm/companion）：
//   由转接层自己从 gmsv 的 setup.cf 读 GM 口令并在服务端侧拼装 TK 指令写入老板的 TCP 连接，
//   口令只留在内存，绝不发给浏览器、绝不打印到日志、绝不写进任何文件。
// 用法：node gateway.mjs
// 环境变量：SA_GATEWAY_PORT(默认 5175) SA_HOST SA_PORT(默认 127.0.0.1:19065) SA_GMSV_DIR(默认 ../upstream/_run/gmsv)
import fs from 'node:fs';
import builds from './src/companion/builds.json' with { type: 'json' };
import http from 'node:http';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { MSG, RUNNING_KEY, encodeClientMessage, escapeStr } from './src/net/saproto.ts';

const PORT = Number(process.env.SA_GATEWAY_PORT ?? 5175);
const HOST = process.env.SA_HOST ?? '127.0.0.1';
const GAME_PORT = Number(process.env.SA_PORT ?? 19065);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const GMSV_DIR = process.env.SA_GMSV_DIR || path.resolve(HERE, '../upstream/_run/gmsv');

/** 从 gmsv 的 setup.cf 读 GM 配置（只留内存，绝不打印或返回） */
function loadGmConfig() {
  const cfPath = path.join(GMSV_DIR, 'setup.cf');
  let passwd = '';
  let cdkeyCheck = 1;
  let gmSetRel = './data/gmset.txt';
  try {
    const raw = fs.readFileSync(cfPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith('#')) continue;
      const eq = s.indexOf('=');
      if (eq < 0) continue;
      const k = s.slice(0, eq).trim();
      const v = s.slice(eq + 1).trim();
      if (k === 'chatmagicpasswd') passwd = v;
      else if (k === 'chatmagiccdkeycheck') cdkeyCheck = Number(v) || 0;
      else if (k === 'gmsetfile') gmSetRel = v;
    }
  } catch {
    // 读不到 setup.cf 时 passwd 为空，接口会返回配置缺失
  }
  const gmSet = new Set();
  try {
    const gmPath = path.resolve(GMSV_DIR, gmSetRel);
    const raw = fs.readFileSync(gmPath, 'latin1');
    for (const line of raw.split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith('#')) continue;
      const [id, lv] = s.split(/\s+/);
      if (id && Number(lv) >= 2) gmSet.add(id);
    }
  } catch {
    // gmset.txt 可选
  }
  return { passwd, cdkeyCheck, gmSet };
}

const gmCfg = loadGmConfig();
/** 在线老板账号 -> 对应的 TCP 连接（仅用于向该老板已连接的 gmsv 会话注入白名单伙伴 GM 指令） */
const ownerConns = new Map();

function isLocalAddr(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

/** 校验 target 必须是 owner 派生的伙伴账号（<owner字母数字前14位>c1 .. c4；服务端拒绝下划线） */
function isCompanionOf(owner, target) {
  if (typeof owner !== 'string' || typeof target !== 'string') return false;
  if (!owner || !target) return false;
  const base = owner.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14) || 'comp';
  return /^.+c[1-4]$/.test(target) && target.slice(0, -2) === base;
}

function sendGmTalk(tcp, owner, cmdText, x = 0, y = 0) {
  // 服务端 char/char_talk.c:1126-1156：[口令 指令]
  const full = `[${gmCfg.passwd} ${cmdText}]`;
  const key = owner + RUNNING_KEY;
  const pkt = encodeClientMessage(MSG.TK, [
    ['i', x | 0],
    ['i', y | 0],
    ['s', 'P|' + escapeStr(full)],
    ['i', 0],
    ['i', 3],
  ], key);
  tcp.write(Buffer.from(pkt, 'utf8'));
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 8192) { req.destroy(); reject(new Error('too_large')); }
    });
    req.on('end', () => {
      try { resolve(JSON.parse(body || '{}')); } catch { reject(new Error('bad_json')); }
    });
    req.on('error', reject);
  });
}

function replyJson(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/gm/companion') {
    if (!isLocalAddr(req.socket.remoteAddress)) {
      replyJson(res, 403, { ok: false, reason: 'forbidden' });
      return;
    }
    let body;
    try { body = await readJson(req); } catch {
      replyJson(res, 400, { ok: false, reason: 'bad_request' });
      return;
    }
    const { owner, target, action, x = 0, y = 0 } = body;
    if (!isCompanionOf(owner, target)) {
      replyJson(res, 403, { ok: false, reason: 'invalid_target' });
      return;
    }
    if (!gmCfg.passwd) {
      replyJson(res, 503, { ok: false, reason: 'no_gm_config' });
      return;
    }
    if (gmCfg.cdkeyCheck === 1 && !gmCfg.gmSet.has(owner)) {
      replyJson(res, 200, { ok: false, reason: 'not_gm' });
      return;
    }
    const tcp = ownerConns.get(owner);
    if (!tcp || tcp.destroyed) {
      replyJson(res, 404, { ok: false, reason: 'owner_offline' });
      return;
    }
    // 只允许白名单内的伙伴管理指令（服务端 char/chatmagic.c）
    if (action === 'level') {
      const lv = Math.max(1, Math.min(140, Math.floor(Number(body.level) || 1)));
      // chatmagic.c:936 CHAR_CHAT_DEBUG_level：level 数值 账号
      sendGmTalk(tcp, owner, `level ${lv} ${target}`, x, y);
      replyJson(res, 200, { ok: true });
      return;
    }
    if (action === 'send') {
      const fl = Math.floor(Number(body.floor) || 0);
      const tx = Math.floor(Number(body.tx) || 0);
      const ty = Math.floor(Number(body.ty) || 0);
      if (fl <= 0 || tx < 0 || ty < 0 || tx > 2000 || ty > 2000) {
        replyJson(res, 400, { ok: false, reason: 'invalid_coord' });
        return;
      }
      // chatmagic.c:2674 CHAR_CHAT_DEBUG_send：send floor x y 账号
      sendGmTalk(tcp, owner, `send ${fl} ${tx} ${ty} ${target}`, x, y);
      replyJson(res, 200, { ok: true });
      return;
    }
    if (action === 'stats') {
      // 按等级分配合理的基础属性（初始 20 点 + 每升 1 级 3 点，服务端能力值按 *100 存，chatmagic.c:141,181,222,262）
      const lv = Math.max(1, Math.min(140, Math.floor(Number(body.level) || 1)));
      const total = 20 + (lv - 1) * 3;
      const order = builds[body.personality];
      if (!Array.isArray(order)) {
        replyJson(res, 400, { ok: false, reason: 'invalid_personality' });
        return;
      }
      const stats = [0, 0, 0, 0];
      for (let i = 0; i < total; i++) stats[order[i % order.length]] += 100;
      const [vital, str, tgh, dex] = stats;
      const cmds = [
        `vital ${vital} ${target}`,
        `str ${str} ${target}`,
        `tgh ${tgh} ${target}`,
        `dex ${dex} ${target}`,
      ];
      cmds.forEach((cmd, idx) => {
        setTimeout(() => {
          if (!tcp.destroyed) sendGmTalk(tcp, owner, cmd, x, y);
        }, idx * 80);
      });
      replyJson(res, 200, { ok: true });
      return;
    }
    if (action === 'pettrans') {
      const slot = Math.floor(Number(body.slot));
      if (!(slot >= 0 && slot <= 4)) {
        replyJson(res, 400, { ok: false, reason: 'invalid_slot' });
        return;
      }
      // 补丁 0109 CHAR_CHAT_DEBUG_pettransparty：pettransparty 宠物栏 账号（伙伴的宠物转生，条件看老板，结果说在老板聊天栏）
      sendGmTalk(tcp, owner, `pettransparty ${slot} ${target}`, x, y);
      replyJson(res, 200, { ok: true });
      return;
    }
    replyJson(res, 400, { ok: false, reason: 'unknown_action' });
    return;
  }
  res.writeHead(404);
  res.end('not found');
});

const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  const tcp = net.createConnection({ host: HOST, port: GAME_PORT });
  let registeredOwner = '';
  tcp.setNoDelay(true);
  tcp.on('data', (d) => ws.readyState === ws.OPEN && ws.send(d));
  tcp.on('close', () => {
    if (registeredOwner && ownerConns.get(registeredOwner) === tcp) ownerConns.delete(registeredOwner);
    ws.close();
  });
  tcp.on('error', (e) => { console.error('连游戏服务端出错：', e.message); ws.close(); });
  ws.on('message', (d, isBinary) => {
    // 浏览器发来的非二进制文本帧仅用于登记本连接对应的老板账号，不转发给 gmsv
    if (!isBinary) {
      try {
        const ctrl = JSON.parse(String(d));
        if (ctrl && typeof ctrl.__owner === 'string' && ctrl.__owner) {
          registeredOwner = ctrl.__owner;
          ownerConns.set(registeredOwner, tcp);
        }
      } catch {
        // 忽略非 JSON 控制帧
      }
      return;
    }
    tcp.write(d);
  });
  ws.on('close', () => {
    if (registeredOwner && ownerConns.get(registeredOwner) === tcp) ownerConns.delete(registeredOwner);
    tcp.destroy();
  });
  ws.on('error', () => tcp.destroy());
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`转接层已启动：ws://127.0.0.1:${PORT}  ->  ${HOST}:${GAME_PORT}`);
});
