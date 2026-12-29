import { SE_TABLE } from './se_table.ts';
import { skey } from './store.ts';
// 声音：原版背景音乐和音效由素材服务提供，神社短音效随网页打包。
// 哪段音乐、哪个音效对应什么，照原版客户端源码（system/t_music.cpp 的 bgm_tbl、systeminc/sndcnf.h、oft/oft.cpp）。

// 原版 bgm_tbl：编号 -> 文件名、音量（0~127）
const BGM: Record<number, [string, number]> = {
  0: ['sabgm_s0', 110], 1: ['sabgm_s1', 120], 2: ['sabgm_s1', 105], 3: ['sabgm_t1', 127], 4: ['sabgm_t0', 95],
  5: ['sabgm_b0', 122], 6: ['sabgm_b1', 122], 7: ['sabgm_d0', 120], 8: ['sabgm_d1', 105], 9: ['sabgm_d2', 100],
  10: ['sabgm_f0', 127], 11: ['sabgm_f1', 100], 12: ['sabgm_b3', 110], 13: ['sabgm_b2', 110], 14: ['sabgm_b4', 110],
  15: ['sabgm_f2', 110], 16: ['sabgm_t2', 110], 17: ['sabgm_t3', 110], 18: ['sabgm_t4', 110], 19: ['sabgm_t5', 110],
  20: ['sabgm_t6', 110], 21: ['sabgm_t7', 110], 22: ['sabgm_t8', 110], 23: ['sabgm_t9', 110], 24: ['sabgm_t10', 110],
};
// 地图里看不见的“音乐格”（地表或物件编号 40~55）-> 音乐编号（原版 play_map_bgm）
const MAP_TONE: Record<number, number> = {
  40: 4, 41: 3, 42: 7, 43: 8, 44: 9, 45: 10, 46: 11, 47: 15, 48: 16, 49: 21, 50: 17, 51: 18, 52: 19, 53: 20, 54: 22, 55: 23,
};
// 音效：用途 -> [文件名, 音量]（编号见 sndcnf.h）
const SE: Record<string, [string, number]> = {
  click: ['sas_17', 85],     // 217 按钮（原版用得最多的一声）
  shrine_tick: ['shrine_tick', 97],
  shrine_stop: ['shrine_stop', 112],
  shrine_unlock: ['shrine_unlock', 113],
  shrine_box: ['shrine_box', 100],
  shrine_jackpot: ['shrine_jackpot', 106],
  shrine_lot: ['shrine_lot', 104],
  open: ['sas_02', 80],      // 202 开窗口
  ok: ['sas_03', 75],        // 203 确定
  no: ['sas_20', 60],        // 220 不行、点不了
  encounter: ['sas_15', 82], // 215 进战斗（原版 process.cpp 战斗开始时放）
  hit: ['sad_01', 85],       // 250 空手打中（play_damage 的默认）
  crit: ['sad_03', 95],      // 252 会心一击
  dodge: ['sap_08', 80],     // 8 闪开
  throw: ['sap_05', 85],     // 5 扔出捕捉
  capture: ['sas_16', 110],  // 216 收服成功
  levelup: ['sas_11', 65],   // 211 升级（原版 menu.cpp 战斗结算窗：有人升级放 211，没有放 202；状况窗点 UP! 加点也是 211）
  close: ['sas_03', 75],     // 203 关窗口（原版底部菜单开窗 202、关窗 203，不再放 217）
  heal: ['sam_03', 90],      // 102 回复
  magic: ['sam_01', 90],     // 100 精灵
};

const KEY = skey('sa.audio');
const LAST_BGM = skey('sa.lastBgm');   // 上次在地图上放的那首（原版存在 map\\bgm*.dat，进游戏先放它）
const TITLE_BGM = 2;                   // 原版拿到角色列表、进选人画面时放 2 号（login.cpp selectCharacterProc）
const BGM_BOOST = 4;   // 见 ensure() 里的说明

/** 照原版系统设定（menu.cpp systemWndNo 3/4、t_music.cpp）：
 *  bgm、se 是音量 0~15；stereo 是音效立体声/单声道；
 *  pitch 是每首背景音乐的“节奏”（-8~+8，原版按半音改播放频率，存每首自己的） */
interface Settings { muted: boolean; bgm: number; se: number; stereo: boolean; pitch: Record<number, number> }
// 音量 15 时的实际大小（原来调好的默认响度：总 0.7 × 音乐 0.6 / 音效 0.8）
const MASTER = 0.7, MUSIC_FULL = 0.6, SE_FULL = 0.8;

export class Sound {
  private ctx: AudioContext | null = null;
  private masterGain!: GainNode; private musicGain!: GainNode; private seGain!: GainNode;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private bgmNode: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private bgmRequest = 0;
  private bgmNo = -1;          // 现在放的
  private wantBgm = -1;        // 该放的（还没解锁声音时先记着）
  mapBgm = -1;                 // 当前地图的音乐（打完仗回到这首）
  settings: Settings = { muted: false, bgm: 15, se: 15, stereo: true, pitch: {} };
  onChange: () => void = () => {};

  constructor() {
    try {
      const o = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      for (const k of ['bgm', 'se'] as const) {
        if (Number.isInteger(o[k])) this.settings[k] = Math.min(15, Math.max(0, o[k]));
      }
      this.settings.muted = o.muted === true;
      if (typeof o.stereo === 'boolean') this.settings.stereo = o.stereo;
      if (o.pitch && typeof o.pitch === 'object') this.settings.pitch = o.pitch;
    } catch { /* 用默认 */ }
    // 浏览器规定要用户先点一下页面才能出声
    // 同一网站同时开了两个窗口时，最近操作的窗口接管声音。
    const mobile = matchMedia('(pointer: coarse)').matches;
    const channel = mobile && 'BroadcastChannel' in window ? new BroadcastChannel('sa.sound') : null;
    const pause = () => { if (this.ctx) void this.ctx.suspend().catch(() => {}); };
    if (channel) channel.onmessage = pause;
    const unlock = () => {
      if (document.hidden) return;
      const ctx = this.ensure();
      if (ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => {});
      channel?.postMessage('active');
    };
    window.addEventListener('touchend', unlock, { capture: true, passive: true });
    const visible = () => { if (this.ctx && !document.hidden) unlock(); };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && mobile) pause(); else visible();
    });
    window.addEventListener('pagehide', pause);
    window.addEventListener('pageshow', visible);
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
  }

  get unlocked() { return !!this.ctx && this.ctx.state === 'running'; }
  get playingBgm() { return this.bgmNo; }

  private ensure() {
    if (this.ctx) return this.ctx;
    this.ctx = new AudioContext();
    // 原版音乐文件录得很轻（实测比音效小 20 分贝左右），音乐整体放大 BGM_BOOST 倍；
    // 最后接一个限幅器，音量拉满时也不会爆音
    const limiter = this.ctx.createDynamicsCompressor();
    limiter.threshold.value = -6; limiter.knee.value = 6; limiter.ratio.value = 12;
    limiter.attack.value = 0.003; limiter.release.value = 0.25;
    limiter.connect(this.ctx.destination);
    this.masterGain = this.ctx.createGain(); this.masterGain.connect(limiter);
    this.musicGain = this.ctx.createGain(); this.musicGain.connect(this.masterGain);
    this.seGain = this.ctx.createGain(); this.seGain.connect(this.masterGain);
    this.applyVolumes();
    if (this.wantBgm >= 0) { const n = this.wantBgm; this.wantBgm = -1; this.playBgm(n); }
    return this.ctx;
  }

  toggleMute() { this.set({ muted: !this.settings.muted }); }

  set(p: Partial<Settings>) {
    Object.assign(this.settings, p);
    try { localStorage.setItem(KEY, JSON.stringify(this.settings)); } catch { /* 无痕模式 */ }
    this.applyVolumes();
    this.onChange();
  }

  private applyVolumes() {
    if (!this.ctx) return;
    const s = this.settings, t = this.ctx.currentTime;
    const adjust = (param: AudioParam, value: number) => {
      const current = param.value;
      param.cancelScheduledValues(t);
      param.setValueAtTime(value === 0 ? 0 : current, t);
      param.linearRampToValueAtTime(value, t + 0.03);
    };
    adjust(this.masterGain.gain, s.muted ? 0 : MASTER);
    adjust(this.musicGain.gain, MUSIC_FULL * s.bgm / 15);
    adjust(this.seGain.gain, SE_FULL * s.se / 15);
    // 单声道：音效合成一路再出（原版 stereo_flg 只管音效）
    this.seGain.channelCount = s.stereo ? 2 : 1;
    this.seGain.channelCountMode = s.stereo ? 'max' : 'explicit';
    if (this.bgmNode) adjust(this.bgmNode.src.playbackRate, this.rate(this.bgmNo));
  }

  private load(kind: 'bgm' | 'se', name: string): Promise<AudioBuffer | null> {
    const key = `${kind}/${name}`;
    let p = this.buffers.get(key);
    if (!p) {
      const ctx = this.ensure();
      p = fetch(name.startsWith('shrine_') ? `/${name}.wav` : `/api/sound/${key}.wav`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b)).catch(() => { this.buffers.delete(key); return null; });   // 失败不缓存，下次再取
      this.buffers.set(key, p);
    }
    return p;
  }

  private stopLoop() {
    const old = this.bgmNode;
    this.bgmNode = null;
    if (old) { old.gain.disconnect(); old.src.stop(); }
  }

  /** 先断开旧曲，避免手机切图、进战斗时两个循环同时出声。 */
  playBgm(no: number) {
    if (!BGM[no] || no === this.bgmNo) return;
    if (!this.ctx) { this.wantBgm = no; return; }
    const request = ++this.bgmRequest;
    this.bgmNo = no;
    const [name, vol] = BGM[no];
    this.stopLoop();
    void this.load('bgm', name).then((buf) => {
      if (request !== this.bgmRequest) return;   // 快速切图后又回到同一首，旧请求不能再开一条循环
      if (!buf && this.bgmNo === no) {   // 没取到（素材服务在重启之类）：5 秒后再试，还是这首才放
        this.bgmNo = -1;
        setTimeout(() => { if (request === this.bgmRequest && this.bgmNo === -1) this.playBgm(no); }, 5000);
        return;
      }
      if (!buf || !this.ctx || this.bgmNo !== no) return;
      const src = this.ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.playbackRate.value = this.rate(no);
      const gain = this.ctx.createGain(); gain.gain.value = 0;
      gain.gain.setTargetAtTime((vol / 127) * BGM_BOOST, this.ctx.currentTime, 0.3);
      src.connect(gain); gain.connect(this.musicGain); src.start();
      this.bgmNode = { src, gain };
    });
  }

  /** 第 no 首的播放速度：节奏每档一个半音（原版 freq_tbl[37 + pitch]） */
  private rate(no: number) { return Math.pow(2, (this.settings.pitch[no] ?? 0) / 12); }
  /** 现在这首的节奏（系统设定“背景音乐”窗里显示和调） */
  get pitch() { return this.settings.pitch[this.bgmNo] ?? 0; }
  setPitch(v: number) { if (this.bgmNo >= 0) this.set({ pitch: { ...this.settings.pitch, [this.bgmNo]: v } }); }

  /** 停止背景音乐（断线时，原版 fade_out_bgm） */
  stopBgm() {
    this.bgmRequest++;
    this.stopLoop(); this.bgmNo = -2; this.wantBgm = -1;
  }

  /** 登录、选人、建角色画面的音乐 */
  titleBgm() { this.playBgm(TITLE_BGM); }

  /** 刚进游戏：先放上次地图上的那首（没有就放村庄的 4 号），等看到音乐格再换。
   *  这样一上线就在没有音乐格的室内图（医院、商店）里也有音乐，原版也是这么做的 */
  enterWorld() {
    if (this.mapBgm >= 0) { this.playBgm(this.mapBgm); return; }   // 地图先到、已经认出音乐格了
    let no = 4;
    try { const v = localStorage.getItem(LAST_BGM); if (v !== null && BGM[Number(v)]) no = Number(v); } catch { /* 用默认 */ }
    this.mapBgm = no;
    this.playBgm(no);
  }

  /** 地图上看到了音乐格（40~55）：换成这张图的音乐 */
  mapTone(tone: number) {
    const no = MAP_TONE[tone];
    if (no === undefined || no === this.mapBgm) return;
    this.mapBgm = no;
    try { localStorage.setItem(LAST_BGM, String(no)); } catch { /* 无痕模式 */ }
    if (!this.inBattle) this.playBgm(no);
  }

  private inBattle = false;
  /** 进战斗：普通战斗 5 号，某些区域（地图音乐 15~21）用 12 号；boss 战 6 / 13 号（原版 battle_proc.cpp） */
  battleStart(boss = false) {
    this.inBattle = true;
    this.play('encounter');
    const special = this.mapBgm >= 15 && this.mapBgm <= 21;
    this.playBgm(boss ? (special ? 13 : 6) : (special ? 12 : 5));
  }
  battleEnd() {
    this.inBattle = false;
    if (this.mapBgm >= 0) this.playBgm(this.mapBgm);
  }

  /** 放一个音效 */
  /** 放过的音效个数：按钮的“咔”(217) 等一拍再放，这一拍里按钮自己放了别的音效（开关窗、加点、用道具……）就不放“咔”（原版这些钮只放自己那声） */
  seq = 0;
  play(kind: string) { const se = SE[kind]; if (se) this.playSe(se); }
  /** 按原版编号放音效（战斗演出用，play_se(编号)，编号表 se_table.ts） */
  playNo(no: number) { const se = SE_TABLE[no]; if (se) this.playSe(se); }
  private playSe([name, vol]: [string, number]) {
    this.seq++;
    // 测试脚本看放了哪些音效（最近 50 个文件名）
    const log = ((window as unknown as { __seLog?: string[] }).__seLog ??= []); log.push(name); if (log.length > 50) log.shift();
    if (!this.ctx || this.ctx.state !== 'running') return;
    void this.load('se', name).then((buf) => {
      if (!buf || !this.ctx) return;
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const g = this.ctx.createGain(); g.gain.value = vol / 127;
      src.connect(g); g.connect(this.seGain); src.start();
    });
  }
}
