// 正式服本机创建配对。只保存密文，不记录请求内容或客户端的配对凭据。
import { isCompanionOf } from './src/companion/account.ts';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

export function profileSync(dir = fileURLToPath(new URL('../upstream/_run/saac/data/role_profiles/',import.meta.url))) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const reply = (status, data = {}) => { res.writeHead(status, {'Content-Type':'application/json'}); res.end(JSON.stringify(data)); };
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json') return reply(403);
    const phone = req.headers['x-sa-phone'] === '1';
    const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
    // Windows 的 5180 仅发布到宿主回环地址，容器内看到的是 Docker 网桥网关。
    const desktop = process.env.SA_DESKTOP_GATEWAY;
    const forwarded = desktop && req.socket.remoteAddress === desktop && !phone
      && req.headers.host === '127.0.0.1:5180';
    const lan = process.env.SA_LAN && !phone && /^(10|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(req.headers.host ?? '')
      && /^\d+\.\d+\.\d+\.\d+:5180$/.test(req.headers.host) && req.headers.origin === 'http://' + req.headers.host;
    if (!lan && ((!local && !forwarded) || (!phone && req.headers.origin !== 'http://127.0.0.1:5180'))) return reply(403);
    try {
      let body = '';
      for await (const part of req) {
        body += part;
        if (body.length > 65536) return reply(413);
      }
      const { ticket, owner, character, box, team, revision, summon } = JSON.parse(body);
      if (!/^[a-f0-9]{64}$/.test(ticket) || typeof owner !== 'string' || !owner || typeof character !== 'string' || !character) return reply(400);
      const auth = createHash('sha256').update(ticket).digest('hex');
      const file = join(dir,createHash('sha256').update(JSON.stringify([owner,character])).digest('hex')+'.json');
      const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
      if (!old && phone) return reply(404);
      if (old && old.auth !== auth) return reply(403);
      if (summon) {
        const {target, floor, tx, ty, x, y} = summon;
        if (!old || !isCompanionOf(owner, target, character) ||
            ![floor, tx, ty, x, y].every(Number.isSafeInteger) ||
            Math.max(Math.abs(tx-x),Math.abs(ty-y)) !== 1) return reply(403);
        const r = await fetch('http://127.0.0.1:5175/gm/companion', {method:'POST',
          headers:{'Content-Type':'application/json'}, body:JSON.stringify({owner,character,target,group:summon.group,action:'send',floor,tx,ty,x,y})});
        return reply(r.status, {ok: (await r.json()).ok === true});
      }
      if (box === undefined) return reply(200, old ? {revision:old.revision,box:old.box,team:old.team} : {revision:0});
      if (![box,team].every(v => typeof v === 'string' && v.length >= 80 && /^[a-f0-9]+$/.test(v))) return reply(400);
      if (revision !== (old?.revision ?? 0)) return reply(409);
      mkdirSync(dir, {recursive:true,mode:0o700});
      writeFileSync(file+'.tmp', JSON.stringify({auth,character,revision:revision+1,box,team}), {mode:0o600});
      renameSync(file+'.tmp',file);
      reply(200,{revision:revision+1});
    } catch { reply(500); }
  };
}
