import { HD_QUERY, loadSpr, PET_PREVIEW_DIRS, pickPreviewSeq } from '../sprites.ts';
import type { CompanionManager } from '../companion/manager.ts';
import { lookFromFace, lookGfx, lookFace, mount, tiger, tigerNames } from '../companion/types.ts';
import { CHARS, SpritePreview } from './charmake.ts';
import { iconUrl } from './panels.ts';
import { showBottomLine } from './skin.ts';
import './style_window.css';

// Same order as the server's @style quote. The server checks unlocks and full-party substitutions.
const rides = [...tigerNames, '布洛多斯','布林帖斯','布拉奇多斯','斯天多斯','邦恩多斯',
  '帖拉所伊朵','罗多克雷','巴朵兰恩','左迪洛斯','格尔格','玛恩摩洛斯','朵拉比斯',
  '拉奇鲁哥','扬奇洛斯','卡达鲁卡斯','卡卡金宝','史卡鲁','白虎'];
const mountIds = [100351,100352,100353,100354,100396];

const rideIds = [100327,100328,100329,100330,...mountIds,
  100374,101576,100373,100372,100310,100358,100362,100279,100288,100283,100346,101532,100872];

export function openStyle(face: number, team: CompanionManager[], refresh: (id: string) => void) {
  if (document.querySelector('dialog.training[open]')) return;
  let m = team[0], current = m.look, base = lookGfx(current), chosen = { ...current };
  const dialog = document.createElement('dialog');
  dialog.className = 'training sk-win partner-style';
  dialog.dataset.popup = '';
  dialog.setAttribute('aria-label','伙伴造型');
  dialog.innerHTML = `<div class="sk-title-plain">伙伴造型</div>
    <div class="sk-members faces no-left partners" role="group" aria-label="选择伙伴"></div>
    <div class="body">
    <div class="compare"><div>当前</div><b>→</b><div>试装</div></div>
    <div class="caption">人物<small>50 万石币 · 含染发</small></div>
    <div class="sk-members faces people"></div>
    <div class="caption">发色<small class="dye">15 万石币</small></div>
    <div class="sk-members faces colors"></div>
    <details class="ride-book" open><summary>骑宠详情</summary>
      <div class="rides"></div>
      <div class="ride-info"><output></output><button type="button" class="noskin" aria-label="骑乘规则" aria-expanded="false">?</button></div>
      <p hidden>忠诚须满 100，骑术不低于宠物等级。还需满足出战、等级差和宠物转生要求。</p>
    </details></div>
    <div class="bill"><div class="notice"></div><div class="hint" role="status"></div></div>
    <footer><button class="noskin sk-plain">取消</button><button class="noskin sk-plain" disabled>确认修改</button></footer>`;
  const dye = dialog.querySelector('.dye')!;
  const [cancel, save] = dialog.querySelectorAll<HTMLButtonElement>('footer button');
  const hint = dialog.querySelector('.hint')!, notice = dialog.querySelector('.notice')!;
  const previews = Array.from(dialog.querySelectorAll('.compare div'), box => {
    const pv = new SpritePreview(88,84);
    pv.dir = 7;
    box.append(pv.canvas, document.createElement('span'));
    return pv;
  });
  const native = (look: typeof current) => [tiger(look), 4 + mountIds.indexOf(mount(look))];
  const label = (look: typeof current) => native(look).map(i=>rides[i]).join(' · ');
  const book = dialog.querySelector('details')!;
  const grid = book.querySelector('.rides')!;
  const info = book.querySelector('output')!;
  const help = book.querySelector('button')!;
  const rules = book.querySelector('p')!;
  help.onclick = () => {
    rules.hidden = !rules.hidden;
    help.setAttribute('aria-expanded', String(!rules.hidden));
    if (!rules.hidden) rules.scrollIntoView({block:'nearest'});
  };
  let rideFlags = '';
  function rideButton(name: string, i: number) {
    const btn = document.createElement('button');
    const img = new Image();
    img.alt = '';
    btn.append(img);
    const fallback = () => img.replaceWith(document.createTextNode(name));
    void loadSpr(rideIds[i]).then(spr => {
      const frame = pickPreviewSeq(spr, 3, 7, PET_PREVIEW_DIRS)?.frames[0];
      if (!frame) return fallback();
      const url = `/api/gfx/${frame.bmp}.png`;
      img.onerror = () => { img.onerror = fallback; img.src = url+'?orig=1'; };
      img.src = url+'?tier=1';
    });
    btn.onmouseenter = btn.onfocus = btn.onclick = () => {
      grid.querySelector('.picked')?.classList.remove('picked');
      btn.classList.add('picked');
      info.textContent = btn.getAttribute('aria-label');
    };
    grid.append(btn);
    return btn;
  }
  function showRides() {
    if (!book.open || !rideFlags) return;
    const matches = native(chosen);
    rides.forEach((name,i) => {
      const btn = grid.children[i] ?? rideButton(name,i);
      const status = rideFlags[i]==='2' && i<9 && !matches.includes(i) ? '3' : rideFlags[i];
      const required = i===21 ? '四圣兽挑战' : '图鉴查看庄园骑宠证';
      const picked = btn.classList.contains('picked');
      btn.className = 'noskin state'+status + (picked ? ' picked' : '');
      btn.setAttribute('aria-label', name+' · '+['造型不符',required,'已解锁','满队补位'][+status]);
      if (picked) info.textContent = btn.getAttribute('aria-label');
    });
  }
  book.ontoggle = () => {
    info.textContent = '';
    grid.querySelector('.picked')?.classList.remove('picked');
    if (book.open) {
      showRides();
      if (book.matches(':focus-within')) book.scrollIntoView({block:'nearest'});
    } else {
      rules.hidden = true;
      help.setAttribute('aria-expanded','false');
    }
  };
  const [before, after] = dialog.querySelectorAll('.compare span');
  let saving = false, loading = false;
  async function updatePortrait(btn: HTMLButtonElement, face: number, title: string) {
    const key = String(face);
    if (btn.dataset.face === key) return;
    btn.dataset.face = key;
    const url = await iconUrl(face);
    if (!url || btn.dataset.face !== key) return;
    // Keep the old portrait visible until the replacement is ready to paint.
    const img = new Image();
    img.alt = title;
    img.src = url;
    try { await img.decode(); } catch { return; }
    if (btn.dataset.face === key) btn.querySelector('img')!.replaceWith(img);
  }
  function portrait(box: Element, index: number, look: typeof current, active: boolean, title: string, caption?: string) {
    let btn = box.children[index] as HTMLButtonElement | undefined;
    if (!btn) {
      btn = document.createElement('button');
      btn.className = 'noskin sk-member';
      btn.append(new Image());
      if (caption) btn.append(document.createElement('span'));
      box.append(btn);
    }
    btn.classList.toggle('on', active);
    btn.setAttribute('aria-pressed', String(active));
    btn.setAttribute('aria-label', title);
    void updatePortrait(btn, lookFace(look), title);
    if (caption) btn.querySelector('span')!.textContent = caption;
    return btn;
  }
  function select(member: CompanionManager) {
    m = member;
    current = member.look;
    base = lookGfx(current);
    chosen = { ...current };
    const partners = dialog.querySelector('.partners')!;
    for (const [i, ally] of team.entries()) {
      const name = ally.state.displayName;
      const btn = portrait(partners, i, ally.look, ally===m, name, name);
      btn.onclick = () => { if (!saving && m!==ally) select(ally); };
    }
    void previews[0].set(base);
    before.textContent = label(current);
    void render();
  }
  function choices(kind: 'who'|'color', selector: string, count: number) {
    const box = dialog.querySelector(selector)!;
    for (let i=0; i<count; i++) {
      const look = { ...chosen, [kind]:i };
      const title = (kind==='who'?CHARS[i]:'发色'+(i+1)) + ' · ' + label(look);
      const btn = portrait(box, i, look, i===chosen[kind], title, kind==='color' ? tigerNames[tiger(look)] : undefined);
      btn.onclick = () => {
        if (saving || chosen[kind]===i) return;
        chosen[kind]=i;
        void render();
      };
    }
  }
  async function render() {
    const next = lookGfx(chosen);
    void previews[1].set(next);
    after.textContent = label(chosen);
    choices('who','.people',12);
    choices('color','.colors',4);
    // Keep the current layout until the server quotes the latest selection.
    save.onclick = null;
    save.setAttribute('aria-disabled','true');
    if (loading) return;
    loading = true;
    const member = m;
    const result = await member.style(next);
    loading = false;
    if (!dialog.open) return;
    if (member!==m || next!==lookGfx(chosen)) { void render(); return; }
    const [tag, old, target, cost, gold, drop, used, flags] = result.split(' ');
    if (tag!=='style' || +old!==base || +target!==next || flags?.length!==rides.length) {
      save.disabled = true;
      notice.textContent = '';
      rideFlags = '';
      grid.setAttribute('inert', '');
      hint.textContent=result==='no stylist'?'请回到美容师身边重新交谈。':'请确认伙伴仍在队，且没有战斗或交易。';
      return;
    }
    grid.removeAttribute('inert');
    dye.textContent = +used ? '15 万石币' : '15 万石币 · 首次免费';
    const others = [lookFromFace(face), ...team.filter(x=>x!==m && x.state.inParty).map(x=>x.look)];
    const same = others.filter(l=>l && tiger(l)===tiger(chosen)).length;
    notice.textContent = [same ? `另有 ${same} 人对应${rides[tiger(chosen)]}` : '', +drop ? '确认后自动下骑，宠物保留' : ''].filter(Boolean).join(' · ');
    rideFlags = flags;
    showRides();
    const fee = +cost;
    const action = chosen.who!==current.who ? '50 万石币 · 换人物含染发' : fee ? '15 万石币 · 染发' : '本次染发免费';
    hint.textContent = next===base ? '请选择人物或发色' :
      action + (fee>+gold?' · 石币不足':'');
    save.removeAttribute('aria-disabled');
    save.disabled = next===base || fee>+gold;
    save.onclick = async () => {
      if (saving || save.disabled) return;
      saving = save.disabled = cancel.disabled = true;
      const reply = await m.style(next, base, fee, +drop);
      saving = cancel.disabled = false;
      if (reply==='ok style') {
        dialog.close();
        refresh(m.id);
        showBottomLine(m.state.displayName+' 已更换造型 · '+action);
      } else hint.textContent = reply==='no gold'?'石币不足。':'请关闭后重新核对造型和余额。';
    };
  }
  cancel.onclick = () => dialog.close();
  dialog.oncancel = e => { if (saving) e.preventDefault(); };
  dialog.onkeydown = e => e.stopPropagation();
  dialog.addEventListener('dismiss',()=>{ if (!saving) dialog.close(); });
  dialog.onclose = () => { previews.forEach(p=>p.stop()); dialog.remove(); };
  document.body.append(dialog);
  dialog.showModal();
  select(m);
}
