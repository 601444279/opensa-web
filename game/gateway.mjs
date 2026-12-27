// 转接层：浏览器只能用 WebSocket，原版服务端只收普通 TCP 连接，这里在两者之间原样转发字节。
// 不解析、不修改任何游戏协议内容，协议的编码解码都在客户端（src/net/saproto.ts）。
// 伙伴操作只经本机管道送到游戏服。双方须在同一网页在线，玩家不需要 GM 权限。
// 用法：node gateway.mjs
// 环境变量：SA_GATEWAY_PORT(默认 5175) SA_HOST SA_PORT(默认 127.0.0.1:19065) SA_GMSV_DIR(默认 ../upstream/_run/gmsv)
import { isCompanionOf } from './src/companion/account.ts';
import fs from 'node:fs';
import builds from './src/companion/builds.json' with { type: 'json' };
import http from 'node:http';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
const PORT = Number(process.env.SA_GATEWAY_PORT ?? 5175);
const HOST = process.env.SA_HOST ?? '127.0.0.1';
const GAME_PORT = Number(process.env.SA_PORT ?? 19065);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const GMSV_DIR = process.env.SA_GMSV_DIR || path.resolve(HERE, '../upstream/_run/gmsv');

const ownerConns = new Map();

function isLocalAddr(addr) {
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

// 128 字节小于 PIPE_BUF，一次提交一整条，不向聊天通道写入管理指令。
function companionOp(owner, tcp, target, peer, action, a, b = 0, c = 0) {
  if (![a,b,c].every(Number.isSafeInteger) || !tcp.localPort || !peer.localPort) return false;
  const record = Buffer.alloc(128);
  record.write([owner,tcp.localPort,target,peer.localPort,action,a,b,c].join(' '));
  const f = fs.constants;
  try {
    const fd = fs.openSync(path.join(GMSV_DIR, 'companion.pipe'), f.O_WRONLY | f.O_NONBLOCK | f.O_NOFOLLOW);
    try { return fs.fstatSync(fd).isFIFO() && fs.writeSync(fd,record) === record.length; }
    finally { fs.closeSync(fd); }
  } catch { return false; }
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
    if (!isLocalAddr(req.socket.remoteAddress) || req.headers['content-type'] !== 'application/json') {
      replyJson(res, 403, { ok: false, reason: 'forbidden' });
      return;
    }
    let body;
    try { body = await readJson(req); } catch {
      replyJson(res, 400, { ok: false, reason: 'bad_request' });
      return;
    }
    const { owner, target, action } = body;
    if (!isCompanionOf(owner, target, body.character)) {
      replyJson(res, 403, { ok: false, reason: 'invalid_target' });
      return;
    }
    const tcp = ownerConns.get(owner), peer = ownerConns.get(target);
    if (!tcp || !peer || !tcp.group || tcp.group !== body.group || tcp.group !== peer.group || tcp.destroyed || peer.destroyed ||
        !/^[a-zA-Z0-9.-]{1,15}$/.test(owner) || !/^[a-zA-Z0-9]{1,15}$/.test(target)) {
      replyJson(res, 403, {ok:false,reason:'pair_unavailable'});
      return;
    }
    const send = (op, ...args) => companionOp(owner,tcp,target,peer,op,...args);
    const result = ok => replyJson(res, ok ? 200 : 503, {ok});
    // Only derive the slot from the target verified by isCompanionOf above.
    if (action === 'bind') {
      result(send('bind', Number(target.slice(-1))));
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
      result(send('send',fl,tx,ty));
      return;
    }
    if (action === 'train') {
      const { plan, first = -1, last = -1 } = body;
      if (![plan, first, last].every(Number.isInteger) || plan < 0 || plan > 1020103 ||
          first < -1 || last < -1 || first > 999999 || last > 999999) {
        replyJson(res, 400, {ok:false}); return;
      }
      result(send('train', plan, first, last));
      return;
    }
    if (action === 'grow' || action === 'repair') {
      const lv = Number(body.level);
      const order = builds[body.personality];
      if (!Number.isInteger(lv) || lv < 1 || lv > 140 || !Array.isArray(order)) {
        replyJson(res, 400, { ok: false, reason: 'invalid_growth' });
        return;
      }
      const stats = [0, 0, 0, 0];
      for (let i = 0; i < 20 + (lv - 1) * 3; i++) stats[order[i % order.length]]++;
      // 每项最多 437 点，两项合用一个整数，定级和四项属性在同一条管道消息内提交。
      result(send(action, lv, stats[0] * 1000 + stats[1], stats[2] * 1000 + stats[3]));
      return;
    }
    if (action === 'pettrans') {
      const slot = Math.floor(Number(body.slot));
      if (!(slot >= 0 && slot <= 4)) {
        replyJson(res, 400, { ok: false, reason: 'invalid_slot' });
        return;
      }
      // 补丁 0109 CHAR_CHAT_DEBUG_pettransparty：pettransparty 宠物栏 账号（伙伴的宠物转生，条件看老板，结果说在老板聊天栏）
      result(send('pettransparty',slot));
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
        if (!registeredOwner && ctrl && typeof ctrl.__owner === 'string' && ctrl.__owner && typeof ctrl.group === 'string') {
          tcp.group = ctrl.group;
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
