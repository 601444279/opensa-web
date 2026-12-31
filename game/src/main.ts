// 入口：登录表单 -> 联网会话 -> 画面。把会话的事件接到画面上，把画面的走路请求接到会话上。
import { sfx } from './sfx.ts';
import { battleKind } from './ui/battle_support.ts';
import { loadPetBase } from './ui/petgrowth.ts';
import { selectRole, skey } from './store.ts';
import { linkProfile, watchProfile } from './profile_sync.ts';
import './ui/errors.ts';   // 最先装上：页面报错只写进浏览器控制台（M4-7）
import './ui/craft.css';
import './ui/skin.css';    // 方向 D 正式界面（M6）
import './ui/quest.css';
import './ui/mobile.css';  // 手机触屏（12-17）
import { loadSkin, showBottomLine } from './ui/skin.ts';
import { Hud } from './ui/hud.ts';
import { SystemWindow } from './ui/windows.ts';
import { PokedexWindow } from './ui/pokedex.ts';
import { freshOrderPet } from './ui/pet_orders.ts';
import { MailWindow } from './ui/mail.ts';
import { FamilyUI } from './ui/family.ts';
import { ProfessionUI } from './ui/profession.ts';
import { skillProgressText, trainingFor } from './ui/training_store.ts';
import { Session, LoginError, BTN } from './net/session.ts';
import type { CharSlot } from './net/session.ts';
import { CharScreen } from './ui/charmake.ts';
import { PetSkillShopUI } from './ui/petskillshop.ts';
import { backgroundClock } from './background.ts';
import { World } from './world/world.ts';
import { petCards, petShopRows } from './ui/pet_sale.ts';
import { DialogUI } from './ui/dialog.ts';
import { ChatUI } from './ui/chat.ts';
import { skillMaster } from './ui/quest_handbook.ts';
import { Panels, type PanelMember } from './ui/panels.ts';
import { BattleUI, battleMount } from './ui/battle.ts';
import { ShopUI } from './ui/shop.ts';
import { Sound } from './audio.ts';
import { PartyUI } from './ui/party.ts';
import { TradeUI } from './ui/trade.ts';
import { QuestPanel, restingQuestPets } from './ui/quest.ts';
import { manors } from './ui/manors.ts';
import { showManorAward } from './ui/manor_award.ts';
import { Guide } from './ui/guide.ts';
import { gameKey } from './ui/game_keys.ts';
import { escInstall, escIdle, escOpen, escRegister } from './ui/esc.ts';
import { MiniMap } from './ui/minimap.ts';
import { itoa62 } from './net/status.ts';
import { aiMode } from './ui/ai_mode.ts';
import { confirmClean, type BagHolder } from './ui/bag_clean.ts';
import { areaItems } from './ui/quest_inventory.ts';
import { itemCount, itemId, retrieve, type QuestBag, type Needs } from './ui/quest_items_auto.ts';
import { travelMenu } from './ui/travel.ts';
import { idle } from './ui/idle.ts';
import './ui/training.css';
import { awakeningStory } from './companion/training.ts';
import { openStyle } from './ui/style_window.ts';
import { openTraining } from './ui/training_window.ts';
import { openTactics } from './ui/tactics_window.ts';
import './ui/tactics.css';
import { ActionPanel } from './ui/action_panel.ts';
import { AutoCatchWindow, autoCatch } from './ui/auto_catch.ts';
import { afterBattleHeal, quickHeal, type Healer } from './ui/quick_heal.ts';
let doHeal: (opt?: { upTo?: number; auto?: boolean }) => void = () => {};
import { aiSetting, AiSettingWindow, meatToDrop } from './ui/ai_setting.ts';
import { CompanionManager } from './companion/manager.ts';
import { CompanionUI } from './companion/panel.ts';
import { PERSONALITIES } from './companion/types.ts';
import { ask } from './ui/windows.ts';
import { requestLakeGuide } from './ui/lake_guide.ts';
import { noEnemy, noEnemyTip } from './ui/no_enemy.ts';
import { VillageMarket } from './ui/market.ts';
import { ShrineFX } from './ui/shrine.ts';
import { crowd } from './ui/crowd.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const hud = $('hud'), msg = $('msg'), login = $('login'), form = $<HTMLFormElement>('loginForm');

await loadSkin();
const world = new World();
const isPure80 = () => world.pure80;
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
world.onSay = (t) => session.talk(t);
world.canUnfreeze = () => inGame && !battle.active && !['dialog', 'shop', 'skillShop', 'trade'].some((k) => openWins.has(k));
const markOpen = (k: string, open: boolean) => { if (open) openWins.add(k); else openWins.delete(k); hudBar?.setFieldVisible(openWins.size === 0); };
dialog.onOpenChange = (open) => { markOpen('dialog', open); world.frozen = !world.canUnfreeze(); if (open) idle.onWindow('有人跟你说话 / 弹出了对话'); if (open) sound.play('open'); else { shrine.closeDraw(); lastTalkNpc = null; world.navTalkTouch(); questUI?.afterDialog(); eachCm((m) => m.onDialogClosed()); } };
const chat = new ChatUI(document.body);
function guideToSkills() {
  pendingAutoIdle = false;
  if (idle.on) idle.stop('');
  const { floor, x, y, who } = skillMaster;
  void world.navigateTo(floor, x, y, who);
}
dialog.onSkillGuide = guideToSkills;
function learningTip(name: string, gain: number) {
  chat.add(`${name}的学习点 +${gain}，可去萨村（108,28）找职业技能大师。`, guideToSkills);
}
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
    if (!t.startsWith('到了：')) showBottomLine(t);
    if (t !== navLastChat) { chat.add(t); navLastChat = t; }
    navHide = window.setTimeout(() => questUI?.setNav(''), 3000);
    if (wantIdle && t.startsWith('到了：')) void idle.start();
  } else navLastChat = '';
};
void world.loadFloors();
(window as unknown as { __mini: MiniMap }).__mini = miniMap;
// M11 热闹的大陆：画面附近随机生成路人（纯网页端，ui/crowd.ts）
const market = new VillageMarket(t => session.talk(t), () => session.status.player.gold ?? 0, t => chat.add(t));
crowd.attach({ world, market, chat: (t) => chat.add(t) });
(window as unknown as { __crowd: typeof crowd }).__crowd = crowd;
let questUI: QuestPanel | null = null;
escInstall();   // Esc 统一管，要最先装（ui/esc.ts）
const guide = new Guide(document.body);
let guideIn = false;
function openManorBook() {
  pokedexWin?.openManors();
}
function manorNotice() {
  const p = session.status.player;
  if (!inGame || !p.name || !((p.level ?? 0) >= 80 && (p.transmigration ?? 0) >= 1)) return;
  const tier = Math.min(3, p.transmigration ?? 0);
  const group = manors.filter(m => m.trans === tier);
  guide.manor(tier, group.map(m => m.manor).join('、'), group[0].price, openManorBook);
}
let hudBar: Hud | null = null;
let actionWin: ActionPanel | null = null;
let noEnemyHooked = false;
let autoCatchWin: AutoCatchWindow | null = null;
// 12-17 老板：自动捉宠为了点亮图鉴抓回来的，记进图鉴后放生（ui/auto_catch.ts shouldFree：1 级、任务要用的、勾了要抓的不放）。
// 身上每格记着上一次是谁，新冒出来的才看；战斗里丢不了，等打完再丢
let dexPrev: string[] = [];
function checkDexFree() {
  const pets = session.status.pets;
  const now = pets.map((p) => (p ? `${p.name}|${p.gfx}|${p.level}` : ''));
  const fresh: number[] = [];
  if (dexPrev.length) now.forEach((k, i) => { if (k && !dexPrev[i] && !dexPrev.includes(k)) fresh.push(i); });
  dexPrev = now;
  for (const i of fresh) {
    const p = pets[i];
    if (!p || !autoCatch.shouldFree(p.name, p.gfx, p.level)) continue;
    autoCatch.forgetTry(p.name, p.gfx, p.level);
    const owner = session;
    if (!pokedexWin?.hasKey(p.name, p.gfx)) continue;
    const key = now[i];
    const tryDrop = (left: number) => {
      if (session !== owner || !autoCatch.dex || autoCatch.hasTarget(p.name, p.gfx)) return;
      const cur = session.status.pets[i];
      if (cur !== p || `${cur.name}|${cur.gfx}|${cur.level}` !== key) return;
      if (battle.active || session.status.player.ridePetNo === i || session.status.battlePet === i) {
        if (left > 0) window.setTimeout(() => tryDrop(left - 1), 1000);
        return;
      }
      session.dropPet(i);
      showBottomLine(`图鉴已点亮，${p.name}已放生。想留就尽快点它捡回。`);
    };
    window.setTimeout(() => tryDrop(60), 800);
  }
}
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
/** M9 伙伴 1~4（12-16 老板：2~4 也做进游戏）。companionMgr 是伙伴 1（任务面板、旧的调试入口用） */
let companionMgrs: CompanionManager[] = [];
let checkReturning: (m: CompanionManager) => void = () => {};
let companionMgr: CompanionManager | null = null;
const cmOf = (id: string) => companionMgrs.find((m) => m.id === id) ?? null;
const eachCm = (fn: (m: CompanionManager) => void) => { for (const m of companionMgrs) fn(m); };
let questMoveTimer = 0;
/** 最近一次收到的任务标记。服务端进游戏时就发，比伙伴管理器建好早，建好后要补一次（12-11 老板上线没出现去广场的指引） */
let lastQuestFlags: [number[], number[]] | null = null;
let questHabitats = 0;
let companionUI: CompanionUI | null = null;
const battle = new BattleUI(document.body);
const shrine = new ShrineFX(kind => sound.play(kind),
  () => !inGame || document.hidden || battle.active || dialog.isOpen || shop.isOpen || world.frozen);
let shrineStage = '';
battle.mapShot = () => world.mapShot();
world.covered = () => battle.coversMap;
battle.onSound = (k) => { if (k === 'battleStart') sound.battleStart(); else if (k === 'bgmFade') sound.stopBgm(); else sound.play(k); };
battle.onBgm = (no) => { const old = sound.playingBgm; if (no >= 0) sound.playBgm(no); return old; };
battle.onSeNo = (n) => sound.playNo(n);
const shop = new ShopUI(document.body);
shop.isPure80 = isPure80;
shop.onOpenChange = (open) => { markOpen('shop', open); winSe(open); world.frozen = !world.canUnfreeze(); if (open) idle.onWindow('开了商店'); };
let skillShop: PetSkillShopUI | null = null;
let familyUI: FamilyUI | null = null;
let profUI: ProfessionUI | null = null;
dialog.special = (w) => shop.handle(w) || (skillShop?.handle(w) ?? false) || (familyUI?.handle(w) ?? false) || (profUI?.handle(w) ?? false) || (pokedexWin?.handle(w) ?? false);
const battleLog: string[] = [];
(window as unknown as { __battleLog: string[] }).__battleLog = battleLog;

/** 连上、登录账号，把会话的事件接到画面上。返回账号下的角色 */
let expRate: number | null = null;
let session: Session;
const travel = travelMenu(t => session.talk(t), () => {
  pendingAutoIdle = false;
  if (idle.on) idle.stop('');
  world.navCancel();
  world.stopWalking();
});
async function connect(user: string, pass: string): Promise<CharSlot[]> {
  expRate = null;
  let lastFloor = 0, lastOcean = 0;
  let awakening: { text: string; tip: string } | undefined;
  session = new Session({
    onNoEnemy: noEnemy.confirm,
    onGameTime: (seconds, canSet) => {
      hudBar?.syncClock(seconds, canSet);
      if (canSet === undefined) questUI?.refresh();
      if (canSet === undefined) chat.add(seconds === 1620 ? '已切换到夜晚。' : '已切换到白天。');
    },
    onTravel: travel.reply,
    onExpRate: (percent, accepted) => {
      const changed = expRate !== percent / 100;
      expRate = percent / 100;
      if (changed && sysWin?.isOpen) sysWin.render();
      if (accepted !== undefined) showBottomLine(accepted ? `全队战斗经验已设为 ${expRate} 倍` : '请在战斗外由队长设置经验倍率');
    },
    onSe: (no) => sound.playNo(no),
    onSelf: (p) => {
      const loaded = world.setSelf(p);
      eachCm((m) => m.onOwnerSelf());
      if (lastFloor !== p.floor) {
        if (questUI?.open) questUI.leaveService();
        // 切图包先到，地图稍后才就绪。连战道场等按所在楼层换目标，不能让旧按钮继续带回上一层。
        void loaded.then(() => {
          if (session !== ownerSession || lastFloor !== p.floor || !questUI) return;
          if (questUI.open) questUI.refresh(true);
          else questUI.updateTracker();
        });
      }
      lastFloor = p.floor;
    },
    onObjects: (o) => world.setObjects(o),
    onAction: (e) => world.applyAction(e),
    onRemove: (ids) => world.removeObjects(ids),
    onMapEvents: (m) => world.setMapEvents(m),
    // 精灵召唤（补丁 0115）的发起结果
    onMaley: v => questUI?.setMaley(v),
    onMarket: t => {
      if (/^(stock|lookup|options|ready|done|gear) /.test(t)) questUI?.receiveService(t);
      else market.receive(t);
    },
    onDexFailure: reason => pokedexWin?.claimFailed(reason),
    onAngelReply: (t) => {
      const [k, ...rest] = t.split(' ');
      const why: Record<string, string> = {
        party: '要先组队、你当队长，队里带着伙伴。',
        busy: '你已经有一个精灵召唤任务了，双击「精灵勇者信物」看任务和剩下的时间。',
        turn: '精灵召唤四转开放，勇者装备五转起领取。',
        hero: '当勇者要 80 级以上，还要做完成人仪式。',
        angel: '队里没有能当使者的伙伴：要 30 级以上、手上没有别的召唤。',
        mission: '现在没有适合你的召唤任务：四条任务都要 100 级，还要做完各自的前置（伊甸大陆的主线）。',
        off: '服务端还没开精灵召唤。',
      };
      const msg = k === 'ok' ? `精灵召唤：${rest.join(' ')}当你的使者。信物交给你以后，双击「精灵勇者信物」看要做什么。` : `精灵召唤没开成：${why[rest[0]] ?? rest.join(' ')}`;
      chat.add(msg); showBottomLine(msg);
      if (k !== 'ok') sound.play('no');
    },
    onShrine: pets => { if (inGame) shrine.sync(pets); },
    onWindow: (w) => {
      shrine.closeDraw();
      lastWindowAt = performance.now(); lastTalkNpc = null;
      if (w.seqno === 28752 && w.text === 'STYLE') {
        const party = companionMgrs.filter(m => m.state.inParty && m.session);
        if (!party.length) showBottomLine('先让一位 AI 伙伴入队，再找美容师试装。');
        else void openStyle(session.status.face, party, id => panels?.render('P',id));
        return;
      }
      // 带路时找传送员说话，弹「要不要去」：替老板答是（只认带「是」按钮的窗，world.navTalk 走法 2）
      const oceanPick = world.oceanChoice(w.seqno);
      if (oceanPick) { session.windowReply(w, 0, String(oceanPick)); return; }
      if ((w.seqno < 28860 || w.seqno > 28866) && (w.seqno < 28760 || w.seqno > 28769) && ![263, 264, 266, 268].includes(w.seqno) && (w.buttons & BTN.YES) && world.navAutoYes()) { session.windowReply(w, BTN.YES, ''); return; }
      // Insert a local story page before the king's final return-to-village message.
      if (awakening && w.seqno === 215 && w.buttons === BTN.OK) {
        const { text, tip } = awakening;
        awakening = undefined;
        chat.add(tip);
        dialog.show({ ...w, buttons: BTN.NEXT, text }, () => dialog.show(w));
        return;
      }
      dialog.show(w);
      if (w.seqno === 28751) shrine.draw(w.text, w.prizeArt);
    },
    onLearningPoints: gain => learningTip('你', gain),
    onSkillProgress: (name, level) => {
      if (level === 100) trainingFor(session.status);
      chat.add(skillProgressText('你', name, level));
    },
    onChat: (c) => {
      chat.add(c);
      if (!c.speaker && /^(签到成功|今天已签到|积分已满)，/.test(c.text)) {
        if (c.text.startsWith('签到成功')) chat.add('积分可到萨村下方的神社交换所（62,92）兑换。');
        lastWindowAt = performance.now();
        session.requestQuestFlags();
      }
      questUI?.onExchange(c.text);
      eachCm((m) => m.onOwnerChatNote(c.text));
      if (!battle.active && lastTalkNpc && performance.now() - lastTalkNpc.at <= NPC_TALK_WINDOW_MS && !dialog.isServerWindow) {
        const spoken = matchNpcTalk(c.text, lastTalkNpc.name);
        if (spoken) {
          lastWindowAt = performance.now();
          dialog.showNpcTalk(lastTalkNpc.name, spoken);
        }
      }
    },
    onQuestFlags: (end, now, habitats, circuit) => {
      questHabitats = habitats ?? 0;
      autoCatch.hunt = circuit?.hunt ?? [];
      autoCatch.progress = circuit?.explore ?? [];
      if (autoCatchWin?.isOpen) autoCatchWin.render();
      pokedexWin?.syncCollection(habitats, circuit);
      lastQuestFlags = [end, now]; questUI?.setFlags(end, now, habitats, circuit?.daily, circuit?.gear, circuit?.angel, circuit?.circuitGear, circuit?.guildGear, circuit?.points, circuit?.rebirth, circuit?.cardState, circuit?.pirate, circuit?.explore, circuit?.village); eachCm((m) => m.onQuestFlags(end, now)); },
    onStatus: (k) => {
      if (k.startsWith('MANOR:')) {
        const i = Number(k.slice(6));
        const names = session.status.party.flatMap(m => m ? [m.name] : []);
        chat.add('全队永久习得「' + manors[i].name + '」骑乘资格。');
        showManorAward(i, session.status.manorMask, world.partyPoints(names));
        return;
      }
      if (k === 'I') { noEnemy.sync(session.status.items); pokedexWin?.refreshCollection(); }
      if (k === 'E') world.setEncounterRate(session.status.encounter.min, session.status.encounter.max);
      if (k === 'N') syncParty();
      if (k === 'F') partyUI?.render();
      panels?.render(k);
      if (k === 'P') pokedexWin?.refreshRewards(true);
      if (k === 'K') { pokedexWin?.recordPets(session.status.pets); checkDexFree(); }
      if (k === 'P' || k === 'C') hudBar?.setHot('status', session.status.skillUpPoints > 0);
      if (k === 'I' || k === 'N' || k === 'K') questUI?.refresh();
      if (k === 'DISH') questUI?.syncSpots();
      if (k === 'DISH' && session.status.ocean !== lastOcean) {
        lastOcean = session.status.ocean;
        if (questUI?.open) questUI.refresh(true);
      }
      if (k === 'P') {
        const p = session.status.player;
        if (inGame && p.level) {
          const stage = p.transmigration + '/' + Math.floor(p.level / 50) + '/' + (p.level >= 80);
          if (stage !== shrineStage) {
            if ((p.transmigration ?? 0) >= 6) shrine.reset();
            questUI?.refresh(true);
          }
          shrineStage = stage;
        }
        if (p.level) { if (!guideIn && p.name) { guideIn = true; guide.enter(p.name, p.level); } else guide.level(p.level); }
        manorNotice();
        questUI?.updateTracker();
      }
      if (shop.isOpen) shop.render();
      if (skillShop?.isOpen) skillShop.onStatus(k);
      if (tradeUI?.isOpen && (k === 'I' || k === 'K' || k === 'P')) tradeUI.render();
    },
    onPetSkillResult: (ok,no,slot) => { battleLog.push(`PS< ${ok}`); panels?.petSkillResult(ok,no,slot); },
    onEncounterResult: (r, field) => {
      // 连续挂机只保留最近的调试报文，游戏内战斗记录、聊天和存档各自独立。
      if (battleLog.length > 2000) battleLog.splice(0, battleLog.length - 1000);
      battleLog.push(`EN ${r} ${field}`);
      if (r > 0) {
        // 开战台词只留在聊天记录里。关掉闲聊不能提前解开战斗锁，否则服务端会丢掉下一段前往的第一步。
        lastTalkNpc = null;
        if (dialog.isOpen && !dialog.isServerWindow) dialog.close();
        travel.close();
      }
      battleKind.fromOwner(r);
      if (r > 0) {
        returning = new Set(companionMgrs.filter(m => m.state.inParty));
        autoCatch.resetTries(); panels?.closeCraft(); market.close(); questUI?.leaveService(); world.frozen = true; world.stopWalking(); world.clearOthers(); battle.start(field, world.miniInfo()?.floor); eachCm((m) => m.setOwnerInBattle(true)); } else world.frozen = !world.canUnfreeze();
    },
    onBattle: (line) => {
      const awake = /^AWAKE\|([1-4])\|([0-6])$/.exec(line);
      if (awake) {
        const m = cmOf('c' + awake[1]);
        if (m) {
          m.markAwakened();
          const { displayName, personality } = m.state;
          const tip = displayName + ' 已觉醒，可在人物状态窗点「觉醒」，手动战斗时可指挥伙伴和出战宠。';
          if (awake[2] === '0') chat.add(tip);
          else awakening = { text: awakeningStory(displayName, personality), tip };
        }
        return;
      }
      battleLog.push(line);
      if (line === 'CAKE_FULL' || line === 'CAKE_NO_SPACE') {
        pendingAutoIdle = false;
        idle.stop(line === 'CAKE_FULL' ? '本区月饼或幻境材料已集齐，查看任务继续。' : '中秋材料未入包，请腾一格再遇敌。');
        return;
      }
      if (line === 'SIDE_FULL' || line === 'SIDE_NO_SPACE') {
        pendingAutoIdle = false;
        idle.stop(line === 'SIDE_FULL' ? '本区任务材料已齐，查看任务继续。' : '任务材料未入包，请腾一格再遇敌。');
        return;
      }
      if (line === 'WRECK_FULL' || line === 'WRECK_NO_SPACE') {
        pendingAutoIdle = false;
        idle.stop(line === 'WRECK_FULL' ? '宝箱钥匙够了，查看沉船宝藏前往宝箱。' : '钥匙未入包，请腾一格再遇敌。');
        return;
      }
      if (line === 'SEA_FULL' || line === 'SEA_NO_SPACE') {
        pendingAutoIdle = false;
        idle.stop(line === 'SEA_FULL' ? '已取得漩涡的污水，带鳞片和贝壳回去找皮尔克。' : '污水未入包，请腾一格再遇敌。');
        return;
      }
      if (line === 'BESS_FULL' || line === 'BESS_NO_SPACE') {
        pendingAutoIdle = false;
        idle.stop(line === 'BESS_FULL' ? '本区合约用肉已齐，查看五种肉任务继续。' : '合约用肉未入包，请腾一格再遇敌。');
        return;
      }
      if (line === 'FEAST_FULL' || line === 'FEAST_NO_SPACE') {
        if (world.pure80) return;
        pendingAutoIdle = false;
        idle.stop(line === 'FEAST_FULL' ? '宴会用肉已集齐，可以制作豪华肉拼盘了。' : '宴会用肉未入包，请腾一格再遇敌。');
        return;
      }
      if (line === 'HUNT_FULL' || line === 'HUNT_NO_SPACE') {
        pendingAutoIdle = false;
        idle.stop(line === 'HUNT_FULL' ? '已拿到百年海主人的肉，带草回柯尔克村找猎宠者。' : '任务肉未入包，请给主角腾一格后再遇敌。');
        return;
      }
      if (line === 'CORAL_FULL' || line === 'CORAL_NO_SPACE') {
        pendingAutoIdle = false;
        idle.stop(line === 'CORAL_FULL' ? '红珊瑚已集齐，带上挖珊瑚用的爪交给契雷多。' : '红珊瑚未入包，请腾一格再遇敌。');
        return;
      }
      if (line === 'MALEY_FULL') {
        pendingAutoIdle = false;
        idle.stop('本色材料已集齐，原地遇敌停止。');
        return;
      }
      if (line === 'FIELD_WIPE') {
        const guiding = world.nav?.talk || world.nav?.training;
        pendingAutoIdle = false;
        world.navCancel();
        idle.stop('');
        if (guiding) {
          const tip = '野战全队倒下，已原地复活。带路已停止，补好人和宠的体力后再点「前往」。';
          chat.add(tip);
          showBottomLine(tip);
        } else chat.add('野战全队倒下，已原地复活。整备后可重新开启原地遇敌。');
        return;
      }
      battle.handle(line);
    },
    onBattleResult: (r) => { battleLog.push('RS ' + JSON.stringify(r)); battle.result(r); idle.onResult(r); },
    onPlaceSelf: (x, y, d) => { battleLog.push(`XYD ${x},${y}`); battle.leftByServer(); eachCm((m) => m.setOwnerInBattle(false)); world.placeSelf(x, y, d); },
    onParty: (req, ok) => {
      // 离队（或队长解散）成功：清掉队伍，请服务端把真实位置发回来（跟着走时本地是自己推的）
      if (req === 0 && ok) { session.status.party = [null, null, null, null, null]; syncParty(); session.syncPos(); }
    },
    onTrade: (f) => { battleLog.push('TD ' + f.join('|')); if (companionMgrs.some((m) => m.handleOwnerTrade(f))) return; tradeUI?.handle(f); },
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
    eachCm((m) => m.onOwnerPartyChange());
  };
  (window as unknown as { __session: Session }).__session = session;
  world.onWalk = (x, y, d) => { session.walk(x, y, d); familyUI?.onWalk(); };
  // 玩家自己点地：挂机停、结算卡片收起（12-11 老板：点一下或走路立刻关）
  world.onUserMove = () => { pendingAutoIdle = false; idle.onUserMove(); battle.hideResult(); };
  // 点 NPC：先"看"它（会弹窗的 NPC 走这条），一小会儿没弹窗就对它说 hi（只认说话的 NPC 走这条，
  // 原版 system/pc.cpp 的 TalkToNPC 也是发 "hi"）
  // 只允许当前登录角色的在线在队伙伴参与。背包可能被整包刷新，每次取最新数组。
  const ownerSession = session;
  const owner: BagHolder = { name: '你', get palace() { return ownerSession.status.palace; }, get items() { return ownerSession.status.items; }, drop: slot => ownerSession.dropItem(slot) };
  const petPartners = () => companionMgrs.flatMap(m => {
    const cs = m.session, st = m.state;
    return cs && st.inParty && st.floor === world.miniInfo()?.floor && !st.busy && !st.inBattle ? [cs.status] : [];
  });
  const partyBags = (): QuestBag[] => companionMgrs.flatMap(m => {
    const cs = m.session;
    if (!cs || !m.state.inParty) return [];
    return [{ name: m.displayName, get palace() { return cs.status.palace; }, get items() { return cs.status.items; }, drop: slot => cs.dropItem(slot),
      ready: () => cs === m.session && m.state.inParty && !m.state.busy && !m.state.inBattle,
      take: slot => m.takeItem(slot, true) }];
  });
  const active = () => inGame && session === ownerSession && !battle.active;
  world.roomItems = () => ownerSession.status.items.map(itemId);
  world.travelPlayer = () => ownerSession.status.player;
  world.oceanAccess = () => (ownerSession.status.player.gold ?? 0) >= 1000
    ? ownerSession.status.ocean : ownerSession.status.ocean & 1;
  world.onMazeExit = async label => {
    const nav = world.nav, floor = world.miniInfo()?.floor;
    if (!await ask(`这里没有步行出口。\n回记录点后继续去找${label}吗？`)) return false;
    if (!active() || world.nav !== nav || world.miniInfo()?.floor !== floor) return false;
    ownerSession.charLogout(1);
    return true;
  };
  let movingItems = false;
  async function prepare(need: Needs | undefined, run?: () => void): Promise<boolean> {
    if (!need || ![...need].some(([name, n]) => itemCount(owner.items, name) < n)) { run?.(); return true; }
    if (movingItems) { showBottomLine('正在取回任务物品，请稍后再试'); return false; }
    movingItems = true;
    try {
      const error = await retrieve(need, owner, partyBags(), active);
      if (error) { showBottomLine(error); return false; }
      if (!active()) return false;
      run?.();
      return true;
    } finally { movingItems = false; }
  }
  world.onWarp = (ev, x, y) => {
    const floor = world.miniInfo()?.floor;
    void prepare(floor ? questUI?.supplies(floor, x, y) : undefined, () => {
      if (world.miniInfo()?.floor === floor) session.event(ev, x, y);
    });
  };
  // 不点导航、手动走到特殊怪区域时也补齐遇敌道具；失败后不反复清包。
  window.clearInterval(questMoveTimer);
  let lastArea = '';
  questMoveTimer = window.setInterval(() => {
    if (!active() || movingItems || !questUI) return;
    const pos = world.idleTile();
    if (!pos) return;
    const names = areaItems(pos.floor, pos.x, pos.y);
    if (!names.length) { lastArea = ''; return; }
    const need = questUI.supplies(pos.floor, pos.x, pos.y, undefined, true);
    const key = JSON.stringify([pos.floor, ...need]);
    if (key === lastArea) return;
    lastArea = key;
    void prepare(need);
  }, 1000);
  // 不发“请求遇敌”（EN）：这个服务端不收这条消息（遇敌由服务端在走路时判定），发一次记一次错，一个连接满 100 次会被踢下线（M4-7 查到）
  world.onEncounter = () => {};
  world.onPickPet = (dir) => session.pickUp(dir);
  const look = (d: number, npcName: string) => {
    const sentAt = performance.now();
    const pos = world.idleTile();
    const name = npcName?.trim() ?? '';
    const target = name ? { name, at: sentAt } : null;
    lastTalkNpc = target;
    session.look(d);
    // 部分守卫只听招呼。已经回话、换人、换图或离开原地时，别再向身边的 NPC 喊话。
    setTimeout(() => {
      if (!active() || lastWindowAt >= sentAt || lastTalkNpc !== target) return;
      const now = world.idleTile();
      if (pos && now && pos.floor === now.floor && pos.x === now.x && pos.y === now.y) session.talk('hi');
    }, 700);
  };
  world.onLakeGuide = (dir, adjacent) => {
    void requestLakeGuide(companionMgrs, ask, () => active() && adjacent(),
      () => !!partyUI?.inParty, request => {
        if (request) session.turn(dir);
        session.party(request);
      }, text => chat.add(text));
  };
  world.onLook = (d, name, x, y) => {
    const start = world.miniInfo();
    const need = start ? questUI?.supplies(start.floor, x, y) : undefined;
    void prepare(need, () => {
      const now = world.miniInfo();
      if (now?.floor === start?.floor && now?.self?.x === start?.self?.x && now?.self?.y === start?.self?.y) look(d, name);
    });
  };
  chat.onSend = (t) => session.talk(t);
  battle.mpOf = (u) => {
    for (const m of companionMgrs) {
      const cp = m.session?.status.player;
      // 12-16 老板说看不到伙伴气条：原来只比 status 里的名字，改成也认伙伴存档的角色名 / 显示名、登录用的名字
      if (!cp || !(cp.name === u.name || m.isCompanionPlayer(u.name) || m.session?.selfName === u.name)) continue;
      const max = cp.maxMp || 100;   // 气上限没收到时按 100（这版人物气上限都是 100）
      return { mp: m.battleMp ?? cp.mp ?? 0, maxMp: max };
    }
    return null;
  };
  battle.catchTeam = () => ({
    owner: session.status,
    helpers: companionMgrs.flatMap(m => {
      const s = m.session;
      if (!s) return [];
      const st = m.state;
      return st.inParty ? [{ name: st.charName, status: s.status }] : [];
    }),
  });
  battle.onCatchBlocked = msg => { chat.add(msg); showBottomLine(msg); };
  battle.takePartner = turn => {
    for (const m of companionMgrs) { const actor = m.takeManual(turn); if (actor) return actor; }
  };
  battle.onCommand = (c) => { battleLog.push('> ' + c); session.battleCommand(c); };
  let bagFullSaid = 0;
  let returning = new Set<CompanionManager>();
  const ready = (m: CompanionManager) => { const st = m.state; return st.inParty && !st.inBattle; };
  const waitingForTeam = () => active() && [...returning].some(m => m.state.online && m.state.joined && !ready(m));
  const scheduleHeal = afterBattleHeal(active, waitingForTeam,
    () => {
      for (const m of returning) if (ready(m)) returning.delete(m);
      doHeal({ upTo: 0.8, auto: true });
    });
  checkReturning = m => {
    if (active() && returning.has(m) && ready(m)) {
      returning.delete(m);
      scheduleHeal(false);
    }
  };
  battle.onEnd = () => {
    battleKind.end();
    autoCatch.resetTries();
    session.battleOut(); world.expectNearby(); world.frozen = !world.canUnfreeze(); sound.battleEnd(); eachCm((m) => m.setOwnerInBattle(false)); questUI?.refresh(true);   // 打完头目任务标记会变，追踪条马上跟上
    const release = battle.trainingRelease(session.status);
    if (release) {
      session.dropPet(release.slot);
      showBottomLine(`培养筛选 · 放生${release.name}（${release.grade}）`);
    }

    // 自动战斗“其它功能·自动丢肉”（原版 battle_proc.cpp：发完 EO 就把身上的肉丢在脚下，不管是不是 AI 模式）
    if (aiSetting().dropMeat) for (const slot of meatToDrop(session.status.items)) session.dropItem(slot);
    // 12-15 老板：战斗后自动一键补血，补到八成以上就停（等伙伴也退出战斗、服务端把新的耐久力发过来再补）
    idle.onBattleEnd(waitingForTeam);
    scheduleHeal(true);
    if (panels) panels.render('K', panels.viewing);
    // 12-17 老板：背包满了打到的东西会白丢（刚格的龙的玉）。服务端改成先给有空位的伙伴、全队满才丢并提示；这里背包满了提醒一句，10 分钟最多一次
    const used = session.status.items.filter((it, i) => i >= 9 && it).length;
    if (used >= 45 && Date.now() - bagFullSaid > 600_000) { bagFullSaid = Date.now(); chat.add('你的背包满了：打到的东西会先放伙伴身上，全队都满就拿不到了。卖掉多的肉腾几格吧'); }
  };
  panels = new Panels(document.body, session.status);
  panels.isPure80 = isPure80;
  // M9 伙伴：人物、宠物、道具窗切到伙伴时（panels.viewing 不是 'self'），换装、用道具、出战、骑乘都用伙伴自己的连线发
  const act = () => (panels?.viewing !== 'self' ? cmOf(panels!.viewing)?.session : null) ?? session;
  panels.inBattle = () => !active() || (panels!.viewing !== 'self' && !!cmOf(panels!.viewing)?.state.inBattle);
  panels.onUseMagic = (slot, target) => {
    const caster = panels!.viewing === 'self' ? session : cmOf(panels!.viewing)?.session;
    if (!caster || panels!.inBattle()) return;
    sound.playNo(212);
    caster.useMagic(slot, target);
  };
  panels.onUseItem = (slot, target = 0) => { if (shop.isOpen) { chat.add('请先离开商店再使用道具。'); return; } sound.playNo(212); act().useItem(slot, target); };   // 原版用道具 212
  panels.onMovePetItem = (pet, from) => {
    const source = panels!.viewing === 'self' ? session : cmOf(panels!.viewing)?.session;
    source?.movePetItem(pet, from);
  };
  panels.onMoveItem = (from, to) => act().moveItem(from, to);
  panels.onTraining = id => {
    const m = cmOf(id);
    if (m) void openTraining(m,()=>panels?.render('P',id));
  };
  panels.onSkillUp = (stat,id) => {
    const m = id ? cmOf(id) : null;
    if (id && (!m || m.trainingPlan !== 1 || !m.state.inParty || m.state.inBattle)) return;
    sound.playNo(211);
    (id ? m?.session : session)?.skillUp(stat);
  };
  panels.canControlPet = status => active() && act().status === status &&
    (status === ownerSession.status || !!cmOf(panels!.viewing)?.state.inParty && !cmOf(panels!.viewing)?.state.inBattle);
  panels.onSelectPet = (no) => act().selectPet(no);
  panels.onPetState = (no, st) => act().petState(no, st);
  panels.onRenamePet = (no, name) => act().renamePet(no, name);
  world.companionLabel = name => companionMgrs.find(m => m.session?.selfName === name)?.displayName ?? name;
  panels.onRenameCompanion = (id, name) => cmOf(id)?.rename(name);
  panels.onSetTitle = (title) => session.setOwnTitle(title);
  panels.craftFloor = fl => world.floorName(fl);
  panels.craftCurrentFloor = () => world.miniInfo()?.floor ?? 0;
  panels.craftGo = (fl,x,y,label) => {
    pendingAutoIdle = false;
    if (idle.on) idle.stop('');
    void world.navigateTo(fl,x,y,label,true);
  };
  panels.canCraft = owner => active() && act().status === owner &&
    (owner === session.status || !cmOf(panels!.viewing)?.state.inBattle);
  panels.onPantry = text => act().talk(text);
  panels.onPetSkill = (pet, skill, data) => { battleLog.push(`PS> ${pet}|${skill}|${data}`); act().petSkill(pet, skill, data); };
  panels.battleMount = s => {
    if (!battle.active) return undefined;
    const u = s === session.status ? battle.units.get(battle.myNo) :
      [...battle.units.values()].find(v => Math.floor(v.no / 10) === Math.floor(battle.myNo / 10) && v.no % 10 < 5 && v.name === s.player.name);
    return battleMount(s, u);
  };
  panels.onRide = no => {
    if (battle.active) { showBottomLine('战斗结束后才能调整骑乘'); return; }
    act().ride(no);
  };
  panels.members = () => {
    const me = session.status.player;
    const out: PanelMember[] = [{ id: 'self', name: me.name ?? '', level: me.level ?? 0, inParty: true }];
    for (const m of companionMgrs) {
      const s = m.state;
      if (s.online && (s.joined || s.inParty)) out.push({ id: m.id, name: s.displayName, charName: s.charName, level: s.level, inParty: s.inParty, awakened: m.awakened, manualStats: m.trainingPlan === 1, note: `性格：${PERSONALITIES[s.personality].name}` });
    }
    return out;
  };
  panels.statusOf = (id) => cmOf(id)?.session?.status ?? null;
  const say = (r: { ok: boolean; msg: string } | undefined) => { if (r?.msg) showBottomLine(r.msg); };
  panels.onGiveItem = (slot, to) => { void cmOf(to)?.giveItem(slot).then(say); };
  panels.onTakeItem = (id, slot) => { void cmOf(id)?.takeItem(slot).then(say); };
  panels.previewRiders = (source, slot, done) => ownerSession.previewRiders(source, slot, done);
  panels.onPass = (from, to, kind, slot) => {
    const sender = cmOf(from), recipient = cmOf(to);
    if (!sender || !recipient) return;
    void (kind === 'pet' ? sender.takePet(slot, recipient) : sender.takeItem(slot, false, recipient)).then(say);
  };
  panels.onSortPets = async (from, slot, pet, to, dest, other) => {
    if (!active()) return '战斗结束后才能整理宠物。';
    const objectId = (id: string) => id === 'self' ? -1 :
      ownerSession.status.party.find(m => m && m.name === cmOf(id)?.state.charName)?.id;
    // 同一人整理自己的格子，直接用该角色的连接，不依赖队长缓存的队伍编号。
    const local = from === to;
    const sender = local && from !== 'self' ? cmOf(from)?.session : ownerSession;
    if (!sender) return '伙伴已离线。';
    const a = local ? -1 : objectId(from), b = local ? -1 : objectId(to);
    if (a == null || b == null) return '请让伙伴先入队。';
    const reply = await sender.sortPets(a, slot, pet, b, dest, other);
    if (reply === 'ok sort') return '';
    const errors: Record<string, string> = {
      'no ride': '跨角色转交骑乘宠前，请先下骑。', 'no mail': '邮件中的宠物不能移动。',
      'no locked': '战斗或交易结束后才能整理宠物。',
      'no party': '请确认伙伴已入队、在同一地图且没有战斗或交易。',
      'no changed': '宠物格内容已变化，请重新拖动。',
      'no busy': '正在转交，请稍候。', 'no timeout': '未收到结果，请先检查宠物位置。',
    };
    return errors[reply] ?? '队伍或宠物状态已变化，请重新选择。';
  };
  panels.onGivePet = (no, to) => { void cmOf(to)?.givePet(no).then(say); };
  panels.onDropPet = (member, no) => {
    (member === 'self' ? session : cmOf(member)?.session)?.dropPet(no);
  };
  panels.isGroundDrop = e => active() && world.isGroundDrop(e);
  panels.onBagStack = (item, owner, count) => {
    const source = act();
    if (active() && source.status === owner && owner.items[item.slot] === item)
      source.talk(`@bagstack ${item.slot} ${(item.flags >>> 11) - 1} ${item.pile} ${count}`);
  };
  panels.onDropItem = (slot, owner) => {
    const source = act();
    if (active() && source.status === owner) source.dropItem(slot);
  };
  // 12-16 老板：一键整理背包，连伙伴身上的一起（ui/bag_clean.ts）
  panels.onPileBag = () => {
    session.talk('@bagpile');
    eachCm(m => {
      if (m.state.online && (m.state.joined || m.state.inParty)) m.session?.talk('@bagpile');
    });
  };
  panels.mineComplete = () => !!((lastQuestFlags?.[0][0] ?? 0) & (1 << 27));
  panels.onCleanBag = () => {
    const holders: BagHolder[] = [{ name: '你', get palace() { return session.status.palace; }, get items() { return session.status.items; }, drop: (s) => session.dropItem(s) }];
    for (const m of companionMgrs) {
      const cs = m.session; const st = m.state;
      if (cs && st.online && (st.joined || st.inParty)) holders.push({ name: st.displayName, get palace() { return cs.status.palace; }, get items() { return cs.status.items; }, drop: (s) => cs.dropItem(s) });
    }
    const quizComplete = !!((lastQuestFlags?.[0][44 >> 5] ?? 0) & (1 << (44 & 31)));
    confirmClean(holders, (t) => chat.add(t), panels?.mineComplete() ?? false, quizComplete);
  };
  panels.onTakePet = (id, no) => { void cmOf(id)?.takePet(no).then(say); };
  panels.companionPetTransHint = id => cmOf(id)?.petTransHint() ?? '伙伴尚未上线。';
  panels.onCompanionPetTrans = (id, no) => { void cmOf(id)?.petTrans(no).then(say); };
  panels.onMemberAction = async (id) => {
    const cm = cmOf(id); if (!cm) return;
    const s = cm.state;
    if (s.inParty) {
      if (s.inBattle) { showBottomLine('战斗中不能离队'); return; }
      if (await ask(`让${s.displayName}离队？\n离队后可在「状况」里点「召回」让他归队。`)) { panels?.setView('self'); void cm.leave(); }
    } else void recallCompanion(cm);
  };
  // 召回（12-16 老板：别每次离队后又去广场找）：招募过的伙伴在哪都直接传到身边入队；没招募过的还是带路去广场认识
  const recallCompanion = async (cm: CompanionManager) => {
    const s = cm.state;
    if (s.inBattle || battle.active) { showBottomLine('战斗中不能召回'); return; }
    if (s.busy) { showBottomLine(`${s.displayName}正忙，等一下再召回`); return; }
    showBottomLine(`正在召回${s.displayName}…`);
    if (await cm.recruit()) panels?.openAs(cm.id);
  };
  panels.memberShortcut = () => {
    const avail = companionMgrs.filter(m => m.state.unlocked || m.state.joined);
    const back = avail.filter(m => m.state.met && !m.state.inParty);
    if (back.length) return { label: '召回', click: async () => {
      for (const m of back) await recallCompanion(m);
    } };
    const first = avail.find(m => !m.state.met && !m.state.joined);
    if (!first) return null;
    return { label: '招募', click: async () => {
      if (battle.active) return;
      const near = (m: CompanionManager) => {
        const h = m.def.home, here = world.miniInfo();
        return here?.floor === h.floor && here.self && Math.max(Math.abs(here.self.x - h.x), Math.abs(here.self.y - h.y)) <= 4;
      };
      const nearby = avail.find(m => !m.state.met && !m.state.joined && near(m));
      const failed = nearby?.canReplaceLegacy ? nearby : !nearby && avail.find(m => m.canReplaceLegacy);
      if (failed && !battle.active) {
        if (await ask(`旧伙伴「${failed.displayName}」登录失败。新建伙伴不会继承旧伙伴的等级、宠物或装备。已备份存档并确定新建吗？`))
          chat.add(await failed.replaceLegacy() ? '新伙伴已到广场，请按任务追踪邀请。' : '伙伴未到广场，请保留存档并重新登录。');
        return;
      }
      if (nearby && !battle.active) {
        if (await nearby.spawnAtHome() && near(nearby) && !battle.active) companionUI?.showRecruitDialog(nearby);
        return;
      }
      if (battle.active || !(await first.spawnAtHome())) return;
      const s = first.state;
      void ask(`${s.displayName}在${s.home.place}等你。\n要带路过去吗？`).then((go) => {
        if (go) { pendingAutoIdle = false; void world.navigateTo(s.home.floor, s.home.x, s.home.y, `${s.displayName}（${s.home.place}）`); }
      });
    } };
  };
  loadPetBase();   // 宠物成长模板（/api/petbase.json）先拉好，宠物窗、选宠物窗打分要用
  dialog.pets = () => petCards(ownerSession.status);
  dialog.shopRows = () => petShopRows(ownerSession.status, companionMgrs, world.miniInfo()?.floor);
  const toggleHd = () => {
    if (document.documentElement.classList.contains('original-only')) {
      alert('当前使用原版素材。请停止游戏，把可选的 OpenSA-HD-8.0.40.zip 放到游戏启动脚本旁，无需解压，然后重新启动。');
      return;
    }
    world.setHd(!world.hd); panels?.render('P');
  };
  panels.extraButtons = [
    { label: () => '系统', click: () => sysWin?.toggle() },
    { label: () => (world.hd ? '画质：高清(H)' : '画质：原图(H)'), click: toggleHd },
  ];
  sound.onChange = () => { hudBar?.setMuted(sound.settings.muted); if (sysWin?.isOpen) sysWin.render(); };
  // 常驻界面（M6-1）：左上、右上按钮石板，底部菜单；新窗口：系统设定、名片/邮件、相簿
  sysWin = new SystemWindow(document.body, {
    expRate: { get: () => expRate, set: rate => session.talk(`@xprate ${rate}`) },
    hd: toggleHd, hdLabel: () => (world.hd ? '高清' : '原图'),
    sound: {
      get: () => ({ bgm: sound.settings.bgm, se: sound.settings.se, stereo: sound.settings.stereo, pitch: sound.pitch }),
      set: (p) => { const { pitch, ...rest } = p; if (Object.keys(rest).length) sound.set(rest); if (pitch !== undefined) sound.setPitch(pitch); },
      beep: (ok) => sound.play(ok ? 'click' : 'no'),
    },
    // 原地登出（原版 login.cpp charLogout）：发 CharLogout 0，服务端存档后断线，回开头画面；先把 inGame 放下，免得断线弹“与服务器切断连线”
    logout: () => { stopBackground?.(); stopProfile?.(); inGame = false; eachCm((m) => m.destroy()); sound.playNo(206); session.charLogout(0); setTimeout(() => { session.close(); location.replace(location.pathname); }, 300); },   // 去掉网址里的自动登录参数，停在开头画面
    // 回记录点（原版 menu.cpp systemWndNo 1 → lssproto_CharLogout_send(1)）：服务端在战斗中、当队员时不让回，会自己在聊天里说
    recordPoint: () => session.charLogout(1),
    aiSetting: () => openAiWin(),
  });
  // 一键补血（道具优先，精灵缺气时按需回气，见 ui/quick_heal.ts），B 键同（H 已是切画质）
  // 12-15/12-16 老板：一键补血全队一起补——全队的精灵和肉放一起用，谁血少先补谁（ui/quick_heal.ts，服务端补丁 0097）
  doHeal = (opt) => {
    const healers: Healer[] = [];
    for (const m of companionMgrs) {
      const cs = m.session, st = m.state;
      if (cs && st.inParty && !st.inBattle) healers.push({ status: cs.status, useMagic: (slot, t) => cs.useMagic(slot, t), useItem: (slot, t) => cs.useItem(slot, t) });
    }
    healers.push({ status: session.status, useMagic: (slot, t) => session.useMagic(slot, t), useItem: (slot, t) => { sound.playNo(212); session.useItem(slot, t); } });
    void quickHeal({ healers, inBattle: () => battle.active, say: (t) => chat.add(t), ...opt });
  };
  noEnemy.attach((t) => session.talk(t));
  if (!noEnemyHooked) {
    noEnemyHooked = true;
    noEnemy.onChange(v => {
      hudBar?.setNoEnemy(v);
      if (v) chat.add('已切换为不遇敌');
    });
  }
  idle.attach({
    world: { tile: () => world.idleTile(), canEncounter: (x, y) => world.idleCanEncounter(x, y), walkable: (x, y) => world.idleWalkable(x, y), walkTo: (x, y) => world.idleWalkTo(x, y), busy: () => world.idleBusy(), stayEncount: () => session.stayEncount(),
      taskStop: (f,x,y) => questUI?.woodStop(f,x,y) || questUI?.orders.stop(f,x,y) || '',
      prepareItems: (f, x, y) => prepare(questUI?.supplies(f, x, y, undefined, true)) },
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
  panels.onProfession = (status) => prof.toggle(status);
  panels.onProfessionUpdate = (status) => prof.refresh(status);
  battle.prof = prof;
  (window as unknown as { __prof: ProfessionUI }).__prof = prof;
  pokedexWin?.box.remove();
  const pxWin = pokedexWin = new PokedexWindow(document.body, session.selfName);
  pxWin.isPure80 = isPure80;
  pxWin.onGoCatch = (pet, zone, autoIdle) => {
    if ((pet.minTrans ?? 0) > pxWin.getTrans()) { showBottomLine(`${pet.name}需要人物${pet.minTrans}转才能捕捉`); return; }
    pendingAutoIdle = autoIdle;
    void world.navigateTo(zone.fl, zone.x, zone.y, `${zone.label}（抓${pet.name}）`);
  };
  pxWin.getManor = () => ({ mask: session.status.manorMask, level: session.status.player.level ?? 0 });
  pxWin.onManor = m => {
    pxWin.close();
    guide.onGo(m.floor, m.x, m.y, m.manor + '骑乘认证官');
  };
  pxWin.getTrans = () => session.status.player.transmigration ?? 0;
  pxWin.getItems = () => session.status.items.concat(partyBags().flatMap(b => b.items));
  pxWin.requestCollection = () => session.requestQuestFlags();
  autoCatch.hunt = [];
  autoCatch.progress = [];
  autoCatch.getTrans = pxWin.getTrans;
  autoCatch.moonReady = () => session.status.items.some(it => it?.name === '很钝的斧') &&
    (pxWin.getTrans() >= 6 || (!!((lastQuestFlags?.[0][0] ?? 0) & 16) &&
     (pxWin.getTrans() > 3 || (pxWin.getTrans() === 3 && (session.status.player.level ?? 0) >= 100))));
  questHabitats = 0;
  autoCatch.getHabitats = () => questHabitats;
  pxWin.onClaim = (enemy) => {
    if (session.status.pets.filter(Boolean).length >= 5) { showBottomLine('宠物栏满了，空出一格再来领'); return false; }
    session.talk(`@dex ${enemy}`);
    return true;
  };
  pxWin.onGoPlace = (h) => { void world.navigateTo(h.fl, h.x, h.y, h.text.slice(0, 24)); };
  (window as unknown as { __pokedex: PokedexWindow }).__pokedex = pxWin;
  battle.onPokedex = () => pxWin.toggle();
  battle.onPets = () => panels?.togglePets();
  battle.onTactics = () => openAiWin();
  battle.onSeen = us => { pxWin.recordSeen(us); if (panels) panels.render('K', panels.viewing); };
  autoCatch.setCaughtCheck((name, gfx) => pxWin.hasKey(name, gfx));
  eachCm((m) => { if (m.session) pxWin.recordPets(m.session.status.pets); });   // 伙伴的宠物也算你的
  aiMode.mount(document.body);   // 右下“玩家模式/ＡＩ模式”，PageUp/PageDown 切换（原版 AI 模式）
  // 右上「動作」面板：自动战斗、原地遇敌开关（12-11 老板要的，ui/action_panel.ts）
  if (!autoCatchWin) {
    autoCatchWin = new AutoCatchWindow(document.body, {
      refresh: () => session.requestQuestFlags(),
      currentFloor: () => world.miniInfo()?.floor ?? 0,
      floorName: (f) => world.floorName(f),
    });
  }
  if (!actionWin) {
    const w = new ActionPanel(document.body, () => openAiWin(), () => autoCatchWin?.open());
    actionWin = w;
    w.onHeal = () => doHeal();
    // 「動作」钮按下的样子跟着面板开关；钮上的标记跟着自动战斗、原地遇敌的开关
    w.onOpenChange = (open) => hudBar?.setBtnOn('act', open);
    const mark = () => hudBar?.setActMark(aiMode.on, idle.on || idle.pendingStart);
    aiMode.onChange(mark); idle.onChange(mark);
  }
  // 人物动作（原版 field.cpp:4227-4251）：发 AC 并在本地播动作，或播本地头上表情；战斗中不触发
  openAiWin = () => {
    const name = session.status.player.name || session.selfName;
    if (!name) return;
    openTactics([{ name, label: '主角', status: session.status }, ...companionMgrs.flatMap(m => {
      const status = m.session?.status;
      const name = status?.player.name || m.state.charName;
      return name ? [{ name, label: m.displayName || name, status }] : [];
    })], aiWin);
  };
  actionWin.onCharAction = (a) => {
    sound.playNo(217);
    if (world.frozen) return;
    if (a.actionno !== undefined) { session.action(a.actionno); world.playSelfAction(a.actionno); }
    else if (a.emotionSpr !== undefined) world.playSelfEmotion(a.emotionSpr);
  };
  hudBar = new Hud(document.body, {
    mute: () => sound.toggleMute(), hd: toggleHd,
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
    travel: travel.open,
    refreshClock: () => session.requestQuestFlags(),
    setTime: phase => session.talk('@clock ' + phase),
    family: () => fam.toggleMenu(),
    angel: () => session.angelCall(),
    action: () => actionWin?.toggle(),
    idle: () => idle.toggle(),
    cycleEncounter: () => idle.cycleEncounter(),
    heal: () => doHeal(),
    noEnemy: () => {
      if (!noEnemy.available) { showBottomLine(noEnemyTip); chat.add(noEnemyTip); return; }
      idle.stop('');
      noEnemy.set(!noEnemy.wanted);
    },
    // 12-17 老板：動作面板里常用的拆到顶上
    autoBattle: () => aiMode.set(!aiMode.on),
    autoCatch: () => { autoCatch.set(!autoCatch.on); showBottomLine(`自动捉宠${autoCatch.on ? '开了（自动战斗时生效）' : '关了'}`); },
    pickCatch: () => autoCatchWin?.toggle(),
    dexCatch: () => { autoCatch.setDex(!autoCatch.dex); showBottomLine(`点亮图鉴${autoCatch.dex ? '开了（开着自动捉宠才抓）' : '关了'}`); },
    record: () => { void ask('回记录点？').then((go) => { if (go) session.charLogout(1); }); },
  });
  hudBar.setMuted(sound.settings.muted);
  hudBar.setActMark(aiMode.on, idle.on || idle.pendingStart);
  autoCatchWin.onOpenChange = open => hudBar?.setBtnOn('pick', open);
  pxWin.onRewardReady = ready => hudBar?.setRewardReady(ready);
  if (session.selfName) pxWin.refreshRewards();
  const litCatch = () => { hudBar?.setLit('catch', autoCatch.on); hudBar?.setLit('dex', autoCatch.dex); };
  litCatch(); autoCatch.onChange(litCatch);
  panels.onOpenChange = (which, open) => { markOpen(which, open); winSe(open); hudBar?.setOpen(which, open); };
  sysWin.onOpenChange = (open) => { markOpen('system', open); winSe(open); hudBar?.setOpen('system', open); };
  miniMap.onWinChange = (open) => { markOpen('map', open); winSe(open); hudBar?.setOpen('map', open); };
  mw.onOpenChange = (open) => { markOpen('mail', open); hudBar?.setOpen('mail', open); };
  pxWin.onOpenChange = (open) => { markOpen('album', open); winSe(open); hudBar?.setOpen('album', open); };
  battle.status = session.status;
  partyUI = new PartyUI(document.body, session.status);
  // 任务面板（Q，M5-4）：进度向服务端要（补丁 0019），“带路”交给 world
  questUI = new QuestPanel(document.body, session.status);
  questUI.rate = () => inGame ? expRate : null;
  questUI.onHandbookDex = source => pxWin.openGuide(source);
  questUI.onOpenChange = open => hudBar?.setOpen('quests', open);
  questUI.onMaleyFeed = (gen,batch) => session.talk(`@maley ${gen} ${batch ? 80 : 1}`);
  questUI.onRequest = () => session.requestQuestFlags();
  questUI.onService = text => session.talk(text);
  questUI.confirmService = ask;
  questUI.onExplore = reward => { session.talk('@explore ' + reward); session.requestQuestFlags(); };
  questUI.onPreparation = message => chat.add(message);
  questUI.floorName = (f) => world.floorName(f);
  questUI.pure80 = world.questRoutes;
  void world.loadFloors().then(() => {
    if (questUI && questUI.pure80 !== world.questRoutes) {
      questUI.pure80 = world.questRoutes;
      questUI.refresh(true);
    }
  });
  questUI.currentFloor = () => world.questTile()?.floor ?? 0;
  questUI.onGuide = (f, x, y, label, id, talk) => {
    // 详情页和完成页会挡住抵达时弹出的 NPC 对话，关手册但保留任务选择和追踪。
    if (questUI?.open) questUI.toggle();
    pendingAutoIdle = false;
    void prepare(questUI?.supplies(f, x, y, id), () => {
      if (world.frozen) showBottomLine(battle.active ? '战斗结束后继续带路' : '请先关掉对话或商店，关掉后继续带路');
      void world.navigateTo(f, x, y, label, id || talk ? true : 'training');
    });
  };
  const useQuestItem = async (name: string, confirm: string, need: Needs) => {
    if (questUI?.open) questUI.toggle();
    if (battle.active) { showBottomLine('战斗结束后再点前往'); return; }
    if (world.isFollower) { showBottomLine('正在跟随队长，请先离队或让队长带路'); return; }
    const floor = world.miniInfo()?.floor;
    if (!active() || !await ask(confirm)) return;
    const ready = () => {
      if (active() && world.miniInfo()?.floor === floor) return true;
      showBottomLine('角色状态或位置已变化，请重新点前往');
      return false;
    };
    if (!ready()) return;
    await prepare(need, () => {
      if (!ready()) return;
      const slot = owner.items.findIndex(i => name === '结界之羽' ? itemId(i) === 20831 : i?.name === name);
      if (slot < 0) { showBottomLine('请先把'+name+'放进自己的背包'); return; }
      world.navCancel();
      ownerSession.useItem(slot);
    });
  };
  questUI.onFeather = () => useQuestItem('结界之羽','使用一根结界之羽，前往黄泉之路？此行需要单人通过。',new Map([['结界之羽',1]]));
  questUI.onCrystal = () => useQuestItem('精神结晶','使用一颗精神结晶，返回蒙达山？组队时由队长带全队返回。',new Map([['精神结晶',1],['神圣驱魔咒语',1]]));
  questUI.onGoal = (g) => world.setGoal(g);
  questUI.currentPos = () => world.questTile() ?? { x: 0, y: 0 };
  questUI.seen = (who, spot) => !!world.miniInfo()?.actors.some((a) => a.name === who && (!spot || (a.x === spot.x && a.y === spot.y)));
  questUI.companionInfo = () => companionMgr ? companionMgr.questStepInfo() : null;
  questUI.partyPets = () => petPartners().flatMap(s => restingQuestPets(s).map(p => p && { ...p, holder: s.player.name, orderOk:freshOrderPet(s,p) }));
  // Count partners during battle too. The delivery dialog rechecks idle state and ownership.
  questUI.orderPartners = () => companionMgrs.flatMap(m => m.session && m.state.inParty ? [m.session.status] : []);
  autoCatch.orderTarget = (name,gfx) => questUI?.orders.wants(name,gfx) ?? false;
  questUI.onOrderCatch = (pet,zone) => { autoCatch.set(true);pxWin.onGoCatch(pet,zone,true); };
  questUI.partyItems = () => partyBags().flatMap(b => b.items);
  questUI.companionHolding = (name) => companionMgrs.find((m) => !m.state.inParty && m.hasItem(name))?.displayName ?? '';
  guide.onGo = (f, x, y, label) => { pendingAutoIdle = false; void world.navigateTo(f, x, y, label); };
  miniMap.attach(questUI.trackerEl);
  (window as unknown as { __quest: QuestPanel }).__quest = questUI;
  world.onFollowStep = (x, y) => { session.pos = { x, y }; };
  world.onTurn = (d) => session.turn(d);
  world.onPlayerMenu = (_id, name, sx, sy) => {
    const hit = companionMgrs.find((m) => m.isCompanionPlayer(name));
    if (hit) { companionUI?.showRecruitDialog(hit); return; }
    partyUI!.showMenu(name, sx, sy);
  };
  partyUI.onJoin = () => session.party(1);
  skillShop = new PetSkillShopUI(document.body, session.status);
  skillShop.members = () => panels?.members() ?? [];
  skillShop.statusOf = id => panels?.statusOf(id) ?? null;
  skillShop.onReply = (w, sel, data) => session.windowReply(w, sel, data);
  skillShop.onOpenChange = (open) => { markOpen('skillShop', open); winSe(open); world.frozen = !world.canUnfreeze(); if (open) idle.onWindow('开了商店'); };
  tradeUI = new TradeUI(document.body, session.status);
  tradeUI.onSend = (m) => { battleLog.push('TD> ' + m); session.trade(m); };
  tradeUI.onOpenChange = (open) => { markOpen('trade', open); world.frozen = !world.canUnfreeze(); if (open) idle.onWindow('开了交易'); };
  partyUI.onTrade = () => session.trade('D|D');
  partyUI.onCard = () => session.exchangeCard();
  partyUI.onFlags = (f) => { session.status.flags = f; session.setFlags(f); partyUI?.render(); };
  partyUI.onSwitchOpen = (open) => { markOpen('switch', open); hudBar?.setBtnOn('menu', open); };
  // Esc（12-11 老板：任务窗按 Esc 关不掉）：关最后打开的那个窗；什么都没开时开系统窗（原版）
  const pn = panels;
  escRegister(
    { name: '集市', isOpen: () => market.open, esc: () => market.close() },
    { name: '玩家菜单', isOpen: () => !!partyUI?.menuOpen, esc: () => partyUI?.closeMenu() },
    { name: '战斗指令', isOpen: () => battle.commandOpen, esc: () => battle.closeCommand() },
    { name: '改名', isOpen: () => pn.nameOpen, esc: () => pn.closeName() },
    { name: '伙伴对话', isOpen: () => !!companionUI?.modalOpen, esc: () => companionUI?.closeModal() },
    { name: '对话', isOpen: () => dialog.isOpen, esc: () => dialog.reply(BTN.CANCEL, '0') },
    { name: '商店', isOpen: () => shop.isOpen, esc: () => shop.leave() },
    { name: '宠物技能店', isOpen: () => !!skillShop?.isOpen, esc: () => skillShop?.close() },
    { name: '职业', isOpen: () => prof.isOpen, esc: () => prof.escape() },
    { name: '家族', isOpen: () => fam.isOpen, esc: () => fam.escapeTop() },
    { name: '交易', isOpen: () => !!tradeUI?.isOpen, esc: () => tradeUI?.cancel() },
    { name: '开关窗', isOpen: () => !!partyUI?.switchOpen, esc: () => partyUI?.closeSwitch() },
    { name: '动作', isOpen: () => !!actionWin?.isOpen, esc: () => actionWin?.close() },
    { name: '自动战斗设定', isOpen: () => aiWin.isOpen, esc: () => aiWin.close() },
    { name: '选要抓的宠', isOpen: () => !!autoCatchWin?.isOpen, esc: () => autoCatchWin?.close() },
    { name: '任务', isOpen: () => !!questUI?.open, esc: () => { if (questUI?.open) questUI.escape(); } },
    { name: '整张地图', isOpen: () => miniMap.bigOpen, esc: () => miniMap.toggleBig() },
    { name: '升级提示', isOpen: () => guide.isOpen, esc: () => guide.hide() },
    { name: '人物', isOpen: () => pn.boxOpen('status'), esc: () => pn.closeBox('status') },
    { name: '宠物', isOpen: () => pn.boxOpen('pets'), esc: () => pn.closeBox('pets') },
    { name: '道具', isOpen: () => pn.boxOpen('items'), esc: () => pn.closeBox('items') },
    { name: '地图', isOpen: () => miniMap.winOpen, esc: () => miniMap.closeWin() },
    { name: '邮件', isOpen: () => mw.isOpen, esc: () => mw.close() },
    { name: '宠物图鉴', isOpen: () => pxWin.isOpen, esc: () => pxWin.escape() },
    { name: '系统', isOpen: () => !!sysWin?.isOpen, esc: () => sysWin?.escape() },
    { name: '战斗结算', isOpen: () => battle.resultOpen, esc: () => battle.hideResult() },
  );
  escIdle(() => { if (inGame && !battle.active) sysWin?.open(); });
  (window as unknown as { __esc: () => string[] }).__esc = escOpen;
  dialog.onReply = (w, sel, data) => session.windowReply(w, sel, data);
  shop.onReply = (w, sel, data) => session.windowReply(w, sel, data);
  shop.gold = () => session.status.player?.gold ?? 0;
  shop.status = session.status;
  // 队友卖的东西标上名字：队里第 i 个人，伙伴用显示名（服务端补丁 0084）
  shop.buyers = () => {
    const list = [{ idx: 0, name: '你', status: session.status }];
    for (const m of companionMgrs) {
      const c = m.state, cs = m.session;
      if (!cs || !c.inParty) continue;
      const idx = session.status.party.findIndex((p) => p && p.name === c.charName);
      if (idx > 0) list.push({ idx, name: c.displayName, status: cs.status });
    }
    return list;
  };
  shop.memberName = (i) => {
    const n = session.status.party[i]?.name ?? '队友';
    const c = companionMgrs.map((m) => m.state).find((s) => s.charName === n);
    return c ? c.displayName : n;
  };
  const wsUrl = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  return session.login(wsUrl, user, pass);
}

/** 用选好的角色进入游戏，收起登录层、打开游戏界面 */
let inGame = false;
let stopBackground: (() => void) | undefined;
// 只绑定一次，每次按键都取当前角色的操作。方向键在地图走路之前交给对话框。
window.addEventListener('keydown', e => {
  if (inGame && hudBar) gameKey(e, hudBar.actions, dialog, chat, battle.active);
}, true);
let stopProfile: (() => void) | undefined;
let linkRole: ((name:string) => Promise<void>) | undefined;
async function enterGame(charName: string, face = 0) {
  // 角色进场只等游戏服。先切到本角色的本地缓存，联网合并完成后再挂伙伴。
  try { selectRole(loggedUser, charName); } catch { /* 本机存储不可用时仍能进场 */ }
  pokedexWin?.bindCharacter(charName);
  world.selfName = charName;
  session.status.face = face;
  mailWin?.setOwner(loggedUser, charName);   // 收到的信按账号+角色存在本机；服务端进游戏时就发名片表，所以要在登录前设好
  shrine.reset();
  shrineStage = '';
  await session.charLogin(charName);
  inGame = true;
  guide.enter(charName, session.status.player.level ?? 0);
  manorNotice();
  stopBackground?.();
  stopBackground = backgroundClock(elapsed => {
    if (!inGame) return;
    if (battle.active) battle.backgroundStep();
    else {
      idle.backgroundStep();
      world.backgroundStep(elapsed);
    }
  });
  charScreen.hide();
  sound.enterWorld();
  login.hidden = true; login.style.display = 'none'; hud.hidden = false; chat.show(); panels!.show(); hudBar?.show(); session.requestQuestFlags();
  pokedexWin?.refreshRewards();
  const link = linkRole;
  linkRole = undefined;
  if (link) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await link(charName);
        break;
      } catch (err) {
        if (!inGame) return;
        if (attempt === 1) {
          const profileHint = '队伍和图鉴未同步，原档保留。';
          chat.add(profileHint + (err instanceof Error ? err.message : '请重新登录。'));
          return;
        }
        chat.add('队伍和图鉴读取未完成，正在重试…');
        await new Promise(resolve => setTimeout(resolve, 1500));
        if (!inGame) return;
      }
    }
    if (!inGame) return;
    pokedexWin?.bindCharacter(charName);
    session.requestQuestFlags();
    pokedexWin?.recordPets(session.status.pets);
    pokedexWin?.refreshRewards();
    questUI?.reloadProfile();
  }
  stopProfile = watchProfile(() => chat.add('队伍和图鉴同步失败，请暂时不要切换设备。'));
  // M9 AI 伙伴 1~4：进入游戏后挂载管理器与对话框（几个伙伴共用一个对话框）
  eachCm((m) => m.destroy());
  companionUI?.destroy();
  const wsUrl = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  companionMgrs = [1, 2, 3, 4].map((idx) => {
    const cm: CompanionManager = new CompanionManager({
      wsUrl,
      ownerUser: loggedUser,
      ownerChar: charName,
      ownerSession: session, catchTeam: battle.catchTeam, onManualReady: () => battle.partnerReady(),
      ownerFloor: () => world.miniInfo()?.floor ?? 0,
      ownerPos: () => { const s = world.miniInfo()?.self; return s ? { x: s.x, y: s.y } : { x: session.pos.x, y: session.pos.y }; },
      walkable: (x, y) => world.idleWalkable(x, y),
      isDialogOpen: () => dialog.isOpen || !!companionUI?.modalOpen,
      onLearningPoints: learningTip,
      onChat: (t) => chat.add(t),
      onQuestRefresh: () => { if (questUI?.open) questUI.render(); else questUI?.updateTracker(); },
      onDoctorTip: (t, speaker, mgr) => companionUI?.showDoctorTip(t, speaker, mgr),
      onCompanionBattleResult: (gains) => battle.addCompanionResult(gains),
      onChange: () => {
        panels?.renderMembers();
        world.refreshCompanionLabels();
        checkReturning(cm);
      },
      onCompCraft: (ok,no,slot) => panels?.petSkillResult(ok,no,slot,cm.id),
      onCompStatus: (k) => { skillShop?.onStatus(k, cm.id); panels?.render(k, cm.id); if (k === 'I' || k === 'N' || k === 'K') questUI?.refresh(); if (k === 'K' && cm.session) pokedexWin?.recordPets(cm.session.status.pets); },   // 伙伴的宠物也记进图鉴
      onTip: (msg) => showBottomLine(msg),
    }, idx);
    return cm;
  });
  const cm = companionMgr = companionMgrs[0];
  const cui = companionUI = new CompanionUI(document.body, cm);
  cui.onGuide = (f, x, y, label) => { pendingAutoIdle = false; void world.navigateTo(f, x, y, label); };
  cui.onOpenPanels = (id) => panels?.openAs(id);
  cui.onClosed = () => setTimeout(() => eachCm((m) => m.onDialogClosed()), 50);
  (window as unknown as { __companion: CompanionManager; __companions: CompanionManager[]; __companionUI: CompanionUI }).__companion = cm;
  (window as unknown as { __companions: CompanionManager[] }).__companions = companionMgrs;
  (window as unknown as { __panels: unknown }).__panels = panels;   // 测试脚本用
  (window as unknown as { __companionUI: CompanionUI }).__companionUI = cui;
  eachCm(m => m.onOwnerSelf());
  if (lastQuestFlags) { const [e, n] = lastQuestFlags; eachCm((m) => m.onQuestFlags(e, n)); }
  window.addEventListener('beforeunload', () => eachCm((m) => m.destroy()), { once: true });

}

const charScreen = new CharScreen(login);
const disconnectBox = $('disconnect');
/** 连接断了。还在登录/选角色就退回登录表单；在游戏里照原版（process.cpp PROC_DISCONNECT_SERVER、
 *  field.cpp disconnectServer）：背景音乐淡出，画面往下掉走（越掉越快），正中一个无标题小窗
 *  “与服务器切断连线 / 回到开头画面 / 确定”，点“确定”回到输账号密码的画面。原版没有自动重连。 */
function onDisconnect() {
  panels?.closeCraft();
  shrine.reset();
  travel.close();
  idle.stop('');
  market.close();
  if (!inGame) {
    if (!form.hidden) return;   // 登录表单上的错误由 doLogin 自己说
    charScreen.hide(); form.hidden = false;
    showError('和服务端的连接断开了，请重新登录。');
    return;
  }
  stopBackground?.(); stopProfile?.();
  window.clearInterval(questMoveTimer);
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
let entering = false;
charScreen.onEnter = (c) => {
  if (entering || inGame) return;
  entering = true;
  charScreen.message('正在进入游戏…', false);
  enterGame(c.name, c.face).catch((e: Error) => charScreen.message(e.message)).finally(() => { entering = false; });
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
  linkRole = name => linkProfile(user, name, pass);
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
(window as unknown as { __cms: () => unknown }).__cms = () => companionMgrs;   // 测试用：看伙伴连线的状态
(window as unknown as { __dialog: DialogUI }).__dialog = dialog;
(window as unknown as { __battle: BattleUI }).__battle = battle;
(window as unknown as { __shop: ShopUI }).__shop = shop;
(window as unknown as { __trade: () => TradeUI | null }).__trade = () => tradeUI;
(window as unknown as { __sound: Sound }).__sound = sound;
