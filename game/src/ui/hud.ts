// 常驻界面（M6-1）：照原版 system/field.cpp（地图上的按钮）和 menu.cpp（底部菜单）摆方向 D 的高清图。
//   左上：裁短的石板 99120 + 不遇敌/原地遇敌/自动战斗/自动捉宠/选要抓的/点亮图鉴/回记录点/一键补血/快速旅行（12-17 老板：单机用不到的菜单、名片、组队、交易、摆摊拿掉，常用的放一排）
//   右上：按钮石板 26260 + 昼夜钟 + 静音/家族/精灵召唤/动作（rightUpPanelX = 504 + DISPLACEMENT_X，这里 DISPLACEMENT_X = 80；参战、决斗、? 拿掉）
//   底部：木条 26012 + 地圖、狀況、寵物、道具、任務（原郵件格）、相簿、系統（menu.cpp 的 TASK_BAR，锚点 (320, 468)，720 宽时居中在 360）
// 每个钮按原版的说明（ShowBottomLineString）在底部写一句；原版有、这边还没做的功能，点了在底部说“还没做”。
import { gameHour, syncGameTime } from '../world/daylight.ts';
import { noEnemy, noEnemyTip } from './no_enemy.ts';
import { meta, imgButton, touchTap, pic, showBottomLine, type ImgButton } from './skin.ts';

export interface HudActions {
  mute: () => void; hd: () => void;
  map: () => void; status: () => void; pets: () => void; items: () => void; mail: () => void; album: () => void; system: () => void;
  /** 左上「名片」钮：跟面朝的玩家交换名片 */
  card: () => void;
  quests: () => void; menu: () => void; party: () => void; trade: () => void;
  travel: () => void;
  refreshClock: () => void;
  setTime: (phase: 'day' | 'night') => void;
  /** 左上「家族」钮：没家族说“请先加入家族。”，有家族开家族菜单（原版 field.cpp FIELD_FUNC_CHANNEL） */
  family: () => void;
  /** 右上「精灵召唤」：自己当勇者、队里伙伴当使者（服务端补丁 0115） */
  angel: () => void;
  /** 右上「動作」钮：开关动作面板（自动战斗、原地遇敌，ui/action_panel.ts） */
  action: () => void;
  /** 右上「原地遇敌」快捷钮（12-11 老板：常用，放外面一点就切） */
  idle: () => void;
  cycleEncounter: () => void;
  heal: () => void;
  /** 不遇敌开关 */
  noEnemy: () => void;
  /** 自动战斗开关（12-17 从「動作」面板拆出来放右上） */
  autoBattle: () => void;
  /** 自动捉宠开关（12-17 拆到左上） */
  autoCatch: () => void;
  /** 「选要抓的」窗（12-17 老板：常用，放左上） */
  pickCatch: () => void;
  /** 「点亮图鉴」开关（12-17 老板：放左上） */
  dexCatch: () => void;
  /** 回记录点（12-17 老板要放外面，同系统窗里的「回记录点」） */
  record: () => void;
}

const RX = 504 + 80;   // 原版 rightUpPanelX（右边那组跟着右边走）
/** 昼夜钟露出来的窗：“?”钮（RX+115 锚点，图宽 28、偏移 -69 → 630~658）右边到画面右边 720 */
const CLOCK_L = 658, CLOCK_R = 720;
/** 石板 26260 上给天色留的洞（原版就是透明洞，左边圆弧、四角圆，石框一圈）：RX+54-82 起，图里 109~159、5.5~37.75 */
const HOLE_L = 665, HOLE_R = 715;
/** 太阳、月亮在接缝两边各占多宽（26117/26118 接缝两边的太阳连光芒约 14） */
const SUN_R = 15;

export class Hud {
  private root = document.createElement('div');
  private mute = document.createElement('button');
  private clock: HTMLDivElement;
  private clockHit = document.createElement('button');
  private clockMenu = document.createElement('dialog');
  private clockImgs: HTMLImageElement[] = [];
  private btn: Record<string, ImgButton> = {};
  private clockTimer = 0;
  private refreshClock = () => {};
  private lamp: HTMLImageElement;
  /** 左上、右上两组（原版 field.cpp drawFieldButtonFlag：开着任何菜单窗口时这两组都不画） */
  private field: HTMLElement[] = [];

  readonly actions: HudActions;
  constructor(host: HTMLElement, a: HudActions) {
    this.actions = a;
    this.root.id = 'hudLayer';
    this.root.hidden = true;
    host.appendChild(this.root);
    let fieldPart = true;
    const add = (el: HTMLElement) => { this.root.appendChild(el); if (fieldPart) this.field.push(el); return el; };
    const todo = (what: string) => () => showBottomLine(`${what}还没做（原版有，这一版先不开）。`);
    const b = (key: string, up: number, down: number | null, x: number, y: number, anchor: 'tl' | 'tr' | 'bc' | 'bar', label: string, tip: string, fn: () => void) => {
      this.btn[key] = add(imgButton(up, down, x, y, anchor, label, tip, fn)) as ImgButton;
      touchTap(this.btn[key]);
      if (anchor === 'tr') this.btn[key].classList.add('hud-tr');   // 右上那组：窄屏时整组往下挪一行（mobile.css）
      if (anchor === 'tl' || anchor === 'tr') this.btn[key].classList.add('hud-name');   // 12-17 老板：顶上的图标钮鼠标移上去在钮下面显示中文名
    };

    // ---- 左上 ----
    // 12-17 老板：单机用不到的菜单、名片、组队、交易、摆摊拿掉，换成常用的：回记录点、一键补血、自动捉宠；家族、精灵召唤、导师留着。
    // 保留石板和 Mail 热区，九个图标均匀排满第一行。
    add(pic(99120, 0, 0, 'tl'));
    const IC = (i: number) => 8 + i * 31;
    b('noenemy', 99121, 99122, IC(0), 5, 'tl', '不遇敌', noEnemyTip + '与原地遇敌互斥。', a.noEnemy);
    b('idle', 99123, 99124, IC(1), 5, 'tl', '原地遇敌', '原地遇敌（Shift+F）：点一下开关。F 轮换不遇敌、原地遇敌、正常遇敌。', a.idle);
    b('auto', 99125, 99126, IC(2), 5, 'tl', '自动战斗', '自动战斗（G）：点一下开 / 关（同 PageUp/PageDown）。设定在「動作」面板里。', a.autoBattle);
    b('catch', 99131, 99132, IC(3), 5, 'tl', '自动捉宠', '自动捉宠（T）：点一下开 / 关，开着发金光。自动战斗且宠物未满 5 只时生效；抓什么在「動作」面板的「选要抓的」「点亮图鉴」里设。', a.autoCatch);
    b('pick', 99141, 99142, IC(4), 5, 'tl', '选要抓的', '选要抓的：列出当前地图会遇到的宠物，勾上就抓、抓到留着；还能设「点亮图鉴」。', a.pickCatch);
    b('dex', 99143, 99144, IC(5), 5, 'tl', '点亮图鉴', '点亮图鉴：点一下开 / 关，开着发金光。没勾的宠里图鉴还没有的就抓（不管几级），记进图鉴后自动放生；1 级的、特殊宠留着。要开着自动捉宠才抓。', a.dexCatch);
    b('record', 99127, 99128, IC(6), 5, 'tl', '回记录点', '回记录点：回到最后记录的村子（战斗中、当队员时不能回）。', a.record);
    b('heal', 99129, 99130, IC(7), 5, 'tl', '一键补血', '一键补血（B）：全队先吃肉、用耐久力回复药，再用精灵。缺血又缺气时才回气继续补血。战斗里不能用。', a.heal);

    const travelArt = meta(99145) && meta(99146);
    b('travel', travelArt ? 99145 : 99135, travelArt ? 99146 : 99136, IC(8), 5, 'tl', '快速旅行', '快速旅行（K）：前往已探索的村庄和伊甸。', a.travel);
    if (!travelArt) {
      this.btn.travel.classList.add('travel-pin');
      delete this.btn.travel.dataset.originalLabel;
    }

    // 信灯：有没读的信时在名片钮旁边一闪一闪（原版 field.cpp mailLamp：CG_FIELD_MAIL_LAMP 画在 (52,28)，1 秒亮 1 秒灭）
    this.lamp = add(pic(26107, 52, 28, 'tl', 'sk-pic mail-lamp')) as HTMLImageElement;
    // 12-17 老板：邮件不常用，底栏那格让给任务；点左上这盏「Mail」灯开名片和邮件
    // 灯平时是隐藏的（有信才闪），所以在石板上「Mail」那块字上放一个透明的点击区
    const mailHit = add(document.createElement('button')) as HTMLButtonElement;
    mailHit.id = 'mailHit'; mailHit.className = 'noskin'; mailHit.title = '名片和邮件'; mailHit.setAttribute('aria-label', '名片和邮件');
    mailHit.onclick = () => a.mail();
    mailHit.onpointerenter = () => showBottomLine('名片和邮件（单机基本用不到；有新信时这盏灯会闪）。');
    mailHit.onpointerleave = () => showBottomLine('');

    // ---- 右上：石板中间有个洞，昼夜钟画在石板下面，从洞里透出来 ----
    // 昼夜钟（原版 field.cpp drawTimeAnimeFlag）：四张 64×32 的天色图按昼夜配对，按时间往左滑，
    // 原版画两张（rightUpPanelX+104-X 和 +168-X），右边出了屏幕就看不见。太阳、月亮画在两张图的接缝上。
    // 12-11 老板：“?”钮把钟挡了一半——原来这边只放一张不滑，太阳正好卡在“?”钮底下。现在照原版滑，
    // 并且只在“?”钮右边那块窗里露出来（原版的条往左滑时会钻到按钮底下，高清按钮不透，看着像被挡）
    this.clock = add(document.createElement('div')) as HTMLDivElement;
    this.clock.className = 'sk-pic hud-clock hud-tr';
    const cs = this.clock.style;
    cs.position = 'fixed'; cs.overflow = 'hidden';
    // 盖满洞（y 5.5~37.75），上下边压在石框底下，不留缝
    cs.right = '0'; cs.top = 'calc(var(--u) * 4.75)';
    cs.width = `calc(var(--u) * ${CLOCK_R - CLOCK_L})`; cs.height = 'calc(var(--u) * 33.5)';
    for (let i = 0; i < 2; i++) {
      const im = document.createElement('img'); im.draggable = false; im.alt = '';
      Object.assign(im.style, { position: 'absolute', top: '0', width: 'calc(var(--u) * 64)', height: 'calc(var(--u) * 33.5)' });   // 32 高拉到 33.5（不到 5%），盖满洞
      this.clock.append(im); this.clockImgs.push(im);
    }
    this.drawClock();
    // 12-11 老板：天色图不能是直角一块硬贴在石板上。照原版：天色画在石板“下面”，只从石板的洞里透出来，
    // 石框（圆角）盖在天色边上。所以石板放在钟后面加（同一层，后加的在上）
    add(pic(26260, RX + 54, 33, 'tr', 'sk-pic hud-tr'));
    const hit = this.clockHit, menu = this.clockMenu;
    hit.className = 'noskin clock-hit hud-tr';
    // 首次任务回包有时晚于 HUD，按钮始终可打开，时间只认服务端确认。
    hit.type = 'button';
    hit.title = '切换昼夜（同服玩家一起生效）';
    hit.setAttribute('aria-label', hit.title);
    hit.setAttribute('aria-haspopup', 'dialog');
    add(hit);
    touchTap(hit);
    menu.className = 'clock-menu';
    menu.dataset.popup = '';
    menu.setAttribute('aria-label', '切换全服时间');
    menu.addEventListener('dismiss', () => menu.close());
    menu.onkeydown = e => e.stopPropagation();
    menu.onclick = e => { if (e.target === menu) menu.close(); };
    this.root.append(menu);
    for (const phase of ['day', 'night'] as const) {
      const option = document.createElement('button');
      option.className = 'noskin';
      option.textContent = phase === 'day' ? '白天' : '夜晚';
      option.onclick = () => {
        menu.close();
        if (hit.dataset.allowed === 'false') {
          showBottomLine('服务端尚未开放昼夜切换，请确认已更新并重启游戏服务。');
          return;
        }
        a.setTime(phase);
      };
      touchTap(option);
      menu.append(option);
    }
    const notice = document.createElement('div');
    notice.textContent = '同服玩家一起生效';
    menu.append(notice);
    hit.onclick = () => {
      if (menu.open) return;
      a.refreshClock();
      menu.style.top = hit.getBoundingClientRect().bottom + 4 + 'px';
      menu.showModal();
      this.drawClock();
    };
    const mute = this.mute;
    mute.type = 'button';
    mute.className = 'sk-ib hud-name hud-tr hud-mute';
    mute.style.right = 'calc(var(--u) * ' + (720 - (RX - 16) - 28) + ')';
    mute.setAttribute('aria-keyshortcuts', 'M');
    mute.innerHTML = `<svg viewBox="0 0 28 28" aria-hidden="true" fill="currentColor" stroke="#006e00" stroke-width=".8" stroke-linejoin="round">
      <path d="M5 10.5h3.6l5.2-4.3q.8-.6.8.5v14.6q0 1.1-.8.5l-5.2-4.3H5q-.7 0-.7-.7v-5.6q0-.7.7-.7Z"/>
      <path class="waves" d="M16.8 10.7a.95.95 0 0 1 1.5-1.2 7 7 0 0 1 0 9 .95.95 0 0 1-1.5-1.2 5.1 5.1 0 0 0 0-6.6ZM20 8a.95.95 0 0 1 1.5-1.2 11.3 11.3 0 0 1 0 14.4A.95.95 0 0 1 20 20a9.4 9.4 0 0 0 0-12Z"/>
      <path class="cross" d="m17 11 1.5-1.5 2.3 2.8 2.3-2.8 1.5 1.5-2.4 3 2.4 3-1.5 1.5-2.3-2.8-2.3 2.8L17 17l2.4-3Z"/>
    </svg><span></span>`;
    mute.onclick = a.mute;
    mute.onpointerenter = () => showBottomLine('音乐和音效一起静音或恢复（M）');
    mute.onpointerleave = () => showBottomLine('');
    touchTap(mute);
    add(mute);
    this.setMuted(false);

    b('channel', 99135, 99136, RX + 15, 5, 'tr', '家族', '家族功能。', a.family);
    b('angel', 99137, 99138, RX + 46, 5, 'tr', '精灵召唤', '精灵召唤：你当勇者、队里的伙伴当使者，接一个召唤任务（100 级以上，地水火风四条按你的进度挑一条）。', a.angel);
    b('act', 26115, 26116, RX + 68, 32, 'tr', '动作', '动作（O）：自动战斗设定、自动捉宠设定、停手血量、战斗速度等。', a.action);
    this.setNoEnemy(noEnemy.on);
    for (const key of ['act', 'pick', 'channel', 'menu']) this.setBtnOn(key, false);

    // ---- 底部菜单 ----
    fieldPart = false;
    add(pic(26012, 360, 468, 'bar', 'sk-pic bar-strip'));
    add(pic(26012, 360, 468, 'bar', 'sk-pic bar-strip bar-strip2'));   // 窄屏拆两排时下排的木条（平时不显示）
    const bar: [string, number, string, string, () => void][] = [
      ['map', 26150, '地图', '地图（J 或 Ctrl+M）：周围的地形和坐标。整张地图点哪走哪按 Tab。', a.map],
      ['status', 26152, '状况', '人物状况（C）：数值、加点。', a.status],
      ['pets', 26154, '宠物', '宠物（P）：出战、技能、骑乘。', a.pets],
      ['items', 26156, '道具', '道具（I）：装备、使用。', a.items],
      ['quests', 26158, '任务', '任务查询（Q）：现在可以干嘛、进行中、能接的任务。', a.quests],   // 12-17 老板：原来的「郵件」格改成任务（图重出成「任務」）
      ['album', 26160, '宠物图鉴', '宠物图鉴（L）：查宠物属性、出现地区，一键去抓。', a.album],
      ['system', 26162, '系统', '系统设定：登出、背景音乐、音效、画质。', a.system],
    ];
    for (const [k, g, label, tip, fn] of bar) {
      b('tb_' + k, g, null, 360, 468, 'bar', label, tip, fn);
      this.btn['tb_' + k].classList.add('bar-btn');
      if (k === 'quests') this.btn.tb_quests.classList.add('task-plank');
      this.setOpen(k, false);
      if (k === 'quests' || k === 'album' || k === 'system') this.btn['tb_' + k].classList.add('bar-r2');
    }
    // 恢复后台页面时，电脑可能休眠过，也可能错过同服玩家切换昼夜的广播。
    this.refreshClock = () => { if (!document.hidden && !this.root.hidden) a.refreshClock(); };
    document.addEventListener('visibilitychange', this.refreshClock);
    let lastTick = Date.now();
    this.clockTimer = window.setInterval(() => {
      const now = Date.now();
      if (now < lastTick || now - lastTick > 5000) this.refreshClock();
      lastTick = now;
      this.drawClock();
    }, 1_000);
  }

  syncClock(seconds: number, canSet?: boolean) {
    if (canSet !== undefined) this.clockHit.dataset.allowed = String(canSet);
    syncGameTime(seconds);
    this.drawClock();
  }

  private drawClock() {
    // 服务器一天 5400 秒。按服务端 getLSTime 的夜间条件（300 < hour <= 700），太阳和月亮各用一对原图。
    const hour = gameHour();
    const night = hour > 300 && hour <= 700;
    if (this.clockMenu.open) {
      this.clockMenu.children[0].setAttribute('aria-pressed', String(!night));
      this.clockMenu.children[1].setAttribute('aria-pressed', String(night));
    }
    const i0 = night ? 2 : 0, i1 = i0 + 1;
    const progress = night ? (hour - 301) / 400 : ((hour + 323) % 1024) / 624;
    const G = [26117, 26118, 26119, 26120];
    // 原版：两张的接缝（太阳/月亮就画在接缝上）从画面右边 720 滑到 657，一头一尾时太阳只露一半，
    // 贴在“?”钮边上像被挡住。这边让接缝只在窗中间那段滑（离两边各留 SUN_R），太阳、月亮任何时候都整个露出来
    // 天色在石板底下，只有洞（665~715）里看得见：接缝在洞里滑，离洞两边各留 SUN_R
    const seam = HOLE_R - SUN_R - progress * (HOLE_R - HOLE_L - 2 * SUN_R);
    const left0 = seam - 64 - CLOCK_L;
    // 右边那张往左压 0.5：屏幕缩放倍数不是整数时，两张并排会露出不到 1 像素的缝（透出后面的黑底，看着像太阳上一道线）
    [[G[i0], left0], [G[i1], left0 + 64 - 0.5]].forEach(([g, l], k) => {
      const im = this.clockImgs[k];
      const src = `/api/ui/${g}.png`;
      if (!im.src.endsWith(src)) im.src = src;
      im.style.left = `calc(var(--u) * ${l})`;
    });
  }

  show() { this.root.hidden = false; }
  hide() { this.clockMenu.close(); this.root.hidden = true; }
  /** 开关状态用亮度，按下图仅在按住时使用。 */
  setRewardReady(ready: boolean) { this.btn.tb_album.classList.toggle('reward-ready', ready); }
  setOpen(key: string, on: boolean) { this.btn['tb_' + key]?.setOn(on); }
  /** 开着菜单窗口时收起左上、右上两组（原版就是这样，窗口开在左上角也不会压着按钮） */
  setFieldVisible(v: boolean) { if (!v) this.clockMenu.close(); for (const e of this.field) e.hidden = !v; }
  /** 左上、右上的钮按下/弹起（开关窗开着时“菜单”保持按下） */
  setBtnOn(key: string, on: boolean) { this.btn[key]?.setOn(on); }
  /** 有没读的信：左上信灯闪，底部「郵件」钮也跟着闪 */
  setMailLamp(on: boolean) { this.lamp.classList.toggle('on', on); }
  /** 有升级点数没分：狀況钮发亮 */
  setHot(key: string, on: boolean) { this.btn['tb_' + key]?.classList.toggle('hot', on); }
  /** 「動作」钮上的开关标记：自动战斗开着左上角一个绿点，原地遇敌中钮发金光、点变金色一闪一闪 */
  /** 开关类的钮：开着发金光（自动战斗、原地遇敌、不遇敌、自动捉宠） */
  setLit(key: string, on: boolean) { this.setBtnOn(key, on); }
  setActMark(ai: boolean, idleOn: boolean) { this.setLit('auto', ai); this.setLit('idle', idleOn); }
  setMuted(muted: boolean) {
    this.mute.setAttribute('aria-pressed', String(muted));
    this.mute.setAttribute('aria-label', '静音');
    this.mute.querySelector('span')!.textContent = muted ? '恢复声音（M）' : '静音（M）';
  }
  setNoEnemy(on: boolean) {
    const button = this.btn.noenemy;
    button.setAttribute('aria-disabled', String(!noEnemy.available));
    button.setAttribute('aria-label', noEnemy.available ? '不遇敌' : noEnemyTip);
    this.setLit('noenemy', noEnemy.available && on);
  }
  destroy() { document.removeEventListener('visibilitychange', this.refreshClock); clearInterval(this.clockTimer); this.root.remove(); }
}
