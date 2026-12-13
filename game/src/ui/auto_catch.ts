// 自动捉宠（12-11 老板方案；原版没有，私服常见的功能）：
//   1. 开关和定向抓列表都存在本机，按账号/端口前缀区分（store.ts skey）。
//   2. 勾了任何一只宠：只抓勾了的（按 name + gfx 匹配，不限 1 级，但比人高 5 级以上服务端抓不了，见 server/gmsv/battle/battle_event.c:3707）；
//      一只都没勾：退回“抓 1 级宠”的老规则。
//   3. 战斗里的催眠、压血、捕捉决策在 battle.ts runAi()。
import { skey } from '../store.ts';
import { showBottomLine } from './skin.ts';
import ENCOUNTER_DATA from '../data/encounter.json' with { type: 'json' };

export interface EncounterEntry {
  name: string;
  gfx: number;
  lvMin: number;
  lvMax: number;
}

export interface PokedexZone {
  fl: number;
  x: number;
  y: number;
  label: string;
  lvMin: number;
  lvMax: number;
  prob: number;
}

export interface PokedexPet {
  no: number;
  name: string;
  gfx: number;
  /** [地, 水, 火, 风] 0~100 */
  attr: [number, number, number, number];
  /** 捕捉基数 E_T_GET（Df_Ge，见服务端 battle_event.c:3718），越大越好抓 */
  get: number;
  /** 是否在服务端 ridePetTable 里可骑乘（char_base.c:54） */
  ride: boolean;
  init: number;
  lvup: number;
  base: [number, number, number, number];
  rank: number;
  zones: PokedexZone[];
}

interface EncounterFile {
  floors: Record<string, EncounterEntry[]>;
  pets: PokedexPet[];
}

const DATA = ENCOUNTER_DATA as unknown as EncounterFile;
const ENCOUNTERS: Record<string, EncounterEntry[]> = DATA.floors ?? (ENCOUNTER_DATA as unknown as Record<string, EncounterEntry[]>);
export const POKEDEX_PETS: PokedexPet[] = DATA.pets ?? [];
const KEY_ON = 'sa.autoCatch1';
const KEY_TARGETS = 'sa.autoCatchTargets';

let on = false;
const targets = new Set<string>();
const listeners: (() => void)[] = [];

try { on = localStorage.getItem(skey(KEY_ON)) === '1'; } catch { /* 无痕模式 */ }
try {
  const raw = localStorage.getItem(skey(KEY_TARGETS));
  if (raw) {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) for (const k of arr) if (typeof k === 'string' && k.includes('|')) targets.add(k);
  }
} catch { /* 无痕模式或旧数据损坏 */ }

function notify() { for (const f of listeners) f(); }
function saveTargets() {
  try { localStorage.setItem(skey(KEY_TARGETS), JSON.stringify([...targets])); } catch { /* 无痕模式 */ }
  notify();
}

export const targetKey = (name: string, gfx: number) => `${name}|${gfx}`;

export const autoCatch = {
  get on() { return on; },
  set(v: boolean) {
    on = v;
    try { localStorage.setItem(skey(KEY_ON), v ? '1' : '0'); } catch { /* 无痕模式 */ }
    notify();
  },
  get targetCount() { return targets.size; },
  hasAnyTarget() { return targets.size > 0; },
  hasTarget(name: string, gfx: number) { return targets.has(targetKey(name, gfx)); },
  /** 战斗里认出是不是勾了的那种宠：同名同图就算 */
  matches(name: string, gfx: number) { return targets.has(targetKey(name, gfx)); },
  toggleTarget(name: string, gfx: number) {
    const k = targetKey(name, gfx);
    if (targets.has(k)) targets.delete(k); else targets.add(k);
    saveTargets();
  },
  /** 图鉴「一键去抓」用：把这只宠加进定向名单（已在名单里就不重复改） */
  addTarget(name: string, gfx: number) {
    const k = targetKey(name, gfx);
    if (!targets.has(k)) {
      targets.add(k);
      saveTargets();
    }
  },
  clearTargets() {
    if (!targets.size) return;
    targets.clear();
    saveTargets();
  },
  /** 某张地图会遇到的可捕捉宠物（来自 tools/encounter_table.mjs 生成的 encounter.json） */
  encountersOf(floor: number): EncounterEntry[] {
    return ENCOUNTERS[String(floor)] ?? [];
  },
  onChange(f: () => void) { listeners.push(f); },
};

export interface AutoCatchWindowDeps {
  currentFloor: () => number;
  floorName: (floor: number) => string;
}

/** 定向抓选宠石框小窗（从动作面板「选要抓的」打开）：列出当前地图可遇到的宠物，多选打勾 */
export class AutoCatchWindow {
  readonly box = document.createElement('div');
  private body = document.createElement('div');
  private deps: AutoCatchWindowDeps;

  constructor(host: HTMLElement, deps: AutoCatchWindowDeps) {
    this.deps = deps;
    this.box.id = 'autoCatchWin';
    this.box.className = 'panel sk-win';
    this.box.hidden = true;
    const t = document.createElement('div');
    t.className = 'title';
    t.textContent = '选要抓的宠';
    t.dataset.title = '选要抓的宠';
    this.body.className = 'sk-body';
    this.box.append(t, this.body);
    host.appendChild(this.box);
    autoCatch.onChange(() => { if (this.isOpen) this.render(); });
  }

  get isOpen() { return !this.box.hidden; }
  open() { this.box.hidden = false; this.render(); }
  close() { if (this.box.hidden) return; this.box.hidden = true; showBottomLine(''); }
  toggle() { if (this.isOpen) this.close(); else this.open(); }

  render() {
    const floor = this.deps.currentFloor();
    const mapName = this.deps.floorName(floor) || (floor ? `地图 ${floor}` : '未知地图');
    const list = autoCatch.encountersOf(floor);

    const head = document.createElement('div');
    head.className = 'ac-head';
    head.textContent = `当前地图：${mapName}${list.length ? `（${list.length} 种）` : ''}`;

    const hint = document.createElement('div');
    hint.className = 'ac-hint';
    hint.textContent = autoCatch.hasAnyTarget()
      ? `已勾 ${autoCatch.targetCount} 种：只抓勾了的（不超人+5 级），没勾的照常打`
      : '未勾选：默认只抓 1 级宠；勾上后只抓勾的宠';

    const listEl = document.createElement('div');
    listEl.className = 'ac-list';
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'ac-empty';
      empty.textContent = '这张地图没有可捕捉的野怪（到野外地图再选）';
      listEl.appendChild(empty);
    } else {
      for (const e of list) {
        const checked = autoCatch.hasTarget(e.name, e.gfx);
        const row = document.createElement('label');
        row.className = 'ac-row' + (checked ? ' lit' : '');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = checked;
        cb.onchange = () => autoCatch.toggleTarget(e.name, e.gfx);
        const nm = document.createElement('span');
        nm.className = 'ac-name';
        nm.textContent = e.name;
        const lv = document.createElement('span');
        lv.className = 'ac-lv';
        lv.textContent = e.lvMin === e.lvMax ? `Lv${e.lvMin}` : `Lv${e.lvMin}~${e.lvMax}`;
        row.append(cb, nm, lv);
        row.onpointerenter = () => showBottomLine(`${e.name}（${lv.textContent}）：勾上后自动捉宠只抓勾选的宠物。`);
        row.onpointerleave = () => showBottomLine('');
        listEl.appendChild(row);
      }
    }

    const foot = document.createElement('div');
    foot.className = 'ac-foot';
    if (autoCatch.hasAnyTarget()) {
      const clr = document.createElement('button');
      clr.type = 'button';
      clr.className = 'sk-opt noskin';
      clr.textContent = '全不选(抓1级)';
      clr.onclick = () => autoCatch.clearTargets();
      clr.onpointerenter = () => showBottomLine('清空所有勾选，退回默认“只抓 1 级宠”。');
      clr.onpointerleave = () => showBottomLine('');
      foot.appendChild(clr);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'sk-opt noskin aqua';
    close.textContent = '关　闭';
    close.onclick = () => this.close();
    foot.appendChild(close);

    this.body.replaceChildren(head, hint, listEl, foot);
  }
}
