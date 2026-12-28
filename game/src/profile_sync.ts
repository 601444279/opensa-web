import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/ciphers/utils.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';
import { skey, dexKey, selectRole } from './store.ts';

type Snapshot = { team: (string|null)[]; lists: string[][]; track: string|null; history?: [string,string][]; rion?: string|null; hometown?: string|null; guide?: number[] };
const enc = new TextEncoder();
const dec = new TextDecoder();
let active: { flush: () => Promise<void>; ticket: string; character: string } | undefined;

async function request(data: object) {
  const r = await fetch('/profile-sync', {method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify(data), keepalive: "box" in data, signal:AbortSignal.timeout(6000)});
  if (r.status === 403) throw new Error('无法验证角色同步资料。若改过密码，请保留原设备的游戏数据。');
  if (!r.ok) throw new Error(r.status === 404 ? '请先在 Mac 登录一次这个角色，再从手机进入。' : '队伍同步失败，请检查本机游戏服务。');
  return r.json();
}

async function deriveKey(password: Uint8Array, id: Uint8Array) {
  const fallback = () => scryptAsync(password, id, {N:65536, r:8, p:1, dkLen:64});
  if (typeof Worker === 'undefined') return fallback();
  let worker: Worker;
  try {
    worker = new Worker(new URL('./profile_key.worker.ts', import.meta.url), { type: 'module' });
  } catch { return fallback(); }
  try {
    return await new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('队伍解密超时')), 12000);
      worker.onmessage = e => { clearTimeout(timer); resolve(e.data); };
      // 部分浏览器禁用模块 Worker，沿用相同参数分时计算。
      worker.onerror = e => { e.preventDefault(); clearTimeout(timer); worker.terminate(); resolve(fallback()); };
      worker.postMessage({password, id});
    });
  } finally { worker.terminate(); }
}

// 浏览器保存的队伍和图鉴先合并，再创建伙伴管理器。角色本身仍只在游戏服保存。
export async function linkProfile(owner: string, character: string, password: string) {
  active = undefined;
  const phone = location.port === '5181';
  if (!phone && location.port !== '5180') return;
  selectRole(owner,character);
  const id = enc.encode(JSON.stringify(['stoneage-profile-v1',owner,character]));
  const bytes = await deriveKey(enc.encode(password), id);
  const ticket = bytesToHex(bytes.subarray(0,32)), key = bytes.subarray(32);
  const team = [1,2,3,4].map(i => skey(`sa.companion${i}.${owner}.${character}`));
  const reward = skey('sa.dexReward.'+character);
  const lists = [dexKey('sa.pokedexCaught'),dexKey('sa.pokedexSeen'),reward,reward+'.earnedCaught'];
  const track = 'sa.quest.track.'+character;
  const history = 'sa.quest.once.'+character;
  const rion = 'sa.rion.'+character;
  const hometown = 'sa.hometown.'+character;
  const guide = (lv:number) => 'sa.guide.lv'+lv+'.'+character;
  let inherited: (string|null)[] = [];
  const read = (): Snapshot => ({
    team: team.map((k,i) => {
      const value = localStorage.getItem(k);
      if (!value) return inherited[i] ?? null;
      const c = JSON.parse(value);
      return !phone || c.joined || c.levelInited ? value : inherited[i] ?? null;
    }),
    lists: lists.map(k => JSON.parse(localStorage.getItem(k) ?? '[]')),
    track: localStorage.getItem(track),
    history: JSON.parse(localStorage.getItem(history) ?? '[]'),
    rion: localStorage.getItem(rion),
    hometown: localStorage.getItem(hometown),
    guide: [10,30,80].filter(lv => localStorage.getItem(guide(lv)) === '1'),
  });
  const seal = (text:string) => {
    const nonce = randomBytes(24);
    return bytesToHex(nonce)+bytesToHex(xchacha20poly1305(key,nonce,id).encrypt(enc.encode(text)));
  };
  const open = (box:string) => {
    const raw = hexToBytes(box);
    return dec.decode(xchacha20poly1305(key,raw.slice(0,24),id).decrypt(raw.slice(24)));
  };
  const remote = await request({owner,character,ticket});
  let revision = remote.revision;
  let last = '';
  if (remote.box) {

    const saved: Snapshot = {team: JSON.parse(open(remote.team)), ...JSON.parse(open(remote.box))};
    last = JSON.stringify(saved);

    const here = read();
    inherited = saved.team;
    saved.team.forEach((value,i) => {
      if (!value) return;
      const prior = JSON.parse(here.team[i] ?? 'null');
      const incoming = JSON.parse(value);
      if ((prior?.joined || prior?.levelInited) && !incoming.joined && !incoming.levelInited) return;
      localStorage.setItem(team[i],value);
    });
    lists.forEach((k,i) => localStorage.setItem(k,JSON.stringify([...new Set([...saved.lists[i],...here.lists[i]])])));
    if (saved.hometown != null) localStorage.setItem(hometown, saved.hometown);
    for (const lv of saved.guide ?? []) localStorage.setItem(guide(lv), '1');
    if (saved.history !== undefined) localStorage.setItem(history, JSON.stringify(saved.history));
    if (saved.rion === null) localStorage.removeItem(rion);
    else if (saved.rion !== undefined) localStorage.setItem(rion, saved.rion);
    if (saved.track === null) localStorage.removeItem(track);
    else localStorage.setItem(track,saved.track);
  }
  let pending = false, again = false;
  async function flush() {
    if (pending) { again = true; return; }
    // 运行中清除站点数据后，不能把空队伍、空图鉴写回本机存档。
    if (!localStorage.getItem(skey('sa.dexMigrated'))) throw new Error('网站数据已清除，请重新登录。');
    const json = JSON.stringify(read());
    if (json === last) return;
    const {team, ...progress} = JSON.parse(json);
    const box = seal(JSON.stringify(progress));
    pending = true;
    try {
      revision = (await request({owner,character,ticket,revision,box,team:seal(JSON.stringify(team))})).revision;
      last = json;
    } finally { pending = false; }
    if (again) { again = false; await flush(); }
  }
  await flush();
  active = {flush,ticket,character};
}

export function watchProfile(warn: () => void) {
  if (!active) return;
  let warned = false;
  const save = () => active?.flush().catch(() => { if (!warned) warn(); warned = true; });
  // 当次登录创建伙伴后立即保存，不等第一次定时同步。
  queueMicrotask(save);
  const timer = window.setInterval(save, 2500);
  document.addEventListener('visibilitychange', save);
  window.addEventListener('pagehide', save);
  return () => {
    save();
    clearInterval(timer);
    document.removeEventListener('visibilitychange',save);
    window.removeEventListener('pagehide',save);
    active = undefined;
  };
}

export async function summonCompanion(owner:string, summon:object) {
  return active && (await request({owner,character:active.character,ticket:active.ticket,summon})).ok === true;
}
