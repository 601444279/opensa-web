// 每张地图可遇到的可捕捉宠物表 & 宠物图鉴数据（12-11 老板方案）。
// 从服务端 GBK 配置推算：
//   encount.txt（遇敌区：地图号、矩形坐标 x1,y1,x2,y2、遇敌率上限、组 1..10 及机率）
//   → group1.txt（遇敌组：普通遇敌与带道具的活动组分开，取怪 1..10 及机率）
//   → enemy1.txt（怪物：编号、模板号、等级下限/上限、ENEMY_PETFLG 能否捕捉，参见 server/gmsv/include/enemy.h:81-91、char/enemy.c:1027）
//   → enemybase1.txt（宠物模板：名字、基础成长、捕捉基数 E_T_GET、地水火风、图号、E_T_PETFLG，参见 enemy.h:12-43、char/enemy.c:861,949）
//   → map/*.dat|*.bin（地图文件头 LS2MAP 地图名）+ map/mapwarp.txt（传送点地标，用于给大地图遇敌区命名）
//   → 骑宠表来自服务端 server/gmsv/char/char_base.c:54 ridePetTable，加上同意书学的新骑宠（gRideCodeMode）和补丁 0091 的机暴、白虎
//
// 输出写进 game/src/data/encounter.json：
//   - floors: { [地图号]: [{ name, gfx, lvMin, lvMax }] }  （自动捉宠选宠窗 ui/auto_catch.ts 在用）
//   - pets:   [{ no, name, gfx, attr:[地,水,火,风], get, ride, init, lvup, base:[体,腕,耐,速], rank, zones:[{ fl, x, y, label, lvMin, lvMax, prob }] }]
//
// 用法：
//   SA_GMSV_DATA=./upstream/_run/gmsv/data node tools/encounter_table.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync, openSync, readSync, closeSync, existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = resolve(ROOT, process.env.SA_GMSV_DATA ?? 'upstream/_run/gmsv/data');
const OUT = resolve(ROOT, process.env.SA_ENCOUNTER_OUT ?? 'game/src/data/encounter.json');

const gbk = new TextDecoder('gbk');
const lines = (f) =>
  gbk.decode(readFileSync(resolve(DATA, f)))
    .split(/\r?\n/)
    .map((l) => l.split('#')[0])
    .filter((l) => l.trim());

// RIDEPET_getRideImage 只比人物和宠物基础造型。旧表末列是怪物编号，不能拿来匹配模板号。
// 吉比和鲁比只互相匹配对方造型，没有对应的玩家人物。
const RIDE_WHO = {
  100351: ['辫子男孩', '短发夹妹'], 100352: ['豆丁', '帽子妹'], 100353: ['酷哥', '大个', '手套女'], 100354: ['豆丁妹', '熊皮妹'],
  100396: ['赛亚人', '熊皮男', '辣妹'],
};
// 0274 仅开放经典骑宠和白虎。三种鸟的特殊骑乘造型不开放。
const CERT_MANOR = Object.fromEntries(JSON.parse(readFileSync(resolve(ROOT,'game/src/data/manor_rides.json'),'utf8')).map(m => [m.gfx, m]));
// 四种老虎按人物颜色分（char_base.c ridePetTable）：每个人物每种颜色只能骑其中一种。造型 100000+人物×20+颜色×5，颜色从 1 数
const TIGER_COLOR = {
  100327: '豆丁2色、赛亚人3色、辫子男孩3色、酷哥2色、熊皮男2色、大个4色、豆丁妹1色、熊皮妹1色、帽子妹3色、短发夹妹4色、手套女3色、辣妹2色',
  100328: '豆丁4色、赛亚人1色、辫子男孩1色、酷哥4色、熊皮男1色、大个2色、豆丁妹3色、熊皮妹4色、帽子妹4色、短发夹妹1色、手套女2色、辣妹4色',
  100329: '豆丁1色、赛亚人2色、辫子男孩4色、酷哥1色、熊皮男4色、大个1色、豆丁妹4色、熊皮妹2色、帽子妹2色、短发夹妹3色、手套女1色、辣妹3色',
  100330: '豆丁3色、赛亚人4色、辫子男孩2色、酷哥3色、熊皮男3色、大个3色、豆丁妹2色、熊皮妹3色、帽子妹1色、短发夹妹2色、手套女4色、辣妹1色',
};
function rideHow(gfx, no) {
  if (no === 524) return ''; // 卡特利奴与格鲁西斯共用造型
  const manor = CERT_MANOR[gfx];
  if (manor) return `要先使用${manor.name}骑宠证。满${manor.trans}转80级，到${manor.manor}（${manor.x},${manor.y}）找骑乘认证官，${manor.price/10000}万石币，全队永久习得。仍需学会骑乘。`;
  if (gfx === 100872) return '五转140级起，在精灵王的使者旁战胜四圣兽，再学会骑乘即可骑白虎。';
  if (TIGER_COLOR[gfx]) return `学会骑乘，适配造型：${TIGER_COLOR[gfx]}。五人队缺对应造型时，伙伴可借用骑乘外观。`;
  if (RIDE_WHO[gfx]) return `学会骑乘，适配造型：${RIDE_WHO[gfx].join('、')}。五人队缺对应造型时，伙伴可借用骑乘外观。`;
  return gfx === 100374 || gfx === 101576 ? '学会骑乘就能骑，所有人物都能骑' : '';
}

// ---------- 0. 读取地图名与传送点地标（同 game/asset_server.py:_floors） ----------
const mapNames = new Map();
function scanMapDir(dir) {
  if (!existsSync(dir)) return;
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, ent.name);
    if (ent.isDirectory()) scanMapDir(full);
    else if (ent.isFile()) {
      let fd = -1;
      try {
        fd = openSync(full, 'r');
        const buf = Buffer.alloc(40);
        const n = readSync(fd, buf, 0, 40, 0);
        if (n >= 40 && buf.subarray(0, 6).toString('ascii') === 'LS2MAP') {
          const fl = buf.readUInt16BE(6);
          let end = buf.indexOf(0, 8);
          if (end < 0 || end > 40) end = 40;
          const nm = gbk.decode(buf.subarray(8, end)).split('|')[0].trim();
          if (nm) mapNames.set(fl, nm);
        }
      } catch {
        /* 跳过非地图文件 */
      } finally {
        if (fd >= 0) closeSync(fd);
      }
    }
  }
}
scanMapDir(resolve(DATA, 'map'));

// 还原私服改过的地图名（同 game/asset_server.py:135-142）
const fixListPath = resolve(ROOT, 'tools/server_build/私服内容清单.txt');
if (existsSync(fixListPath)) {
  for (const line of readFileSync(fixListPath, 'utf8').split(/\r?\n/)) {
    const p = line.split('#')[0].trim().split(/\s+/);
    if (p.length === 4 && p[0] === 'rename' && p[1].startsWith('map/')) {
      for (const [fl, nm] of mapNames) {
        if (nm.includes(p[2])) mapNames.set(fl, nm.replace(p[2], p[3]));
      }
    }
  }
}

// 从 mapwarp.txt 收集每张地图上的地标（通往村子/庄园/洞窟的传送点）
const landmarksByFloor = new Map(); // floor -> [{ x, y, name, major }]
const warpPath = resolve(DATA, 'map/mapwarp.txt');
if (existsSync(warpPath)) {
  const seen = new Set();
  for (const line of gbk.decode(readFileSync(warpPath)).split(/\r?\n/)) {
    const p = line.trim().split(':');
    if (p.length < 4) continue;
    const a = p[2].split(',').map(Number);
    const b = p[3].split(',').map(Number);
    if (a.length !== 3 || b.length !== 3 || a.some(Number.isNaN) || b.some(Number.isNaN)) continue;
    const [srcFl, x, y] = a;
    const dstFl = b[0];
    if (srcFl === dstFl) continue;
    const dstName = mapNames.get(dstFl);
    const srcName = mapNames.get(srcFl);
    if (!dstName || dstName === srcName) continue;
    // 去掉楼层尾巴让地标名更自然（如“阿布的洞窟地下１楼”→“阿布的洞窟”）
    const clean = dstName.replace(/(地下)?[０-９0-9一二三四五六七八九十]+楼$/, '').trim() || dstName;
    const key = `${srcFl}|${clean}|${Math.round(x / 10)}|${Math.round(y / 10)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const major = /(村|庄园|渔村|镇|城|广场)$/.test(clean);
    if (!landmarksByFloor.has(srcFl)) landmarksByFloor.set(srcFl, []);
    landmarksByFloor.get(srcFl).push({ x, y, name: clean, major });
  }
}

const DIR8 = ['东边', '东南', '南边', '西南', '西边', '西北', '北边', '东北'];
function dirLabel(dx, dy) {
  const ang = Math.atan2(dy, dx); // 0=东, pi/2=南, pi=西, -pi/2=北
  const idx = (Math.round(ang / (Math.PI / 4)) + 8) % 8;
  return DIR8[idx];
}

function zoneLabel(fl, cx, cy, zonesOnFloor) {
  const mapName = mapNames.get(fl) ?? `地图 ${fl}`;
  if (zonesOnFloor <= 1) return mapName;
  const lms = landmarksByFloor.get(fl);
  if (lms && lms.length) {
    let bestMajor = null, bestMajorD = Infinity;
    let bestAny = null, bestAnyD = Infinity;
    for (const lm of lms) {
      const d = Math.hypot(cx - lm.x, cy - lm.y);
      if (lm.major && d < bestMajorD) { bestMajor = lm; bestMajorD = d; }
      if (d < bestAnyD) { bestAny = lm; bestAnyD = d; }
    }
    // 优先用 240 格内的村镇地标，否则用 180 格内的洞窟/建筑地标
    const chosen = bestMajor && bestMajorD <= 240 ? { lm: bestMajor, d: bestMajorD }
      : bestAny && bestAnyD <= 180 ? { lm: bestAny, d: bestAnyD }
      : null;
    if (chosen) {
      if (chosen.d <= 32) return `${mapName} ${chosen.lm.name}附近`;
      return `${mapName} ${chosen.lm.name}${dirLabel(cx - chosen.lm.x, cy - chosen.lm.y)}`;
    }
  }
  return `${mapName} (${cx},${cy})`;
}

// ---------- 1. enemybase1.txt ----------
// 前 6 列是名字与 5 个合成素材名，第 7 列（索引 6）起对应 ENEMYTEMP_DATAINT（enemy.h:12-43）
const baseMap = new Map();
for (const l of lines('enemybase1.txt')) {
  const p = l.split(',');
  if (p.length < 38) continue;
  const no = +p[6];
  const name = (p[0] ?? '').trim();
  const gfx = +p[36];
  if (!no || !name || !gfx) continue;
  const init = Number(p[7]) || 0;
  const lvup = Number(p[8]) || 0;
  const base = [Number(p[9]) || 0, Number(p[10]) || 0, Number(p[11]) || 0, Number(p[12]) || 0];
  const sum = base[0] + base[1] + base[2] + base[3];
  // 成长档照 server/gmsv/char/enemy.c ENEMY_getRank（同 game/asset_server.py:119）
  const rank = [100, 95, 90, 85, 80].findIndex((n) => sum >= n);
  const get = Number(p[14]) || 0; // E_T_GET：捕捉基数 Df_Ge（battle_event.c:3718）
  const attr = [Number(p[15]) || 0, Number(p[16]) || 0, Number(p[17]) || 0, Number(p[18]) || 0];
  const petFlg = +p[37] || 0;
  const rideNote = rideHow(gfx, no);
  const ride = rideNote !== '';
  baseMap.set(no, {
    no, name, gfx, attr, get, ride, rideNote, init, lvup, base,
    rank: rank >= 0 ? rank : 5,
    petFlg,
  });
}

// ---------- 2. enemy1.txt ----------
// p[3] ENEMY_ID，p[4] ENEMY_TEMPNO，p[5] LV_MIN，p[6] LV_MAX，p[13] ENEMY_PETFLG（0 不可捕捉）
const enemyMap = new Map();
for (const l of lines('enemy1.txt')) {
  const p = l.split(',');
  const id = +p[3];
  const tempNo = +p[4];
  const lvMin = +p[5];
  const lvMax = +p[6];
  const petFlg = +p[13];
  if (!id || !petFlg) continue;
  const base = baseMap.get(tempNo);
  if (!base) continue;
  enemyMap.set(id, { tempNo, name: base.name, gfx: base.gfx, lvMin, lvMax });
}

// ---------- 3. group1.txt ----------
// p[1] GROUP_ID，p[2] GROUP_APPEARBYITEMID（非空且 != -1 为活动组），p[4..13] ENEMY_ID1..10，p[14..23] CREATEPROB1..10
const itemCatchGroups = new Map();
const groupMap = new Map(); // gid -> [{ ...enemy, share }]
for (const l of lines('group1.txt')) {
  const p = l.split(',');
  const gid = +p[1];
  if (!gid) continue;
  const groups = p[2] !== '' && +p[2] !== -1 ? itemCatchGroups : groupMap;
  let totalProb = 0;
  const slots = [];
  for (let i = 0; i < 10; i++) {
    const eid = +p[4 + i];
    const prob = +p[14 + i];
    if (!eid || !(prob > 0)) continue;
    totalProb += prob;
    const e = enemyMap.get(eid);
    if (e) slots.push({ e, prob });
  }
  if (slots.length && totalProb > 0) {
    groups.set(gid, slots.map(({ e, prob }) => ({ ...e, share: prob / totalProb })));
  }
}

// 服务端真有的地图（文件头 LS2MAP + 2 字节地图号）。encount.txt 里有 9000、8016、8017 这类没有地图文件的遇敌区，走不进去，不算野外出没点（12-17 核实）
const realMaps = new Set();
(function scan(dir) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const f = join(dir, ent.name);
    if (ent.isDirectory()) { scan(f); continue; }
    const fd = openSync(f, 'r'), b = Buffer.alloc(8); readSync(fd, b, 0, 8, 0); closeSync(fd);
    if (b.toString('latin1', 0, 6) === 'LS2MAP') realMaps.add(b.readUInt16BE(6));
  }
})(resolve(DATA, 'map'));
// ---------- 4. encount.txt ----------
// p[1] 地图号，p[2..5] x1,y1,x2,y2，p[7] 遇敌率上限(>0 才出怪)，p[10..19] 组 1..10，p[20..29] 机率 1..10
// 旧表的矩形中心有些落在墙里。选入口连通、且实际生效的同一遇敌区内的点。
const accessibleSpots = new Map([
  [735, [226, 177]], [1098, [37, 66]], [1106, [131, 120]], [1107, [25, 139]], [1108, [75, 139]],
  [1110, [133, 12]], [1119, [82, 61]], [1203, [258, 52]], [1205, [198, 347]],
]);
const rawZones = [];
const zoneCountByFloor = new Map();
// 北方洞窟地下二楼：同优先级取先出现的区域。645 完整覆盖 646 时，
// 普通遇敌和道具遇敌都不能把后者并入图鉴或自动捉宠。
const encounterRows = lines('encount.txt').map(l => l.split(',').map(t => t.trim()))
  .filter((p, index, rows) => +p[1] !== 5505 || !rows.some((q, i) =>
    +q[1] === 5505 && (+q[9] > +p[9] || (+q[9] === +p[9] && i < index)) &&
    +q[2] <= +p[2] && +q[3] <= +p[3] && +q[4] >= +p[4] && +q[5] >= +p[5]));
for (const p of encounterRows) {
  const fl = +p[1];
  if (!fl || !(+p[7] > 0) || !realMaps.has(fl)) continue;
  const x1 = +p[2], y1 = +p[3], x2 = +p[4], y2 = +p[5];
  if ([x1, y1, x2, y2].some(Number.isNaN)) continue;
  let gTotal = 0;
  const gSlots = [];
  for (let i = 0; i < 10; i++) {
    const gid = +p[10 + i];
    const prob = +p[20 + i];
    if (!gid || !(prob > 0)) continue;
    gTotal += prob;
    const list = groupMap.get(gid);
    if (list) gSlots.push({ list, prob });
    // 伊甸园饲料组只列入选宠窗，图鉴仍按所需饲料显示，不计为普通野外出没。
    const feed = fl === 7000 && itemCatchGroups.get(gid);
    if (feed) gSlots.push({ list: feed, prob, feedOnly: true });
  }
  if (!gSlots.length || !(gTotal > 0)) continue;
  const [cx, cy] = accessibleSpots.get(+p[0]) ?? [Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2)];
  rawZones.push({ fl, cx, cy, gTotal, gSlots });
  zoneCountByFloor.set(fl, (zoneCountByFloor.get(fl) ?? 0) + 1);
}

// 按地图合并（供自动捉宠选宠窗用）& 按宠物聚合出现区域（供图鉴用）
const byFloor = new Map(); // fl -> Map<name|gfx, { name, gfx, lvMin, lvMax }>
const petZones = new Map(); // name|gfx -> [{ fl, x, y, label, lvMin, lvMax, prob, tempNo }]

for (const z of rawZones) {
  const label = zoneLabel(z.fl, z.cx, z.cy, zoneCountByFloor.get(z.fl) ?? 1);
  let fm = byFloor.get(z.fl);
  if (!fm) { fm = new Map(); byFloor.set(z.fl, fm); }

  // 同一个遇敌区里同种宠物汇总机率与等级
  const inZone = new Map();
  for (const { list, prob, feedOnly } of z.gSlots) {
    const gShare = prob / z.gTotal;
    for (const e of list) {
      const k = `${e.name}|${e.gfx}`;
      const curF = fm.get(k);
      if (curF) {
        curF.lvMin = Math.min(curF.lvMin, e.lvMin);
        curF.lvMax = Math.max(curF.lvMax, e.lvMax);
      } else {
        fm.set(k, { name: e.name, gfx: e.gfx, lvMin: e.lvMin, lvMax: e.lvMax });
      }
      if (feedOnly) continue;
      const pShare = gShare * e.share;
      const curZ = inZone.get(k);
      if (curZ) {
        curZ.lvMin = Math.min(curZ.lvMin, e.lvMin);
        curZ.lvMax = Math.max(curZ.lvMax, e.lvMax);
        curZ.prob += pShare;
      } else {
        inZone.set(k, { tempNo: e.tempNo, lvMin: e.lvMin, lvMax: e.lvMax, prob: pShare });
      }
    }
  }
  for (const [k, info] of inZone) {
    if (!petZones.has(k)) petZones.set(k, []);
    petZones.get(k).push({
      fl: z.fl,
      x: z.cx,
      y: z.cy,
      label,
      lvMin: info.lvMin,
      lvMax: info.lvMax,
      prob: Math.max(0.1, Math.round(info.prob * 1000) / 10),
      tempNo: info.tempNo,
    });
  }
}

// 整理 floors 输出
const floorsOut = {};
const floors = [...byFloor.keys()].sort((a, b) => a - b);
let totalFloorEntries = 0;
for (const fl of floors) {
  const arr = [...byFloor.get(fl).values()].sort(
    (a, b) => a.lvMin - b.lvMin || a.lvMax - b.lvMax || a.name.localeCompare(b.name, 'zh-CN'),
  );
  if (!arr.length) continue;
  floorsOut[String(fl)] = arr;
  totalFloorEntries += arr.length;
}

// 整理 pets 输出（按 name|gfx 去重；优先保留野外能抓到的模板号，否则保留最小模板号）
const petByKey = new Map();
for (const b of baseMap.values()) {
  const k = `${b.name}|${b.gfx}`;
  const zones = petZones.get(k);
  if (!b.petFlg && !zones) continue;
  const prev = petByKey.get(k);
  if (!prev) {
    petByKey.set(k, b);
  } else {
    const isWildNo = zones && zones.some((z) => z.tempNo === b.no);
    const prevWildNo = zones && zones.some((z) => z.tempNo === prev.no);
    if ((isWildNo && !prevWildNo) || (isWildNo === prevWildNo && b.no < prev.no)) {
      petByKey.set(k, b);
    }
  }
}

// ---------- 5. 野外以外的获得方式（12-17 老板：抓不到的特殊宠物写清楚怎么拿；本服拿不到的单独归一类） ----------
// NPC 索引：npc 目录下各 .create 里的 NPCCREATE 块（floorid、borncenter/borncorner、name、enemy=类型|file:参数文件）
const NPC_DIR = resolve(DATA, 'npc');
const npcByArg = new Map(); // 参数文件相对路径 -> [{ name, fl, x, y }]
const allFiles = [];
(function walk(d) {
  for (const ent of readdirSync(d, { withFileTypes: true })) {
    const f = join(d, ent.name);
    if (ent.isDirectory()) walk(f); else allFiles.push(f);
  }
})(NPC_DIR);
const readGbk = (f) => gbk.decode(readFileSync(f));
for (const f of allFiles) {
  const t = readGbk(f);
  if (!t.includes('floorid')) continue;
  for (const blk of t.split('}')) {
    const fl = +(/floorid\s*=\s*(\d+)/.exec(blk)?.[1] ?? 0);
    const pos = /born(?:center|corner)\s*=\s*(\d+)\s*,\s*(\d+)/.exec(blk);
    const name = (/\bname\s*=\s*([^\r\n]*)/.exec(blk)?.[1] ?? '').trim();
    const arg = /enemy\s*=\s*[^\r\n]*?file:([^\s|\r\n]+)/.exec(blk)?.[1];
    if (!fl || !pos || !arg) continue;
    const k = arg.replace(/^\.\//, '');
    if (!npcByArg.has(k)) npcByArg.set(k, []);
    npcByArg.get(k).push({ name: name || '（无名 NPC）', fl, x: +pos[1], y: +pos[2] });
  }
}
// 道具名（itemset6.txt 第 17 列是编号）
const itemName = new Map();
for (const l of lines('itemset6.txt')) { const p = l.split(','); const id = +p[16]; if (id && p[0]) itemName.set(id, p[0].trim()); }
// 全部怪（含不能抓的）：编号 -> { tempNo, petFlg }
const enemyAll = new Map();
for (const l of lines('enemy1.txt')) { const p = l.split(','); const id = +p[3]; if (id) enemyAll.set(id, { tempNo: +p[4], petFlg: +p[13] }); }
const howByTemp = new Map(); // tempNo -> [{ kind, text, fl, x, y }]
const addHow = (tempNo, h) => {
  if (!howByTemp.has(tempNo)) howByTemp.set(tempNo, []);
  const arr = howByTemp.get(tempNo);
  if (!arr.some((o) => o.text === h.text)) arr.push(h);
};
const npcText = (n) => `${n.name}（${mapNames.get(n.fl) ?? `地图 ${n.fl}`} ${n.x},${n.y}）`;
for (const f of allFiles) {
  const t = readGbk(f);
  const rel = f.slice(NPC_DIR.length + 1);
  const npcs = npcByArg.get(rel) ?? [];
  // a) 事件给宠物：GetPet / AddPet（同一段事件里 EVENT: 要带的道具也写上）
  if (/GetPet|AddPet/.test(t)) {
    for (const ev of t.split(/EventEnd/)) {
      // 12-17：一段里可能有好几处（NEWWARPMAN 用 OVER 分段，不切 EventEnd，整个文件是一段），全部都要
      const ms = [...ev.matchAll(/(?:GetPet|AddPet)\s*:\s*([0-9,\s*]+)/g)];
      for (const m of ms) {
      const need = [...(/EVENT\s*:([^\r\n]*)/.exec(ev)?.[1] ?? '').matchAll(/ITEM=(\d+)/g)].map((x) => itemName.get(+x[1])).filter(Boolean);
      const rand = /GetPet\s*:\s*\d+\s*,/.test(ev);
      for (const id of m[1].match(/\d+/g) ?? []) {
        const e = enemyAll.get(+id);
        if (!e) continue;
        const needTxt = need.length ? `，要带${[...new Set(need)].join('、')}` : '';
        if (!npcs.length) continue;   // 没有 NPC 用这个事件文件：游戏里拿不到
        for (const n of npcs.slice(0, 2)) addHow(e.tempNo, { kind: 'npc', text: `找${npcText(n)}做事件${rand ? '（几只里随机给一只）' : ''}${needTxt}`, fl: n.fl, x: n.x, y: n.y });
      }
      }
    }
  }
  // b) NPC 战斗里能抓：enemyno 列的怪能捕捉
  const en = /enemyno\s*:\s*([0-9,\s]+)/.exec(t);
  if (en && npcs.length) {
    for (const id of en[1].match(/\d+/g) ?? []) {
      const e = enemyAll.get(+id);
      if (e && e.petFlg) for (const n of npcs.slice(0, 1)) addHow(e.tempNo, { kind: 'npc', source: '剧情战斗', text: `跟${npcText(n)}对话开战，战斗里能抓`, fl: n.fl, x: n.x, y: n.y });
    }
  }
}
// c0) 道具开出宠物（ITEM_MysteriousGift，item_event.c：参数「几只|怪编号|怪编号…」随机给一只）；道具要有 NPC 事件给（GetItem）才算拿得到
const itemGivers = new Map(); // 道具编号 -> [npc]
for (const f of allFiles) {
  const rel = f.slice(NPC_DIR.length + 1);
  const npcs = npcByArg.get(rel);
  if (!npcs) continue;
  for (const m of readGbk(f).matchAll(/GetItem\s*:\s*([0-9,\s*]+)/g)) {
    for (const id of m[1].match(/\d+/g) ?? []) {
      if (!itemGivers.has(+id)) itemGivers.set(+id, []);
      itemGivers.get(+id).push(...npcs.slice(0, 1));
    }
  }
}
for (const l of lines('itemset6.txt')) {
  const p = l.split(',');
  if (!/MysteriousGift/.test(p[10] ?? '')) continue;
  const givers = itemGivers.get(+p[16]) ?? [];
  if (!givers.length) continue;
  const ids = (p[3] ?? '').split('|').slice(1);
  for (const id of ids) {
    const e = enemyAll.get(+id);
    if (!e) continue;
    const n = givers[0];
    addHow(e.tempNo, { kind: 'npc', text: `打开道具「${p[0].trim()}」随机出${ids.length > 1 ? `（${ids.length} 只里给一只）` : ''}；道具找${npcText(n)}拿`, fl: n.fl, x: n.x, y: n.y });
  }
}
// c) 带道具才出现的遇敌组（group1 第 3 列是要带的道具）
const itemGroups = new Map(); // gid -> { item, temps:Set }
for (const l of lines('group1.txt')) {
  const p = l.split(',');
  const gid = +p[1];
  if (!gid || p[2] === '' || +p[2] === -1) continue;
  const temps = new Set();
  for (let i = 0; i < 10; i++) { const e = enemyAll.get(+p[4 + i]); if (e && e.petFlg) temps.add(e.tempNo); }
  if (temps.size) itemGroups.set(gid, { item: itemName.get(+p[2]) ?? `道具 ${p[2]}`, temps });
}
for (const p of encounterRows) {
  const fl = +p[1];
  if (!fl || !(+p[7] > 0) || !realMaps.has(fl)) continue;
  const cx = Math.round((+p[2] + +p[4]) / 2), cy = Math.round((+p[3] + +p[5]) / 2);
  for (let i = 0; i < 10; i++) {
    const g = itemGroups.get(+p[10 + i]);
    if (!g) continue;
    for (const tn of g.temps) {
      // 花田、伊甸园水边和山崖的中心有障碍，选同一遇敌区内可达的空地。
      const [x, y] = +p[0] === 659 && tn === 252 ? [218, 320]
        : +p[0] === 660 && tn === 252 ? [207, 329]
        : +p[0] === 648 && tn === 21 ? [51, 46]
        : fl === 200 && tn === 524 ? [276, 922]
        : fl === 7000 && tn === 786 ? [165, 173]
        : fl === 7000 && tn === 905 && g.item === '草食性饲料一号' ? [123, 68] : [cx, cy];
      const hint = +p[10 + i] === 780 ? '可遇到 105～120 级布林帖斯'
        : +p[10 + i] === 788 ? `可遇到 95～105 级和 120 级加美，每场最多 ${Math.min(6, +p[8])} 只`
        : '遇敌才会出现';
      addHow(tn, { kind: 'item', text: `身上带着「${g.item}」在${mapNames.get(fl) ?? `地图 ${fl}`}（${x},${y} 一带）${hint}`, fl, x, y });
    }
  }
}

// ---------- 6. 不是给玩家养的，图鉴里不放（12-17 老板：删） ----------
// 只在遇敌组 / NPC 战斗 / 英雄战场里出现、又设成不能抓的怪（Boss、剧情怪），家族守护神（家族的）、克隆人宠（人物造型的怪）、几种蛋
const NOT_PET_NAMES = new Set(['家族守护神', '克隆人宠', '宠物蛋', '美拉蛋', '海宠蛋',
  // 12-17：这几系在官服地图里只当怪（有怪在用、不能抓），台服宠物资料站也没收；没人用的那几份宠物模板不放进图鉴
  '普托托', '伊普托', '普托坎克', '普多那托', '葛多雷诺', '雷诺夫', '洛狄雷诺', '雷诺吉洛', '坎普洛司', '坎奥尼亚', '坎普贝尔', '坎普顿',
  '修坦', '修尼修尼', '修格尔', '尼修喀', '修卡', '玛卡', '艾斯卓恩']);
const fightOnly = new Set(); // 模板号：被生出来打、但一只都不能抓
{
  const spawned = new Set();
  for (const l of lines('group1.txt')) { const p = l.split(','); for (let i = 4; i < 14; i++) if (+p[i]) spawned.add(+p[i]); }
  for (const f of allFiles) for (const m of readGbk(f).matchAll(/(?:enemyno|enemypetno)\s*:\s*([0-9,\s]+)/g)) for (const x of m[1].match(/\d+/g) ?? []) spawned.add(+x);
  const catchable = new Set();
  for (const [id, e] of enemyAll) if (e.petFlg && spawned.has(id)) catchable.add(e.tempNo);
  for (const [id, e] of enemyAll) if (spawned.has(id) && !catchable.has(e.tempNo)) fightOnly.add(e.tempNo);
}

const petsOut = [];
let notPetCount = 0;
// 12-17 老板个人设置：38 只成长太高、查不到官服拿法的「特殊宠」（tools/server_build/special_pets.py）。
// 开关在仓库根目录 个人设置.json；关着时服务端不加，这里也整只不列进图鉴；开着时标上档次、补上怎么拿
const SP = JSON.parse(execFileSync('python3', [resolve(ROOT, 'tools/server_build/special_pets.py'), '--names'], { encoding: 'utf-8' }));
// 0129：补充捕捉区域沿用原地图通行条件。
const habitats = new Map([
  // 0130：沿用各自原遇敌组所在的区域，末两列为任务 ID 和 CHAR_QUEST_HABITATS 的存档位。
  [797, [0, '完成动物园跑掉的动物后，去亚伊欧城区', 704, 246, 275, 'ld82', 11]],
  [160, [1, '交巨大玛恩摩给盖洛比后，回吉鲁岛西北角', 300, 159, 94, 'lsgai', 1]],
  [1114, [2, '完成救孙女后，去五十年前的波拉岛', 500, 140, 312, 'lb63', 12]],
  [1050, [3, '完成救孙女后，去五十年前的波拉岛', 500, 158, 312, 'lb63', 12]],
  [1106, [2, '取得泰坦部队的通行证后，去五十年前的波拉岛', 500, 208, 308, 'lb65', 13]],
  [1071, [3, '完成岳之圣石后，去五十年前的波拉岛', 500, 208, 308, 'lb55', 14]],
  [109, [3, '完成涛之圣石后，去五十年前的波拉岛', 500, 255, 326, 'lb56', 15]],
  [116, [3, '完成岚之圣石后，去五十年前的波拉岛', 500, 255, 326, 'lb57', 16]],
  [754, [3, '完成塔耳塔盐矿后，去伊甸大陆西方', 701, 207, 18, 'ld87', 17]],
  [123, [3, '完成水怪克拉肯两段任务后，去伊甸大陆西方', 701, 290, 217, 'ld88', 18]],
  [124, [4, '完成风森林的砍伐后，去伊甸大陆西方', 701, 290, 217, 'lf115', 19]],
  [110, [4, '完成火灵祭的祭品后，去库塔伊洞窟地下一楼', 60049, 35, 36, 'lf110', 20]],
  [130, [4, '完成卡罗的回忆后，去库塔伊洞窟地下二楼', 60050, 45, 36, 'lf112', 21]],
  [1178, [4, '完成寻找王子后，去库塔伊洞窟地下二楼', 60050, 45, 36, 'lf114', 22]],
  [1179, [5, '成为火灵勇士后，去库塔伊洞窟地下三楼', 60051, 60, 45, 'lf111', 23]],
  [178, [5, '完成海贼王的考验后，去库塔伊洞窟地下三楼', 60051, 60, 45, 'lh126', 24]],
  [36, [5, '完成暴龙布洛多多任务后，去饲养丛林', 7025, 93, 72, 'ly125', 25]],
  [203, [6, '完成天空之岛后，去库塔伊洞窟地下一楼', 60049, 35, 36, 'tpet2', 26]],
  [90, [2, '梦幻洞窟第三次交付后，走白天入口', 41, 30, 30, 'ls32', 9]],
  [96, [2, '梦幻洞窟第三次交付后，走夜间入口', 42, 30, 30, 'ls32', 9]],
  [165, [3, '交齐四个宝珠后，回地宝珠区域', 100, 633, 376, 'ls45', 10]],
  [166, [3, '交齐四个宝珠后，回水宝珠区域', 200, 170, 617, 'ls45', 10]],
  [167, [4, '交齐四个宝珠后，回火宝珠区域', 300, 159, 116, 'ls45', 10]],
  [168, [4, '交齐四个宝珠后，回风宝珠区域', 400, 74, 112, 'ls45', 10]],
  [799, [1, '交巨大玛恩摩给盖洛比后，回吉鲁岛西北角', 300, 159, 116, 'lsgai', 1]],
  [776, [1, '做完皮尔的勇士火锅后，去吉鲁岛北部', 300, 290, 110, 'ljpil', 2]],
  [1099, [1, '交母亲的日记给欧吉姆特后，去沙姆岛野外', 400, 120, 115, 'lsdia', 3]],
  [147, [2, '把特效药交给迪克后，去沙姆岛野外', 400, 120, 115, 'lsyao', 4]],
  [108, [2, '水壶装一点点，喂多洛加并交火的使者后回深红洞窟', 30015, 36, 52, 'ljpot', 5]],
  [115, [2, '水壶装一半，喂多洛加并交火的使者后回深红洞窟', 30015, 36, 52, 'ljpot', 6]],
  [1103, [2, '水壶装很多，喂多洛加并交火的使者后回深红洞窟', 30015, 36, 52, 'ljpot', 7]],
]);
for (const id of [91, 92, 93, 94, 95]) habitats.set(id, [0, '五兄弟中任选一人交智慧的结晶后，回山寨地下五楼', 31705, 25, 25, 'lj28', 8]);

const specialNames = new Set([...SP.wild, ...SP.bonus, '史卡皮克']);
let spCount = 0;
// 12-17 官服送的宠（tools/server_build/official_gifts.py）：来吉卡、签到和游乐场积分兑换、圣兽。官服内容，不受开关管
const OG = JSON.parse(execFileSync('python3', [resolve(ROOT, 'tools/server_build/official_gifts.py'), '--names'], { encoding: 'utf-8' }));
const ogVillage = mapNames.get(OG.exchanger[0]) ?? `地图 ${OG.exchanger[0]}`;
const ogTrialMap = mapNames.get(OG.trialFl) ?? `地图 ${OG.trialFl}`;
const CN_TRANS = '零一二三四五六';
// 模板号 -> [点亮百分比, 最低转数, 1级奖励怪号]。生成时对照实际怪物表，避免发错宠。
const rewards = new Map([
  [4, [5, 0, 15414]], [749, [10, 0, OG.dexNew[749]]], [800, [15, 1, 15422]],
  [1090, [20, 2, OG.dexNew[1090]]], [108, [25, 2, 15159]], [1091, [30, 3, OG.dexNew[1091]]],
  [109, [35, 3, 15163]], [1070, [40, 4, OG.dexNew[1070]]], [124, [45, 4, 15169]],
  [119, [55, 5, OG.dexNew[119]]], [117, [60, 6, OG.dexNew[117]]], [120, [65, 6, OG.dexNew[120]]],
  [1251, [70, 6, 15443]], [1252, [75, 6, 15444]], [1245, [80, 6, 15434]], [1244, [85, 6, 15435]],
]);
// 任务与活动赠宠可先领取，雷尔胖还要交给动物园，不能用捕捉门槛拦截。
const earlyGifts = new Set([805, 813, 905, 914, 981, 982, 983, 984, 1042]);
const catchTrans = new Map();
for (const [trans, ids] of [
  [1, [85, 122, 160, 303, 313, 727, 751, 772, 774, 779, 787, 789,
    790, 805, 816, 817, 957, 959, 960, 981, 982, 983, 984, 1066,
    1069, 1074, 1089, 1100]],
  [2, [121, 127, 128, 766, 796, 804, 811, 814, 815, 1053, 1065, 1068,
    1073, 1084, 1087, 1088, 1090, 1092, 1097, 1098, 1109, 1114, 1117, 1118]],
  [3, [125, 133, 148, 149, 176, 768, 812, 820, 1052, 1054, 1055, 1067,
    1083, 1091, 1096, 1105, 1110, 1116]],
  [4, [126, 129, 134, 177, 179, 755, 1070, 1095, 1113, 1119, 1147]],
  [5, [35, 37, 80, 89, 118, 119]],
  [6, [38, 117, 120, 145, 146, 203]],
]) for (const no of ids) catchTrans.set(no, trans);
// 转生时精灵王送（官服 ten.arg：按出生村子轮换，Present 第 N 个是第 N 次转生送的怪编号）
const VILLAGE_CN = { samugiru: '萨姆吉尔村', marinasu: '玛丽娜丝村', jaja: '杰村', karutarna: '卡鲁它那村' };
const transGift = new Map(); // 模板号 -> { text, npc }
for (const [rel, npcs] of npcByArg) {
  if (!/ten\.arg$/.test(rel) || !npcs.length) continue;
  const by = new Map();
  for (const m of readGbk(resolve(NPC_DIR, rel)).matchAll(/^(\w+):[^\r\n]*Present=([\d.]+)/gm)) {
    m[2].split('.').forEach((id, k) => {
      const e = enemyAll.get(+id);
      if (!e) return;
      if (!by.has(e.tempNo)) by.set(e.tempNo, { ws: [], turns: [0, 0, 0, 0] });
      const gift = by.get(e.tempNo);
      gift.turns[Object.keys(VILLAGE_CN).indexOf(m[1])] = k + 1;
      gift.ws.push(`${VILLAGE_CN[m[1]] ?? m[1]}出生的第 ${k + 1} 次`);
    });
  }
  for (const [t, gift] of by) transGift.set(t, { ...gift, npc: npcs[0] });
}
// 宠物融合（官服：融合助手把宠物融合成宠物蛋，喂满孵化；服务端 char_base.c FusionTable 出 993~1033）
// 以普通地图可抓的默认属性亲本实测，第一只是主宠。
const fusionPairs = new Map([
  [993, [74, 74]], // 鲁尼帖斯 + 鲁尼帖斯
  [994, [223, 223]], // 加格 + 加格
  [995, [71, 71]], // 拉奇鲁哥 + 拉奇鲁哥
  [996, [114, 114]], // 凯比特 + 凯比特
  [997, [1, 91]], // 乌力 + 利则诺顿
  [998, [32, 253]], // 威威 + 布拉奇多斯
  [999, [111, 93]], // 卡比特 + 邦浦洛斯
  [1000, [1, 92]], // 乌力 + 扬奇洛斯
  [1001, [1, 1]], // 乌力 + 乌力
  [1002, [14, 64]], // 布伊比 + 达克尔
  [1003, [32, 11]], // 威威 + 布比
  [1004, [31, 114]], // 乌宝宝 + 凯比特
  [1005, [1, 11]], // 乌力 + 布比
  [1006, [14, 1]], // 布伊比 + 乌力
  [1007, [32, 51]], // 威威 + 龟之盾
  [1008, [114, 62]], // 凯比特 + 尼可斯
  [1009, [31, 191]], // 乌宝宝 + 贝鲁卡
  [1010, [1, 253]], // 乌力 + 布拉奇多斯
  [1011, [32, 191]], // 威威 + 贝鲁卡
  [1012, [292, 191]], // 克克洛斯 + 贝鲁卡
  [1013, [1, 243]], // 乌力 + 海主人
  [1014, [64, 292]], // 达克尔 + 克克洛斯
  [1015, [32, 221]], // 威威 + 克邦凯斯
  [1016, [51, 292]], // 龟之盾 + 克克洛斯
  [1017, [1, 51]], // 乌力 + 龟之盾
  [1018, [1, 64]], // 乌力 + 达克尔
  [1019, [14, 32]], // 布伊比 + 威威
  [1020, [72, 114]], // 呼拔拔 + 凯比特
  [1021, [1, 291]], // 乌力 + 火鸡
  [1022, [14, 243]], // 布伊比 + 海主人
  [1023, [32, 243]], // 威威 + 海主人
  [1024, [114, 241]], // 凯比特 + 邦奇
  [1025, [1, 41]], // 乌力 + 贝洛恩
  [1026, [1, 221]], // 乌力 + 克邦凯斯
  [1027, [14, 292]], // 布伊比 + 克克洛斯
  [1028, [14, 291]], // 布伊比 + 火鸡
  [1029, [32, 292]], // 威威 + 克克洛斯
  [1030, [11, 191]], // 布比 + 贝鲁卡
  [1031, [14, 191]], // 布伊比 + 贝鲁卡
  [1032, [192, 191]], // 贝鲁伊卡 + 贝鲁卡
  [1033, [114, 811]], // 凯比特 + 朵巴奈特
]);
const fusionNpcs = [...npcByArg.entries()].filter(([rel]) => /petfusion\.arg$/.test(rel)).flatMap(([, n]) => n);
// 同名同造型合并时，战斗模板可能盖过有获取途径的任务奖励（左迪洛斯 105 / 302）。
for (const b of baseMap.values()) {
  const key = `${b.name}|${b.gfx}`;
  const prev = petByKey.get(key);
  if (prev?.ride && !petZones.has(key) && !howByTemp.has(prev.no) && b.petFlg && howByTemp.has(b.no)) {
    petByKey.set(key, b);
  }
}
let ogCount = 0;
for (const [k, b] of petByKey) {
  // 雷尔解封的 24 个克隆人形态仅供剧情使用。
  if (b.no >= 2101 && b.no <= 2216 && (b.no - 2101) % 5 === 0) { notPetCount++; continue; }
  const rawList = petZones.get(k) ?? [];
  const sp = specialNames.has(b.name);
  if (sp && !SP.enabled && b.no !== 36) continue;
  if (!sp && !OG.temps[b.no] && !habitats.has(b.no) && !rewards.has(b.no) && !rawList.length && !howByTemp.get(b.no)?.length && (NOT_PET_NAMES.has(b.name) || fightOnly.has(b.no))) { notPetCount++; continue; }
  if (sp) spCount++;
  const og = OG.temps[b.no];
  if (og) {
    ogCount++;
    // 交换所、使者那段事件会被上面 a) 扫成「找…做事件」，下面写得更清楚，去掉
    if (howByTemp.has(b.no)) howByTemp.set(b.no, howByTemp.get(b.no).filter((h) => !/^找(神社交换所|精灵王的使者)/.test(h.text)));
    const shrineLv = ({"231":50,"1072":50,"311":100,"732":100,"750":100,"1082":100,"1089":100,"811":50,"148":100,"1058":100,"1059":50,"126":100,"902":50,"901":100,"903":50,"904":100,"1057":50,"1097":50,"335":100,"1060":100,"968":100,"1056":100,"768":50,"125":50,"149":100,"179":50,"129":50,"80":50,"118":50,"89":100,"1233":50,"1235":50,"1232":100,"910":50,"965":50,"1254":100,"1253":100,"1133":100,"1075":50,"1076":100,"1049":100,"813":100,"725":100,"55":100,"56":100,"1278":100,"1277":100,"135":100,"136":100,"1182":100,"1177":100,"4009":100,"4010":100,"4011":100})[b.no];
    for (const o of og) {
      const gate = CN_TRANS[b.no === 813 ? 1 : o.trans] + '转' + (shrineLv ? shrineLv + '级' : '') + '起';
      if (o.kind === 'card') {
        addHow(b.no, { kind: 'npc', source: '来吉卡', trans: o.trans, axe: o.axe || undefined, text: `野外可捕捉怪不限等级，有机会掉通用来吉卡。通用卡${o.series ? "或旧" + o.series + "卡" : ""}拿到${ogVillage}「神社交换所」混抽，抽取1级宠（${gate}${o.axe ? "，需曾获得「很钝的斧」，解锁后永久有效" : ""}）`, fl: OG.exchanger[0], x: OG.exchanger[1], y: OG.exchanger[2] });
      } else if (o.kind === 'lot') {
        addHow(b.no, { kind: 'npc', source: '神社积分抽奖', trans: b.no === 813 ? 1 : o.trans, text: `萨村（110,28）签到领积分，神社（62,92）20分一抽，${gate}可抽到这只。${o.name ? `旧「${o.name}」仍可用。` : ""}`, fl: OG.exchanger[0], x: OG.exchanger[1], y: OG.exchanger[2] });
      } else if (b.no === 777) {
        addHow(b.no, { kind: 'npc', source: '使者赠送', trans: 5, text: '五转及以上、人物达到135级，找精灵王的使者（35,13）领取一次。留一个宠物空位，旧版已领不重复发放', fl: OG.trialFl, x: OG.messenger[0], y: OG.messenger[1] });
      } else if (o.kind === 'beast') {
        addHow(b.no, { kind: 'npc', source: '使者赠送', trans: o.trans, text: `${CN_TRANS[o.trans]}转起、140 级、做完天空之岛后，找${ogTrialMap}精灵王旁边的「精灵王的使者」，依次领圣兽（五转凯恩，六转美拉、菲奇亚），1 级`, fl: OG.trialFl, x: OG.messenger[0], y: OG.messenger[1] });
      } else if (o.kind === 'bull') {
        addHow(b.no, { kind: 'npc', source: '使者赠送', trans: o.trans, text: `四转后找${ogTrialMap}精灵王旁边的「精灵王的使者」直接领一只 1 级的布尔摩；每个号一只`, fl: OG.trialFl, x: OG.messenger[0], y: OG.messenger[1] });
      }
    }
  }
  // 脚本只能读出交付道具，补上多阶段任务的前置条件，保留实际发宠 NPC 坐标。
  const routes = howByTemp.get(b.no) ?? [];
  for (const h of routes) {
    if (b.no === 302 && h.fl === 812) h.text = '猜谜大师（44、47 号）：领到金布伊就再找 12 楼伊那多，取得会员证。认定场答对全部 100 题，将谜之箱子交给大师的弟子（32,24），获得 1 级左迪洛斯。';
    if (b.no === 274 && h.fl === 100) h.text = '完成卡坦的恐龙收集（35 号）后找卡坦（230,180）。第二轮先交火鸡和奇宝，再带火难的戒指交霍尔克和克克洛斯，四只宠都不限等级。';
    if (b.no === 303 && h.fl === 5511) h.text = '波拉岛「救孙女」（63 号）任务，找龙穴的龙王（17,12）领取。';
    if (b.no === 194 && h.fl === 5530) h.text = '完成波拉岛「救孙女」后接「四圣石」（64 号），收齐岳、涛、炎、岚四块圣石，交给海底洞窟的萨姆吉尔（28,8）。';
    if (b.no >= 161 && b.no <= 164) h.text = h.text.replace('做事件', '领取。零转、30 级以上且完成成人仪式，按人物造型发一只，仅限一次。');
  }
  if (b.no === 170) {
    howByTemp.set(170, [{ kind: 'npc', fl: 100, x: 642, y: 396, text: '老乌力神（萨伊那斯 642,396）完成两轮委托。未满三转先领三等签，三转后回来领乌力王。' }]);
  }
  // 六转赠宠和动物园饲料支线都不走上面的通用脚本。
  if (b.no === 203) addHow(b.no, { kind: 'npc', source: '转生赠送', trans: 6, text: '人物第六次转生时精灵王送（漆黑的洞窟地下 20 楼，32021 31,28）', fl: 32021, x: 31, y: 28 });
  if (b.no === 797) addHow(b.no, { kind: 'item', text: '伊甸园动物园任务（82 号）进行中时，从动物园库房第 6 个饲料筒拿「杂食性饲料二号」，带着在伊甸园南边（98~118,146~171）遇敌会出现，能抓', fl: 7000, x: 108, y: 158 });
  if (b.no === 36 || rawList.some(z => z.fl === 7025)) {
    addHow(b.no, { kind: 'npc', entrance: true, text: '饲养丛林入口：完成动物园跑掉的动物后，找伊甸动物园看守员（7001，39,5），不限时，可反复进入。', fl: 7001, x: 39, y: 5 });
  }
  const habitat = habitats.get(b.no);
  if (habitat) {
    const [level, task, fl, x, y, questId, questBit] = habitat;
    const gate = level ? CN_TRANS[level] + '转起，' : '';
    addHow(b.no, { kind: 'item', text: `${gate}${task}（${fl}，${x},${y}）可反复抓 1 级宠`, fl, x, y, questId, questBit, questTrans: level });
  }
  const minTrans = catchTrans.get(b.no) ?? habitat?.[0];
  for (const h of routes) if (minTrans && h.source === '剧情战斗') h.trans = minTrans;
  const questPet = [182, 184, 294, 303].includes(b.no);
  if (questPet) {
    const tip = b.no === 303 ? '零转可领救孙女任务奖励。' : '零转可抓来交任务或委托。';
    addHow(b.no, { kind: 'npc', text: tip + '新获得的需一转才能出战，原有宠物的出战条件不变。' });
  }
  if (earlyGifts.has(b.no)) {
    const tip = b.no === 1042 ? '零转时随队获得经验，练到 50 级可交任务。' :
      b.no === 905 ? '零转可抓雷尔胖交动物园任务，等级不限。' : '满足原条件即可领取奖励。';
    addHow(b.no, { kind: 'npc', text: tip + '未满一转不能出战或骑乘。' });
  }
  if (catchTrans.has(b.no) && (rawList.length || howByTemp.get(b.no)?.some(h => h.kind === 'item'))) addHow(b.no, { kind: 'npc', text: `所有捕捉地点均要求人物${CN_TRANS[minTrans]}转，仍需满足原地图和道具条件。` });
  let reward;
  if (rewards.has(b.no)) {
    const [percent, trans, enemy] = rewards.get(b.no);
    if (enemyAll.get(enemy)?.tempNo !== b.no) throw new Error(`图鉴奖励怪号不匹配 ${b.name} ${enemy}`);
    reward = { percent, trans, enemy };
    addHow(b.no, { kind: 'npc', source: '图鉴奖励', trans, text: `图鉴奖励：${CN_TRANS[trans]}转起，点亮 ${percent}% 可领 1 级${b.name}，每角色一次。` });
  }
  const tg = transGift.get(b.no);
  const tgSame = tg && new Set(tg.ws.map((w) => w.replace(/^.*出生的/, ''))).size === 1 && tg.ws.length > 1;
  if (tg) addHow(b.no, { kind: 'npc', source: '转生赠送', byVillage: tg.turns, text: `转生时${npcText(tg.npc)}送：${tgSame ? `不管哪个村出生，${tg.ws[0].replace(/^.*出生的/, '')}` : tg.ws.join('、')}转生`, fl: tg.npc.fl, x: tg.npc.x, y: tg.npc.y });
  if (b.no >= 993 && b.no <= 1033 && fusionNpcs.length) {
    const n = fusionNpcs[0];
    const [main, sub] = fusionPairs.get(b.no).map(id => baseMap.get(id).name);
    addHow(b.no, { kind: 'npc', source: '宠物融合', text: `宠物融合：主宠${main}＋副宠${sub}（默认属性），找融合助手（${fusionNpcs.map((x) => `${mapNames.get(x.fl) ?? x.fl} ${x.x},${x.y}`).join('、')}）预览后确认，消耗亲本得到蛋，喂一次药孵化`, fl: n.fl, x: n.x, y: n.y });
  }
  // 同地图、同地标名且中心距离 <= 80 格的区域合并为一条，取机率更高那块的中心点，避免列表刷屏
  rawList.sort((a, b2) => b2.prob - a.prob || a.lvMin - b2.lvMin);
  const merged = [];
  for (const z of rawList) {
    // 12-16 老板：出 1 级的区域不跟别的合并——以前卡鲁它那村东南出 1 级贝鲁伊卡的那块（346~360,667~743）并进了旁边 16~20 级那块，
    // 「前往」带到 (349,753)，那里根本没有 1 级的
    const hit = merged.find((m) => m.fl === z.fl && m.label === z.label && Math.hypot(m.x - z.x, m.y - z.y) <= 80 && (m.lvMin === 1) === (z.lvMin === 1));
    if (hit) {
      hit.lvMin = Math.min(hit.lvMin, z.lvMin);
      hit.lvMax = Math.max(hit.lvMax, z.lvMax);
      if (z.prob > hit.prob) { hit.prob = z.prob; hit.x = z.x; hit.y = z.y; }
    } else {
      merged.push({ fl: z.fl, x: z.x, y: z.y, label: z.label, lvMin: z.lvMin, lvMax: z.lvMax, prob: z.prob });
    }
  }
  merged.sort((a, b2) => b2.prob - a.prob || a.lvMin - b2.lvMin || a.fl - b2.fl);
  petsOut.push({
    no: b.no,
    name: b.name,
    gfx: b.gfx,
    attr: b.attr,
    get: b.get,
    ride: b.ride,
    rideNote: b.rideNote,
    init: b.init,
    lvup: b.lvup,
    base: b.base,
    rank: b.rank,
    zones: merged,
    how: howByTemp.get(b.no) ?? [],
    ...(reward ? { reward } : {}),
    ...(minTrans ? { minTrans } : {}),
    ...(questPet || earlyGifts.has(b.no) ? { deployTrans: 1 } : {}),
    ...(sp ? { special: SP.wild.includes(b.name) ? 1 : habitat ? 2 : 3 } : {}),
  });
}
petsOut.sort((a, b) => a.no - b.no);

const out = { floors: floorsOut, pets: petsOut };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
const wildCount = petsOut.filter((p) => p.zones.length > 0).length;
console.log(`官服送的宠 ${ogCount} 种写了拿法；特殊宠（个人设置）${SP.enabled ? `开着，${spCount} 种标了 special` : '关着，没列进图鉴'}；不是玩家宠、没放进图鉴 ${notPetCount} 种；写好 ${OUT}：${Object.keys(floorsOut).length} 张地图（${totalFloorEntries} 条），图鉴宠物 ${petsOut.length} 种（野外可抓 ${wildCount} 种，野外不出 ${petsOut.length - wildCount} 种）`);
