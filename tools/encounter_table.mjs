// 每张地图可遇到的可捕捉宠物表 & 宠物图鉴数据（12-11 老板方案）。
// 从服务端 GBK 配置推算：
//   encount.txt（遇敌区：地图号、矩形坐标 x1,y1,x2,y2、遇敌率上限、组 1..10 及机率）
//   → group1.txt（遇敌组：跳过需要带特定道具才出现的活动组，取怪 1..10 及机率）
//   → enemy1.txt（怪物：编号、模板号、等级下限/上限、ENEMY_PETFLG 能否捕捉，参见 server/gmsv/include/enemy.h:81-91、char/enemy.c:1027）
//   → enemybase1.txt（宠物模板：名字、基础成长、捕捉基数 E_T_GET、地水火风、图号、E_T_PETFLG，参见 enemy.h:12-43、char/enemy.c:861,949）
//   → map/*.dat|*.bin（地图文件头 LS2MAP 地图名）+ map/mapwarp.txt（传送点地标，用于给大地图遇敌区命名）
//   → 骑宠表来自服务端 server/gmsv/char/char_base.c:54 ridePetTable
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

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = resolve(ROOT, process.env.SA_GMSV_DATA ?? 'upstream/_run/gmsv/data');
const OUT = resolve(ROOT, 'game/src/data/encounter.json');

const gbk = new TextDecoder('gbk');
const lines = (f) =>
  gbk.decode(readFileSync(resolve(DATA, f)))
    .split(/\r?\n/)
    .map((l) => l.split('#')[0])
    .filter((l) => l.trim());

// 骑宠集合（出处：server/gmsv/char/char_base.c:54 tagRidePetTable ridePetTable[296]）
const RIDE_PET_IDS = new Set([307, 308, 309, 310, 330, 331, 332, 333, 348, 349, 483, 1642, 1804, 1926]);
const RIDE_PET_GFX = new Set([
  100327, 100328, 100329, 100330, 100351, 100352, 100353, 100354,
  100369, 100370, 100396, 100904, 101177, 101178,
]);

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
  const ride = RIDE_PET_IDS.has(no) || RIDE_PET_GFX.has(gfx);
  baseMap.set(no, {
    no, name, gfx, attr, get, ride, init, lvup, base,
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
// p[1] GROUP_ID，p[2] GROUP_APPEARBYITEMID（非空且 != -1 为活动组，跳过），p[4..13] ENEMY_ID1..10，p[14..23] CREATEPROB1..10
const groupMap = new Map(); // gid -> [{ ...enemy, share }]
for (const l of lines('group1.txt')) {
  const p = l.split(',');
  const gid = +p[1];
  if (!gid || (p[2] !== '' && +p[2] !== -1)) continue;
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
    groupMap.set(gid, slots.map(({ e, prob }) => ({ ...e, share: prob / totalProb })));
  }
}

// ---------- 4. encount.txt ----------
// p[1] 地图号，p[2..5] x1,y1,x2,y2，p[7] 遇敌率上限(>0 才出怪)，p[10..19] 组 1..10，p[20..29] 机率 1..10
const rawZones = [];
const zoneCountByFloor = new Map();
for (const l of lines('encount.txt')) {
  const p = l.split(',').map((t) => t.trim());
  const fl = +p[1];
  if (!fl || !(+p[7] > 0)) continue;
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
  }
  if (!gSlots.length || !(gTotal > 0)) continue;
  const cx = Math.round((Math.min(x1, x2) + Math.max(x1, x2)) / 2);
  const cy = Math.round((Math.min(y1, y2) + Math.max(y1, y2)) / 2);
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
  for (const { list, prob } of z.gSlots) {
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

const petsOut = [];
for (const [k, b] of petByKey) {
  const rawList = petZones.get(k) ?? [];
  // 同地图、同地标名且中心距离 <= 80 格的区域合并为一条，取机率更高那块的中心点，避免列表刷屏
  rawList.sort((a, b2) => b2.prob - a.prob || a.lvMin - b2.lvMin);
  const merged = [];
  for (const z of rawList) {
    const hit = merged.find((m) => m.fl === z.fl && m.label === z.label && Math.hypot(m.x - z.x, m.y - z.y) <= 80);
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
    init: b.init,
    lvup: b.lvup,
    base: b.base,
    rank: b.rank,
    zones: merged,
  });
}
petsOut.sort((a, b) => a.no - b.no);

const out = { floors: floorsOut, pets: petsOut };
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
const wildCount = petsOut.filter((p) => p.zones.length > 0).length;
console.log(`写好 ${OUT}：${Object.keys(floorsOut).length} 张地图（${totalFloorEntries} 条），图鉴宠物 ${petsOut.length} 种（野外可抓 ${wildCount} 种，野外不出 ${petsOut.length - wildCount} 种）`);
