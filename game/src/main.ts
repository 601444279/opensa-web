// 入口：登录表单 -> 联网会话 -> 画面。把会话的事件接到画面上，把画面的走路请求接到会话上。
import { sfx } from './sfx.ts';
import { loadPetBase } from './ui/petgrowth.ts';
import { skey } from './store.ts';
import './ui/errors.ts';   // 最先装上：页面报错只写进浏览器控制台（M4-7）
import './ui/skin.css';    // 方向 D 正式界面（M6）
import { loadSkin } from './ui/skin.ts';
import { Hud } from './ui/hud.ts';
import { SystemWindow } from './ui/windows.ts';
import { PokedexWindow } from './ui/pokedex.ts';
import { MailWindow } from './ui/mail.ts';
import { FamilyUI } from './ui/family.ts';
import { ProfessionUI } from './ui/profession.ts';
import { Session, LoginError, BTN } from './net/session.ts';
import type { CharSlot } from './net/session.ts';
import { CharScreen } from './ui/charmake.ts';
import { PetSkillShopUI } from './ui/petskillshop.ts';
import { World } from './world/world.ts';
import { DialogUI } from './ui/dialog.ts';
import { ChatUI } from './ui/chat.ts';
import { Panels } from './ui/panels.ts';
import { BattleUI } from './ui/battle.ts';
import { ShopUI } from './ui/shop.ts';
import { Sound } from './audio.ts';
import { PartyUI } from './ui/party.ts';
import { TradeUI } from './ui/trade.ts';
import { QuestPanel } from './ui/quest.ts';
import { Guide } from './ui/guide.ts';
import { escInstall, escIdle, escOpen, escRegister } from './ui/esc.ts';
import { MiniMap } from './ui/minimap.ts';
import { itoa62 } from './net/status.ts';
import { aiMode } from './ui/ai_mode.ts';
import { idle } from './ui/idle.ts';
import { ActionPanel } from './ui/action_panel.ts';
import { AutoCatchWindow } from './ui/auto_catch.ts';
import { quickHeal } from './ui/quick_heal.ts';
let doHeal: () => void = () => {};
import { aiSetting, AiSettingWindow, meatToDrop } from './ui/ai_setting.ts';
import { CompanionManager } from './companion/manager.ts';
import { CompanionUI } from './companion/panel.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const hud = $('hud'), msg = $('msg'), login = $('login'), form = $<HTMLFormElement>('loginForm');

await loadSkin();
const world = new World();
await world.init($('stage'));
world.onInfo = (t) => { hud.textContent = t; };
const sound = new Sound();
world.onMapTone = (t) => sound.mapTone(t);
sound.titleBgm();   // 登录页就开始放（浏览器要先点一下或按个键才出声，之后自动接上）
// 所有按钮点下去都有原版那声“咔”
// （系统设定里加减音量、节奏的选项自己出声：到头了是 220 号“不行”）
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest?.('button');
  if (!b || b.classList.contains('sk-vol')) return;
  // 回上一页、返回、取消、关闭这类钮原版放 203（关窗那声），其余 217
  const back = /^(回上一[页頁]|返回|取消|关闭|關閉|离开|離開)/.test(b.getAttribute('aria-label') || b.textContent || '');
  const n = sound.seq; setTimeout(() => { if (sound.seq === n) sound.play(back ? 'close' : 'click'); }, 0);
}, true);
sfx.no = (n) => sound.playNo(n);
/** 菜单窗开关的声音（原版 menu.cpp：开 202、关 203） */
const winSe = (open: boolean) => sound.play(open ? 'open' : 'close');
const dialog = new DialogUI(document.body);
// 开着的菜单窗口：有一个开着，左上、右上两组按钮就收起来（原版 field.cpp drawFieldButtonFlag）
const openWins = new Set<string>();
const markOpen = (k: string, open: boolean) => { if (open) openWins.add(k); else openWins.delete(k); hudBar?.setFieldVisible(openWins.size === 0); };
dialog.onOpenChange = (open) => { markOpen('dialog', open); world.frozen = open; if (open) idle.onWindow('有人跟你说话 / 弹出了对话'); if (open) sound.play('open'); else { lastTalkNpc = null; questUI?.refresh(); companionMgr?.onDialogClosed(); } };
const chat = new ChatUI(document.body);
// 小地图（右上角）和整张地图（Tab，点哪走哪）；带路的进展写进聊天框（M5-5）
const miniMap = new MiniMap(document.body, world);
miniMap.onPick = (x, y) => { pendingAutoIdle = false; const i = world.miniInfo(); if (i) void world.navigateTo(i.floor, x, y); };
miniMap.onNavigate = (floor, x, y, label) => { pendingAutoIdle = false; void world.navigateTo(floor, x, y, label); };
// 带路（12-11 老板：左下被“带路：去 …”刷屏）：走着的进展只在小地图下的追踪条里显示当前这一段，换段时改那一处；
// 到了、走不到、停了这种才在聊天里说一句，同样的话不连着说两遍
let navHide = 0, navLastChat = '', pendingAutoIdle = false;
world.onNav = (t, done) => {
  clearTimeout(navHide);
  questUI?.setNav(t);
  if (!t) { pendingAutoIdle = false; return; }
  if (done) {
    const wantIdle = pendingAutoIdle;
    pendingAutoIdle = false;
    if (t !== navLastChat) { chat.add(t); navLastChat = t; }
    navHide = window.setTimeout(() => questUI?.setNav(''), 3000);
    if (wantIdle && t.startsWith('到了：')) void idle.start();
  } else navLastChat = '';
};
void world.loadFloors();
(window as unknown as { __mini: MiniMap }).__mini = miniMap;
let questUI: QuestPanel | null = null;
escInstall();   // Esc 统一管，要最先装（ui/esc.ts）
const guide = new Guide(document.body);
let guideIn = false;
let hudBar: Hud | null = null;
let actionWin: ActionPanel | null = null;
let autoCatchWin: AutoCatchWindow | null = null;
let pokedexWin: PokedexWindow | null = null;
let openAiWin = () => {};
let sysWin: SystemWindow | null = null;
let lastWindowAt = 0;
/** 刚点过的 NPC（用于把接下来几秒内它通过聊天发来的说话也放进石框对话框） */
let lastTalkNpc: { name: string; at: number } | null = null;
const NPC_TALK_WINDOW_MS = 5000;
function matchNpcTalk(text: string, npcName: string): string | null {
  if (!npcName || !text.startsWith(npcName)) return null;
  const rest = text.slice(npcName.length);
  if (rest.startsWith('：') || rest.startsWith(':')) return rest.slice(1).trim();
  return null;
}
let panels: Panels | null = null;
let partyUI: PartyUI | null = null;
let tradeUI: TradeUI | null = null;
let mailWin: MailWindow | null = null;
let companionMgr: CompanionManager | null = null;
/** 最近一次收到的任务标记。服务端进游戏时就发，比伙伴管理器建好早，建好后要补一次（12-11 老板上线没出现去广场的指引） */
let lastQuestFlags: [number[], number[]] | null = null;
let companionUI: CompanionUI | null = null;
const battle = new BattleUI(document.body);
battle.mapShot = () => world.mapShot();
battle.onSound = (k) => { if (k === 'battleStart') sound.battleStart(); else if (k === 'bgmFade') sound.stopBgm(); else sound.play(k); };
battle.onBgm = (no) => { const old = sound.playingBgm; if (no >= 0) sound.playBgm(no); return old; };
battle.onSeNo = (n) => sound.playNo(n);
const shop = new ShopUI(document.body);
shop.onOpenChange = (open) => { markOpen('shop', open); winSe(open); world.frozen = open; if (open) idle.onWindow('开了商店'); };
let skillShop: PetSkillShopUI | null = null;
let familyUI: FamilyUI | null = null;
let profUI: ProfessionUI | null = null;
dialog.special = (w) => shop.handle(w) || (skillShop?.handle(w) ?? false) || (familyUI?.handle(w) ?? false) || (profUI?.handle(w) ?? false);
const battleLog: string[] = [];
(window as unknown as { __battleLog: string[] }).__battleLog = battleLog;

/** 连上、登录账号，把会话的事件接到画面上。返回账号下的角色 */
let session: Session;
async function connect(user: string, pass: string): Promise<CharSlot[]> {
  session = new Session({
    onSe: (no) => sound.playNo(no),
    onSelf: (p) => { void world.setSelf(p); companionMgr?.onOwnerSelf(); },
    onObjects: (o) => world.setObjects(o),
    onAction: (e) => world.applyAction(e),
    onRemove: (ids) => world.removeObjects(ids),
    onMapEvents: (m) => world.setMapEvents(m),
    onWindow: (w) => { lastWindowAt = performance.now(); lastTalkNpc = null; dialog.show(w); },
    onChat: (c) => {
      chat.add(c);
      if (lastTalkNpc && performance.now() - lastTalkNpc.at <= NPC_TALK_WINDOW_MS && !dialog.isServerWindow) {
        const spoken = matchNpcTalk(c.text, lastTalkNpc.name);
        if (spoken) dialog.showNpcTalk(lastTalkNpc.name, spoken);
      }
    },
    onQuestFlags: (end, now) => { lastQuestFlags = [end, now]; questUI?.setFlags(end, now); companionMgr?.onQuestFlags(end, now); },
    onStatus: (k) => {
      if (k === 'E') world.setEncounterRate(session.status.encounter.min, session.status.encounter.max);
      if (k === 'N') syncParty();
      if (k === 'F') partyUI?.render();
      panels?.render(k);
      if (k === 'K') pokedexWin?.recordPets(session.status.pets);
      if (k === 'P' || k === 'C') hudBar?.setHot('status', session.status.skillUpPoints > 0);
      if (k === 'I') questUI?.refresh();
      if (k === 'P') {
        const p = session.status.player;
        if (p.level) { if (!guideIn && p.name) { guideIn = true; guide.enter(p.name, p.level); } else guide.level(p.level); }
        questUI?.updateTracker();
      }
      if (shop.isOpen) shop.render();
      if (skillShop?.isOpen) skillShop.onStatus(k);
      if (k === 'S' || k === 'R' || k === 'P') profUI?.refresh();
      if (tradeUI?.isOpen && (k === 'I' || k === 'K' || k === 'P')) tradeUI.render();
    },
    onPetSkillResult: (ok) => { battleLog.push(`PS< ${ok}`); panels?.petSkillResult(ok); },
    onEncounterResult: (r, field) => {
      battleLog.push(`EN ${r} ${field}`);
      if (r > 0) { world.frozen = true; world.stopWalking(); world.clearOthers(); battle.start(field); } else world.frozen = false;
    },
    onBattle: (line) => { battleLog.push(line); battle.handle(line); },
    onBattleResult: (r) => { battleLog.push('RS ' + JSON.stringify(r)); battle.result(r); idle.onResult(r); },
    onPlaceSelf: (x, y, d) => { battleLog.push(`XYD ${x},${y}`); battle.leftByServer(); world.placeSelf(x, y, d); },
    onParty: (req, ok) => {
      // 离队（或队长解散）成功：清掉队伍，请服务端把真实位置发回来（跟着走时本地是自己推的）
      if (req === 0 && ok) { session.status.party = [null, null, null, null, null]; syncParty(); session.syncPos(); }
    },
    onTrade: (f) => { battleLog.push('TD ' + f.join('|')); tradeUI?.handle(f); },
    // 名片和邮件（M6-9）
    onAddressBook: (cards) => mailWin?.setBook(cards),
    onAddressCard: (i, c) => mailWin?.setCard(i, c),
    onMail: (i, f) => { battleLog.push(`MSG ${i} ${f.join('|')}`); mailWin?.receive(i, f); },
    // 家族、家族银行（FM 93）
    onFamily: (f) => { battleLog.push('FM< ' + f.join('|')); familyUI?.handleFM(f); },
    // 平时用职业技能（110）后服务端回的动画号：在自己头上放（原版 setCharMind）
    onSkillAnim: (no) => { battleLog.push('BS< ' + no); world.playMind(no); },
    onLog: (t) => { msg.textContent = t; },
    onClose: () => onDisconnect(),
  });
  const syncParty = () => {
    const ids = session.status.party.filter((m) => m).map((m) => itoa62(m!.id));
    world.setParty(ids.length > 1 ? ids : []);
    companionMgr?.onOwnerPartyChange();
  };
  (window as unknown as { __session: Session }).__session = session;
  world.onWalk = (x, y, d) => { session.walk(x, y, d); familyUI?.onWalk(); };
  // 玩家自己点地：挂机停、结算卡片收起（12-11 老板：点一下或走路立刻关）
  world.onUserMove = () => { pendingAutoIdle = false; idle.onUserMove(); battle.hideResult(); };
  // 点 NPC：先"看"它（会弹窗的 NPC 走这条），一小会儿没弹窗就对它说 hi（只认说话的 NPC 走这条，
  // 原版 system/pc.cpp 的 TalkToNPC 也是发 "hi"）
  world.onWarp = (ev, x, y) => session.event(ev, x, y);
  // 不发“请求遇敌”（EN）：这个服务端不收这条消息（遇敌由服务端在走路时判定），发一次记一次错，一个连接满 100 次会被踢下线（M4-7 查到）
  world.onEncounter = () => {};
  world.onLook = (d, npcName) => {
    const sentAt = performance.now();
    const name = npcName?.trim() ?? '';
    lastTalkNpc = name ? { name, at: sentAt } : null;
    session.look(d);
    setTimeout(() => { if (lastWindowAt < sentAt) session.talk('hi'); }, 700);
  };
  chat.onSend = (t) => session.talk(t);
  battle.onCommand = (c) => { battleLog.push('> ' + c); session.battleCommand(c); };
  battle.onEnd = () => {
    session.battleOut(); world.frozen = false; sound.battleEnd();
    // 自动战斗“其它功能·自动丢肉”（原版 battle_proc.cpp：发完 EO 就把身上的肉丢在脚下，不管是不是 AI 模式）
    if (aiSetting().dropMeat) for (const slot of meatToDrop(session.status.items)) session.dropItem(slot);
  };
  panels = new Panels(document.body, session.status);
  panels.onUseItem = (slot, target = 0) => { sound.playNo(212); session.useItem(slot, target); };   // 原版用道具 212
  panels.onMoveItem = (from, to) => session.moveItem(from, to);
  panels.onSkillUp = (stat) => { sound.playNo(211); session.skillUp(stat); };   // 原版状况窗点 UP! 211
  panels.onSelectPet = (no) => session.selectPet(no);
  panels.onPetState = (no, st) => session.petState(no, st);
  panels.onRenamePet = (no, name) => session.renamePet(no, name);
  panels.onSetTitle = (title) => session.setOwnTitle(title);
  panels.onPetSkill = (pet, skill, data) => { battleLog.push(`PS> ${pet}|${skill}|${data}`); session.petSkill(pet, skill, data); };
  panels.onRide = (no) => session.ride(no);
  loadPetBase();   // 宠物成长模板（/api/petbase.json）先拉好，宠物窗、选宠物窗打分要用
  dialog.pets = () => session.status.pets.map((p) => p && { name: p.freeName || p.name, level: p.level, maxHp: p.maxHp, pet: p });
  const toggleHd = () => { world.setHd(!world.hd); panels?.render('P'); };
  panels.extraButtons = [
    { label: () => '系统', click: () => sysWin?.toggle() },
    { label: () => (world.hd ? '画质：高清(H)' : '画质：原图(H)'), click: toggleHd },
  ];
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if ((e.key === 'h' || e.key === 'H') && t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA') toggleHd();
  });
  sound.onChange = () => { if (sysWin?.isOpen) sysWin.render(); };
  // 常驻界面（M6-1）：左上、右上按钮石板，底部菜单；新窗口：系统设定、名片/邮件、相簿
  sysWin = new SystemWindow(document.body, {
    hd: toggleHd, hdLabel: () => (world.hd ? '高清' : '原图'),
    sound: {
      get: () => ({ bgm: sound.settings.bgm, se: sound.settings.se, stereo: sound.settings.stereo, pitch: sound.pitch }),
      set: (p) => { const { pitch, ...rest } = p; if (Object.keys(rest).length) sound.set(rest); if (pitch !== undefined) sound.setPitch(pitch); },
      beep: (ok) => sound.play(ok ? 'click' : 'no'),
    },
    // 原地登出（原版 login.cpp charLogout）：发 CharLogout 0，服务端存档后断线，回开头画面；先把 inGame 放下，免得断线弹“与服务器切断连线”
    logout: () => { inGame = false; companionMgr?.destroy(); sound.playNo(206); session.charLogout(0); setTimeout(() => { session.close(); location.replace(location.pathname); }, 300); },   // 去掉网址里的自动登录参数，停在开头画面
    // 回记录点（原版 menu.cpp systemWndNo 1 → lssproto_CharLogout_send(1)）：服务端在战斗中、当队员时不让回，会自己在聊天里说
    recordPoint: () => session.charLogout(1),
    aiSetting: () => aiWin.open(),
  });
  // 一键补血（12-11 老板：平时先用精灵，再吃肉；ui/quick_heal.ts），B 键同（H 已是切画质）
  doHeal = () => void quickHeal({ status: session.status, inBattle: () => battle.active, useMagic: (slot, t) => session.useMagic(slot, t), useItem: (slot, t) => { sound.playNo(212); session.useItem(slot, t); }, say: (t) => chat.add(t) });
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'b' || e.key === 'B') doHeal();
  });
  idle.attach({
    world: { tile: () => world.idleTile(), canEncounter: (x, y) => world.idleCanEncounter(x, y), walkable: (x, y) => world.idleWalkable(x, y), walkTo: (x, y) => world.idleWalkTo(x, y), busy: () => world.idleBusy() },
    status: session.status, inBattle: () => battle.active, say: (t) => chat.add(t),
  });
  const aiWin = new AiSettingWindow(document.body, { magics: () => session.status.magics, se: (no) => sound.playNo(no) });
  mailWin?.box.remove();
  const mw = mailWin = new MailWindow(document.body, session.status);
  mw.onSendMail = (i, t) => { battleLog.push(`MSG> ${i} ${t}`); session.sendMail(i, t); };
  mw.onPetMail = (i, pet, item, t) => { battleLog.push(`PMSG> ${i} ${pet} ${item} ${t}`); session.petMail(i, pet, item, t); };
  mw.onDelete = (i) => session.deleteCard(i);
  mw.onLamp = (on) => hudBar?.setMailLamp(on);
  mw.onChat = (t) => chat.add(t);
  mw.onSe = (no) => sound.playNo(no);
  mw.inBattle = () => battle.active;
  (window as unknown as { __mail: MailWindow }).__mail = mw;
  familyUI?.closeAll();
  const fam = familyUI = new FamilyUI(document.body, session.status);
  fam.onFM = (m) => { battleLog.push('FM> ' + m); session.family(m); };
  fam.onReply = (w, sel, data) => session.windowReply(w, sel, data);
  fam.onChat = (t) => chat.add(t);
  fam.onSe = (no) => sound.playNo(no);
  fam.myName = () => session.selfName;
  fam.onOpenChange = (open) => { markOpen('family', open); hudBar?.setBtnOn('channel', fam.menuOpen); };
  (window as unknown as { __family: FamilyUI }).__family = fam;
  profUI?.close();
  const prof = profUI = new ProfessionUI(document.body, session.status);
  prof.onUse = (slot) => { battleLog.push('BS> ' + slot); session.battleSkill(slot); };
  prof.onReply = (w, sel, data) => session.windowReply(w, sel, data);
  prof.onSe = (no) => sound.playNo(no);
  prof.onOpenChange = (open) => markOpen('profession', open);
  panels.onProfession = () => prof.toggle();
  battle.prof = prof;
  (window as unknown as { __prof: ProfessionUI }).__prof = prof;
  pokedexWin?.box.remove();
  const pxWin = pokedexWin = new PokedexWindow(document.body);
  pxWin.onGoCatch = (pet, zone, autoIdle) => {
    pendingAutoIdle = autoIdle;
    void world.navigateTo(zone.fl, zone.x, zone.y, `${zone.label}（抓${pet.name}）`);
  };
  (window as unknown as { __pokedex: PokedexWindow }).__pokedex = pxWin;
  aiMode.mount(document.body);   // 右下“玩家模式/ＡＩ模式”，PageUp/PageDown 切换（原版 AI 模式）
  // 右上「動作」面板：自动战斗、原地遇敌开关（12-11 老板要的，ui/action_panel.ts）
  openAiWin = () => aiWin.open();
  if (!autoCatchWin) {
    autoCatchWin = new AutoCatchWindow(document.body, {
      currentFloor: () => world.miniInfo()?.floor ?? 0,
      floorName: (f) => world.floorName(f),
    });
  }
  if (!actionWin) {
    const w = new ActionPanel(document.body, () => openAiWin(), () => autoCatchWin?.open());
    actionWin = w;
    // 「動作」钮按下的样子跟着面板开关；钮上的标记跟着自动战斗、原地遇敌的开关
    w.onOpenChange = (open) => hudBar?.setBtnOn('act', open);
    const mark = () => hudBar?.setActMark(aiMode.on, idle.on);
    aiMode.onChange(mark); idle.onChange(mark);
  }
  // 人物动作（原版 field.cpp:4227-4251）：发 AC 并在本地播动作，或播本地头上表情；战斗中不触发
  actionWin.onCharAction = (a) => {
    sound.playNo(217);
    if (world.frozen) return;
    if (a.actionno !== undefined) { session.action(a.actionno); world.playSelfAction(a.actionno); }
    else if (a.emotionSpr !== undefined) world.playSelfEmotion(a.emotionSpr);
  };
  hudBar = new Hud(document.body, {
    map: () => miniMap.toggleWin(), status: () => panels!.toggleStatus(), pets: () => panels!.togglePets(), items: () => panels!.toggleItems(),
    mail: () => mw.toggle(),
    // 左上「名片」钮：跟面朝的玩家交换名片（原版 field.cpp FIELD_FUNC_CARD → lssproto_AAB_send；在队伍里不行）
    card: () => { if (partyUI?.inParty) { sound.play('no'); return; } session.exchangeCard(); },
    album: () => pxWin.toggle(), system: () => sysWin!.toggle(),
    quests: () => questUI?.toggle(),
    // 左上“菜单”：开关窗；“组队”：不在队里就加入面朝的人，在队里就离队（原版 field.cpp）
    menu: () => partyUI?.toggleSwitch(),
    party: () => session.party(partyUI?.inParty ? 0 : 1),
    trade: () => session.trade('D|D'),
    chat: () => chat.focus(),
    family: () => fam.toggleMenu(),
    action: () => actionWin?.toggle(),
    idle: () => idle.toggle(),
    heal: () => doHeal(),
  });
  hudBar.setActMark(aiMode.on, idle.on);
  panels.onOpenChange = (which, open) => { markOpen(which, open); winSe(open); hudBar?.setOpen(which, open); };
  sysWin.onOpenChange = (open) => { markOpen('system', open); winSe(open); hudBar?.setOpen('system', open); };
  miniMap.onWinChange = (open) => { markOpen('map', open); winSe(open); hudBar?.setOpen('map', open); };
  mw.onOpenChange = (open) => { markOpen('mail', open); hudBar?.setOpen('mail', open); };
  pxWin.onOpenChange = (open) => { markOpen('album', open); winSe(open); hudBar?.setOpen('album', open); };
  battle.status = session.status;
  partyUI = new PartyUI(document.body, session.status);
  // 任务面板（Q，M5-4）：进度向服务端要（补丁 0019），“带路”交给 world
  questUI = new QuestPanel(document.body, session.status);
  questUI.onRequest = () => session.requestQuestFlags();
  questUI.floorName = (f) => world.floorName(f);
  questUI.currentFloor = () => world.miniInfo()?.floor ?? 0;
  questUI.onGuide = (f, x, y, label) => { pendingAutoIdle = false; void world.navigateTo(f, x, y, label); };
  questUI.onGoal = (g) => world.setGoal(g);
  questUI.currentPos = () => { const s = world.miniInfo()?.self; return s ? { x: s.x, y: s.y } : { x: 0, y: 0 }; };
  questUI.companionInfo = () => companionMgr ? companionMgr.questStepInfo() : null;
  guide.onGo = (f, x, y, label) => { pendingAutoIdle = false; void world.navigateTo(f, x, y, label); };
  miniMap.attach(questUI.trackerEl);
  (window as unknown as { __quest: QuestPanel }).__quest = questUI;
  world.onFollowStep = (x, y) => { session.pos = { x, y }; };
  world.onTurn = (d) => session.turn(d);
  world.onPlayerMenu = (_id, name, sx, sy) => {
    if (companionMgr?.isCompanionPlayer(name)) { companionUI?.showRecruitDialog(); return; }
    partyUI!.showMenu(name, sx, sy);
  };
  partyUI.onJoin = () => session.party(1);
  skillShop = new PetSkillShopUI(document.body, session.status);
  skillShop.onReply = (w, sel, data) => session.windowReply(w, sel, data);
  skillShop.onOpenChange = (open) => { markOpen('skillShop', open); winSe(open); world.frozen = open; if (open) idle.onWindow('开了商店'); };
  tradeUI = new TradeUI(document.body, session.status);
  tradeUI.onSend = (m) => { battleLog.push('TD> ' + m); session.trade(m); };
  tradeUI.onOpenChange = (open) => { markOpen('trade', open); world.frozen = open; if (open) idle.onWindow('开了交易'); };
  partyUI.onTrade = () => session.trade('D|D');
  partyUI.onCard = () => session.exchangeCard();
  partyUI.onFlags = (f) => { session.status.flags = f; session.setFlags(f); partyUI?.render(); };
  partyUI.onSwitchOpen = (open) => { markOpen('switch', open); hudBar?.setBtnOn('menu', open); };
  // Esc（12-11 老板：任务窗按 Esc 关不掉）：关最后打开的那个窗；原版菜单窗照原版一起关；什么都没开时开系统窗（原版）
  const pn = panels;
  escRegister(
    { name: '改名', isOpen: () => pn.nameOpen, esc: () => pn.closeName() },
    { name: '伙伴对话', isOpen: () => !!companionUI?.modalOpen, esc: () => companionUI?.closeModal() },
    { name: '对话', isOpen: () => dialog.isOpen, esc: () => dialog.reply(BTN.CANCEL, '0') },
    { name: '商店', isOpen: () => shop.isOpen, esc: () => shop.leave() },
    { name: '宠物技能店', isOpen: () => !!skillShop?.isOpen, esc: () => skillShop?.close() },
    { name: '职业', isOpen: () => prof.isOpen, esc: () => prof.escape() },
    { name: '家族', isOpen: () => fam.isOpen, esc: () => fam.escapeTop() },
    { name: '交易', isOpen: () => !!tradeUI?.isOpen, esc: () => tradeUI?.cancel() },
    { name: '开关窗', isOpen: () => !!partyUI?.switchOpen, esc: () => partyUI?.closeSwitch() },
    { name: '自动战斗设定', isOpen: () => aiWin.isOpen, esc: () => aiWin.close() },
    { name: '选要抓的宠', isOpen: () => !!autoCatchWin?.isOpen, esc: () => autoCatchWin?.close() },
    { name: '任务', isOpen: () => !!questUI?.open, esc: () => { if (questUI?.open) questUI.toggle(); } },
    { name: '伙伴', isOpen: () => !!companionUI?.isOpen, esc: () => companionUI?.close() },
    { name: '整张地图', isOpen: () => miniMap.bigOpen, esc: () => miniMap.toggleBig() },
    { name: '升级提示', isOpen: () => guide.isOpen, esc: () => guide.hide() },
    { name: '人物', menu: true, isOpen: () => pn.boxOpen('status'), esc: () => pn.closeBox('status') },
    { name: '宠物', menu: true, isOpen: () => pn.boxOpen('pets'), esc: () => pn.closeBox('pets') },
    { name: '道具', menu: true, isOpen: () => pn.boxOpen('items'), esc: () => pn.closeBox('items') },
    { name: '地图', menu: true, isOpen: () => miniMap.winOpen, esc: () => miniMap.closeWin() },
    { name: '邮件', menu: true, isOpen: () => mw.isOpen, esc: () => mw.close() },
    { name: '宠物图鉴', menu: true, isOpen: () => pxWin.isOpen, esc: () => pxWin.close() },
    { name: '系统', menu: true, isOpen: () => !!sysWin?.isOpen, esc: () => sysWin?.close() },
    { name: '战斗结算', menu: true, isOpen: () => battle.resultOpen, esc: () => battle.hideResult() },
  );
  escIdle(() => { if (inGame && !battle.active) sysWin?.open(); });
  (window as unknown as { __esc: () => string[] }).__esc = escOpen;
  dialog.onReply = (w, sel, data) => session.windowReply(w, sel, data);
  shop.onReply = (w, sel, data) => session.windowReply(w, sel, data);
  shop.gold = () => session.status.player?.gold ?? 0;
  shop.status = session.status;
  const wsUrl = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  return session.login(wsUrl, user, pass);
}

/** 用选好的角色进入游戏，收起登录层、打开游戏界面 */
let inGame = false;
async function enterGame(charName: string, face = 0) {
  world.selfName = charName;
  session.status.face = face;
  mailWin?.setOwner(loggedUser, charName);   // 收到的信按账号+角色存在本机；服务端进游戏时就发名片表，所以要在登录前设好
  await session.charLogin(charName);
  inGame = true;
  // M9 第一个 AI 伙伴：进入游戏后挂载管理器与 HUD 窗口
  companionMgr?.destroy();
  companionUI?.destroy();
  const wsUrl = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  const cm = companionMgr = new CompanionManager({
    wsUrl,
    ownerUser: loggedUser,
    ownerChar: charName,
    ownerSession: session,
    ownerFloor: () => world.miniInfo()?.floor ?? 0,
    ownerPos: () => { const s = world.miniInfo()?.self; return s ? { x: s.x, y: s.y } : { x: session.pos.x, y: session.pos.y }; },
    walkable: (x, y) => world.idleWalkable(x, y),
    isDialogOpen: () => dialog.isOpen,
    onChat: (t) => chat.add(t),
    onQuestRefresh: () => { questUI?.updateTracker(); if (questUI?.open) questUI.render(); },
    onDoctorTip: (t) => companionUI?.showDoctorTip(t),
    onChange: () => companionUI?.render(),
  });
  const cui = companionUI = new CompanionUI(document.body, cm);
  cui.onGuide = (f, x, y, label) => { pendingAutoIdle = false; void world.navigateTo(f, x, y, label); };
  cui.onOpenChange = (open) => markOpen('companion', open);
  cui.render();
  (window as unknown as { __companion: CompanionManager }).__companion = cm;
  if (lastQuestFlags) cm.onQuestFlags(lastQuestFlags[0], lastQuestFlags[1]);
  window.addEventListener('beforeunload', () => cm.destroy(), { once: true });
  charScreen.hide();
  sound.enterWorld();
  login.hidden = true; login.style.display = 'none'; hud.hidden = false; chat.show(); panels!.show(); hudBar?.show();
}

const charScreen = new CharScreen(login);
const disconnectBox = $('disconnect');
/** 连接断了。还在登录/选角色就退回登录表单；在游戏里照原版（process.cpp PROC_DISCONNECT_SERVER、
 *  field.cpp disconnectServer）：背景音乐淡出，画面往下掉走（越掉越快），正中一个无标题小窗
 *  “与服务器切断连线 / 回到开头画面 / 确定”，点“确定”回到输账号密码的画面。原版没有自动重连。 */
function onDisconnect() {
  if (!inGame) {
    if (!form.hidden) return;   // 登录表单上的错误由 doLogin 自己说
    charScreen.hide(); form.hidden = false;
    showError('和服务端的连接断开了，请重新登录。');
    return;
  }
  inGame = false;
  world.frozen = true;
  sound.stopBgm();
  document.body.classList.add('cut');
  disconnectBox.hidden = false;
}
$('disconnectOk').addEventListener('click', () => location.reload());
function showError(t: string) { msg.textContent = t; msg.classList.toggle('bad', !!t); }
// 记住账号和密码（老板要的，原版客户端也会存上次的账号密码）：只存在这个浏览器的 localStorage，按端口分开；
// 本机服、页面上写了别用真实密码，所以明文存。取消“记住密码”马上清掉存的密码
const LAST_USER = skey('sa.lastUser'), LAST_PASS = skey('sa.lastPass'), REMEMBER = skey('sa.rememberPass');
const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* 隐私模式存不了也没关系 */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* 同上 */ } },
};
const userIn = form.elements.namedItem('user') as HTMLInputElement, passIn = form.elements.namedItem('pass') as HTMLInputElement;
const rememberIn = form.elements.namedItem('remember') as HTMLInputElement;
rememberIn.checked = ls.get(REMEMBER) !== '0';
userIn.value = ls.get(LAST_USER) ?? '';
if (rememberIn.checked) passIn.value = ls.get(LAST_PASS) ?? '';
rememberIn.addEventListener('change', () => {
  ls.set(REMEMBER, rememberIn.checked ? '1' : '0');
  if (!rememberIn.checked) ls.del(LAST_PASS);
});
if (userIn.value && !passIn.value) passIn.focus();
let loggedUser = '';
charScreen.onEnter = (c) => {
  charScreen.message('正在进入游戏…', false);
  enterGame(c.name, c.face).catch((e: Error) => charScreen.message(e.message));
};
charScreen.onCreate = async (c) => {
  await session.createChar(c);
  await enterGame(c.name, c.face);
};
charScreen.onDelete = async (c, safePass) => {
  await session.deleteChar(c.name, safePass);
  return session.charList();
};
charScreen.onBack = () => { session.close(); location.reload(); };

async function doLogin(user: string, pass: string, autoChar?: string) {
  showError(''); msg.textContent = '连接中…';
  const list = await connect(user, pass);
  loggedUser = user;
  ls.set(LAST_USER, user);
  if (rememberIn.checked) ls.set(LAST_PASS, pass); else ls.del(LAST_PASS);
  msg.textContent = '';
  form.hidden = true;
  const auto = autoChar ? list.find((c) => c.name === autoChar) : undefined;
  if (auto) return enterGame(auto.name, auto.face);
  // 照原版：没有角色也先进选人物画面（两个空位，点“新人物”再建），不直接跳进建角色
  charScreen.showList(list, loggedUser);
}
form.addEventListener('submit', (e) => {
  e.preventDefault();
  const d = new FormData(form);
  const user = String(d.get('user')).trim(), pass = String(d.get('pass'));
  if (!user || !pass) { msg.textContent = '请填账号和密码。'; return; }
  doLogin(user, pass).catch((err: Error) => { showError(loginErrorText(err)); session?.close(); });
});
function loginErrorText(err: Error): string {
  if (!(err instanceof LoginError)) return err.message;
  if (err.kind === 'connect') return '连不上游戏服务端：请先双击「开始游戏」，等窗口里写“已打开”再登录。';
  if (err.kind === 'password') return err.message === '账号或密码不对。'
    ? '账号或密码不对。这个账号名已经注册过，密码对不上：自己的号请检查密码；新号请换一个账号名。'
    : err.message;
  return err.message;
}

// 自动化检查用：?auto=1&user=账号&pass=密码[&char=角色名] 跳过手点登录（不再有默认测试号）
{
  const q = new URLSearchParams(location.search);
  if (q.has('auto') && q.get('user') && q.get('pass')) {
    doLogin(q.get('user')!, q.get('pass')!, q.get('char') ?? undefined).catch((err: Error) => { showError(loginErrorText(err)); });
  }
}
(window as unknown as { __world: World; __dialog: DialogUI }).__world = world;
(window as unknown as { __dialog: DialogUI }).__dialog = dialog;
(window as unknown as { __battle: BattleUI }).__battle = battle;
(window as unknown as { __shop: ShopUI }).__shop = shop;
(window as unknown as { __trade: () => TradeUI | null }).__trade = () => tradeUI;
(window as unknown as { __sound: Sound }).__sound = sound;
