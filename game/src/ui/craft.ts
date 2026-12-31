import { openCraft as refineCraft } from './refine_craft.ts';
import { craftBook } from './craft_book.ts';
import { meatPlan } from './five_meat.ts';
import { dexKey } from '../store.ts';
import { shoppingList } from './pantry.ts';
import { menu, banquetShop } from './banquet.ts';
import { jadeBatch, jadeShop, openOrders } from './jade.ts';
import { EQUIP_SLOTS, type Item, type StatusStore } from '../net/status.ts';
import { sfx } from '../sfx.ts';

export const skillNames = { 200: '加工', 201: '料理', 202: '精炼' } as const;
export type Skill = keyof typeof skillNames;
type Place = [floor: number, x: number, y: number, name: string, kind?: number, fame?: number];
type Recipe = [id: number, name: string, gfx: number, type: number, memo: string, requirements: number[]];
export interface Book {
  materials: Record<number, [name: string, gfx: number, places: Place[]]>;
  needs: [atom: string, value: number, alternatives: number[]][];
  recipes: Recipe[];
}

const petGear = (id: number) => id >= 27001 && id <= 27090;
const itemId = (it: Item) => (it.flags >>> 11) - 1;
const quantity = (it: Item) => it.pile || 1;
export function eligible(it: Item, skill: Skill) {
  if ((itemId(it)>=19140 && itemId(it)<=19154) || itemId(it)===20630) return false;
  if (itemId(it) === 1816 || itemId(it) === 1820) return false;
  if (itemId(it) === 1861 || itemId(it) === 1862) return false;
  if (itemId(it) === 1718 || itemId(it) === 1719) return false;
  if (it.slot < EQUIP_SLOTS || !(it.flags & 2)) return false;
  return (it.type === 20) === (skill === 201);
}

export function artisans(s: StatusStore, skill: Skill) {
  return s.pets.flatMap((p, pet) => {
    const sk = s.petSkills[pet]?.find((k) => k.id === skill && k.field === 2);
    return p && sk && s.petState[pet] !== 4 ? [{ pet, slot: sk.slot, name: p.freeName || p.name }] : [];
  });
}

function category([id, , , t]: Recipe) {
  if (t === 20) return '料理';
  if (petGear(id)) return '宠装';
  if ([0, 1, 2, 3, 4, 17, 18, 19].includes(t)) return '武器';
  if ([5, 6, 7, 24, 25, 26, 27].includes(t)) return '防具';
  return t === 16 ? '其他' : '饰品';
}

export function plans(book: Book, skill: Skill, bag: Item[], dishes = new Set<number>()) {
  const stock = new Map<number, Item[]>();
  for (const it of bag) {
    if (!eligible(it, skill)) continue;
    const id = itemId(it);
    if (!stock.has(id)) stock.set(id, []);
    stock.get(id)!.push(it);
  }
  // 同一档的替代素材和同一叠的多个单位都按实际格号核算。
  const needs = book.needs.map(([atom, value, ids]) => {
    const choices = ids.filter((id) => stock.has(id));
    const items = choices.flatMap((id) => stock.get(id)!);
    return { atom, value, ids, items, have: items.reduce((n, it) => n + quantity(it), 0) };
  });
  return book.recipes
    .filter((r) => (r[3] === 20) === (skill === 201))
    .map((r) => {
      const [id, name, gfx, , memo, keys] = r;
      const lines = [...new Set(keys)].map((k) => ({ ...needs[k], count: keys.filter((x) => x === k).length }));
      const picked: Item[] = [];
      for (const line of lines) {
        let left = line.count;
        for (const it of line.items) {
          const n = Math.min(left, quantity(it) - picked.filter((x) => x === it).length);
          for (let i = 0; i < n; i++) picked.push(it);
          left -= n;
          if (!left) break;
        }
      }
      const missing = lines.filter((l) => l.have < l.count).length;
      // 普通宠物的非料理匹配上限为 2500。宠装另走专用判定。
      const limited = !petGear(id) && skill === 200 && lines.some((l) => l.value > 2500);
      const reference = limited || lines.some((l) => !l.ids.length);
      const known = skill !== 201 || dishes.has(id);
      return {
        id,
        name,
        gfx,
        known,
        memo: known ? memo : '',
        lines,
        category: skill === 201 ? (known ? '已点亮' : '未点亮') : category(r),
        missing,
        reference,
        limited,
        picked,
        ready: !reference && picked.length === keys.length,
      };
    })
    .sort(
      (a, b) =>
        Number(b.ready) - Number(a.ready) ||
        Number(a.reference) - Number(b.reference) ||
        a.missing - b.missing ||
        Number(petGear(b.id)) - Number(petGear(a.id)) ||
        a.id - b.id
    );
}

export function craftOutcome(before: (Item | null)[], picked: Item[], after: (Item | null)[], ok: number) {
  const diff = new Map<number, number>(),
    names = new Map<number, string>();
  const add = (it: Item, n: number) => {
    const id = itemId(it);
    names.set(id, it.name);
    diff.set(id, (diff.get(id) ?? 0) + n);
  };
  before.slice(EQUIP_SLOTS).forEach((it) => {
    if (it) add(it, -quantity(it));
  });
  after.slice(EQUIP_SLOTS).forEach((it) => {
    if (it) add(it, quantity(it));
  });
  if (!ok)
    return [...diff.values()].some((n) => n < 0) ? '未做成，已消耗材料。' : '未做成，材料未扣除。请查看聊天提示。';
  picked.forEach((it) => add(it, 1));
  const got = [...diff].filter(([, n]) => n > 0);
  return got.length === 1 ? '做成了「' + names.get(got[0][0]) + '」' : '制作完成，请查看背包。';
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}
function button(text: string, run: () => void, cls = '') {
  const b = el('button', cls.includes('craft-row') ? cls : 'noskin sk-plain ' + cls, text);
  b.type = 'button';
  b.onclick = run;
  return b;
}
function select(values: string[], change: (v: string) => void) {
  const s = el('select');
  for (const v of values) s.add(new Option(v, v));
  s.onchange = () => change(s.value);
  return s;
}

interface Host {
  refine: (id: number) => void;
  pure80?: boolean;
  pantry?: (text: string) => void;
  icon: (id: number) => Promise<string | null>;
  floor: (fl: number) => string;
  currentFloor: () => number;
  go: (fl: number, x: number, y: number, label: string) => void;
  send: (pet: number, slot: number, data: string) => boolean;
}
export function openCraft(s: StatusStore, skill: Skill, preferred: number, host: Host, target = -1) {
  if (skill === 202) return refineCraft(s, skill, preferred, host, target);
  const title = skillNames[skill];
  let library: Book | undefined;
  const win = el('dialog', 'sk-win');
  win.id = 'craftWin';
  win.dataset.popup = '1';
  win.dataset.mode = String(skill);
  const close = () => {
    win.close();
    win.remove();
  };
  win.addEventListener('dismiss', close);
  win.oncancel = close;
  win.setAttribute('aria-label', title);
  win.onkeydown = (e) => {
    if (e.key !== 'Escape') e.stopPropagation();
  };
  const icon = (gfx: number, known = true) => {
    const tile = el('span', known ? 'craft-icon' : 'craft-icon silhouette');
    const img = el('img');
    img.alt = '';
    img.draggable = false;
    host.icon(gfx).then((url) => {
      if (url) img.src = url;
    });
    tile.append(img);
    return tile;
  };
  let pet = preferred,
    free = false,
    chosen = -1,
    page = 0;
  let manual: Item[] = [],
    bag: Item[] = [],
    all: ReturnType<typeof plans> = [];
  let pending: { dish: number; pet: number; slot: number; before: (Item | null)[]; learned: Set<number>; picked: Item[] } | undefined;
  const mode = button('自由' + title, () => {
    free = !free;
    search.value = '';
    page = 0;
    manual = [];
    note.textContent = '';
    win.classList.remove('detail');
    refresh();
  });
  const pets = el('select');
  pets.setAttribute('aria-label', '制作宠物');
  pets.onchange = () => {
    pet = Number(pets.value);
    render();
  };
  const head = el('header'),
    count = el('small', 'craft-count');
  head.append(el('strong', 'sk-title-plain', title), pets, mode, button('关闭', close));
  const body = el('div', 'craft-body'),
    left = el('section', 'craft-index'),
    right = el('section', 'craft-detail');
  const search = el('input');
  search.type = 'search';
  search.placeholder = '查配方、材料或编号';
  const filter = () => {
    page = 0;
    chosen = -1;
    list.scrollTop = detail.scrollTop = 0;
    note.textContent = '';
    render();
  };
  search.oninput = filter;
  const group = select(['全部类别'], filter),
    status = select(['全部', '材料齐全', '只缺一种'], filter);
  const filters = el('div', 'craft-filters');
  filters.append(group, status);
  const list = el('div', 'craft-list'),
    pager = el('div', 'craft-pages');
  const back = button('返回列表', () => win.classList.remove('detail'), 'craft-back');
  const detail = el('div', 'craft-scroll'),
    note = el('div', 'craft-note'),
    foot = el('footer');
  const action = button('开始' + title, submit);
  const coralShop: Place = [1300,56,55,'特产品贩卖员'];
  const coralMaterial = (id:number) => skill === 200 && chosen === 4980 && (id === 11836 || id === 11876);
  const orders = () => skill === 201 && !free ? openOrders(s.jade) : [];
  const held = (id:number) => s.items.some(it=>it && itemId(it)===id);
  const iceMeals = () => skill===201 && !free && held(22849) && held(22854) && !held(22856) && !held(22855);
  const meat = () => skill===201 && !free ? meatPlan(s.items).dishes : [];
  const feast = () => skill === 201 && !free && s.banquet ? menu.filter(o=>!held(o.id)) : [];
  const moonShop: Place = [6009,27,16,'奇努伊的道具店'];
  const moonMaterial = (id:number) => skill===201 && chosen===12821 && [12143,12119,12183].includes(id);
  const feastMaterial = (id:number) => feast().some(o=>o.id===chosen && o.ingredients.includes(id));
  const work = skill === 200;
  const store = work ? 'workshop' : 'pantry';
  const query = work ? '@workshop' : '@pantry';
  const priceKey = (id:number) => work ? id : id-12050;
  const favorites = new Map<number,number>();
  const favoriteKey = dexKey('sa.workshop.favorites');
  if (work) {
    try {
      for (const [id,n] of JSON.parse(localStorage.getItem(favoriteKey) || '[]'))
        if (Number.isInteger(id) && Number.isInteger(n) && n>0 && n<=99) favorites.set(id,n);
    } catch { /* Storage may be unavailable. */ }
  }
  const cart: number[] = [];
  let custom = false, buying = false;
  function drawPantry(p: (typeof all)[number], book: Book) {
    if (!host.pantry) return;
    const shop = s[store];
    const box = el('div','craft-pantry');
    detail.append(box);
    if (!shop || shop.state === -1) {
      box.textContent = shop ? (work ? '完成契雷多的红珊瑚，永久解锁全队加工采购和配方收藏' : '完成梅尔吉的宴会，永久解锁全队料理采购') : '正在查询报价…';
      if (!shop) box.append(button('刷新报价',()=>host.pantry!(query)));
      return;
    }
    buying = false;
    const add = button('加入采购单 ＋1', () => { cart.push(p.id); render(); });
    add.disabled = p.reference || cart.length >= 99;
    box.append(add);
    if (work) {
      const count = cart.filter(id=>id===p.id).length || 1;
      const saved = favorites.get(p.id);
      const save = button(saved===count ? '★ 取消收藏' : (saved ? '更新收藏' : '☆ 收藏')+' ×'+count,()=>{
        if (saved===count) favorites.delete(p.id);
        else favorites.set(p.id,count);
        try { localStorage.setItem(favoriteKey,JSON.stringify([...favorites])); }
        catch { note.textContent='无法写入本机，仅本次窗口有效'; }
        render();
      });
      save.disabled = p.reference;
      box.append(save);
      if (favorites.size) {
        const list = el('select');
        list.setAttribute('aria-label','常用加工配方');
        list.add(new Option('从收藏加入采购单…',''));
        for (const [id,n] of favorites) {
          const recipe = all.find(r=>r.id===id && !r.reference);
          if (recipe) list.add(new Option(recipe.name+' ×'+n,String(id)));
        }
        list.onchange = () => {
          const id=Number(list.value), n=favorites.get(id);
          if (!n) return;
          if (cart.length+n>99) { note.textContent='采购单最多 99 件'; list.selectedIndex=0; return; }
          cart.push(...Array(n).fill(id));
          chosen=id;
          search.value='';
          group.selectedIndex=status.selectedIndex=0;
          render();
        };
        box.append(list);
      }
    }
    if (shop.state === -2) box.append(el('span','','回村后可补购'));
    if (shop.state > 0) {
      note.textContent = ['','补购完成','','清单已变，请重新核对','请留一格制作空间','队长石币不足','当前无法采购'][shop.state];
      shop.state = 0;
    }
    if (!cart.length) return;
    for (const id of new Set(cart)) {
      const row = el('div','pantry-row');
      const plus = button('＋', () => { cart.splice(cart.lastIndexOf(id)+1,0,id); render(); });
      plus.disabled = cart.length >= 99;
      row.append(el('span','craft-name',all.find(x=>x.id===id)!.name+' ×'+cart.filter(k=>k===id).length),
        button('－', () => { cart.splice(cart.lastIndexOf(id),1); render(); }), plus);
      box.append(row);
    }
    const plan = shoppingList(all,cart,shop.prices,s.items.slice(EQUIP_SLOTS).filter(it=>!it).length,work);
    const name = (id:number) => book.materials[id]?.[0] ?? '#'+id;
    if (plan.buy.size) box.append(el('div','','还需购买 · '+[...plan.buy].map(([id,n])=>name(id)+' ×'+n+'（单价'+shop.prices[priceKey(id)]+'）').join('、')));
    for (const [id,n] of plan.missing)
      box.append(el('div','',name(id)+' ×'+n+(shop.prices[priceKey(id)]===-1?' · 尚未到访出售地':' · 自行收集')));
    if (plan.deferred) box.append(el('div','', '预留一格，另有 '+plan.deferred+(work?' 件暂放不下':' 道暂放不下')));
    const buy = button('合并补购 · '+plan.total+' 石币', () => {
      if (buying || pending || s[store] !== shop) return;
      buying = true;
      buy.disabled = true;
      s[store] = undefined;
      host.pantry!(plan.command);
      setTimeout(()=>{ if (buying && win.open && !s[store]) host.pantry!(query); },3500);
    });
    buy.disabled = !plan.total || shop.state === -2 || plan.total > shop.gold;
    const make = button('按单制作 ×'+plan.ready.length, () => {
      if (pending || buying) return;
      custom = true;
      queue = [...plan.ready];
      nextDish();
    });
    make.disabled = !plan.ready.length || !artisans(s,skill).length || !s.items.slice(EQUIP_SLOTS).includes(null);
    if (plan.total > shop.gold) box.append(el('div','lack','还差 '+(plan.total-shop.gold)+' 石币'));
    if (plan.ready.length) box.append(el('div','',work ? '按原概率逐件加工，可能产出其他物品，失败暂停。' : '只做材料齐全的菜，普通料理按原成功率逐份制作，失败暂停。'));
    box.append(el('div','','队长余额 '+shop.gold+' 石币 · '+(work?'材料':'食材')+'放入当前背包'),buy,make,
      button('清空',()=>{ cart.length=0; render(); }));
  }
  let queue: number[] = [];
  function nextDish() {
    while (!custom && queue.length && menu.some(o=>o.id===queue[0]) &&
      (!feast().some(o=>o.id===queue[0]) || !all.some(p=>p.id===queue[0] && p.ready))) queue.shift();
    const id = queue.shift();
    if (!id || (!custom && id !== 12821 && ![...orders(),...feast(),...meat()].some(o=>o.id===id))) { custom=false; queue=[]; return; }
    chosen=id;
    search.value='';
    group.selectedIndex=status.selectedIndex=0;
    refresh();
    if (action.disabled || chosen !== id) {
      custom=false; queue=[];
      note.textContent='批量制作暂停，请检查材料、宠物和背包空位。';
      return;
    }
    submit();
  }
  left.append(search, filters, count, list, pager);
  right.append(back, detail, note, foot);
  body.append(left, right);
  win.append(head, body);
  document.body.append(win);
  win.showModal();

  function refresh() {
    if (!win.open || !library || pending) return;
    const tools = artisans(s, skill);
    if (!tools.some((t) => t.pet === pet)) pet = tools[0]?.pet ?? -1;
    pets.replaceChildren(...tools.map((t) => new Option(t.name + ' · Lv' + s.pets[t.pet]?.level, String(t.pet))));
    if (!tools.length) pets.add(new Option('没有会' + title + '的宠物', '-1'));
    pets.value = String(pet);
    pets.disabled = tools.length < 2;
    bag = s.items.filter((x): x is Item => !!x && eligible(x, skill));
    manual = manual.filter((it) => bag.includes(it));
    all = free ? [] : plans(library, skill, bag, s.dishes);
    const jobs=meat();
    for(const job of jobs) {
      const row=all.find(p=>p.id===job.id);
      if(!row) continue;
      row.picked=job.picked;
      row.ready=!job.missing;
      row.missing=Number(!!job.missing);
      row.lines[0]={...row.lines[0],items:job.picked,have:job.picked.length};
    }
    const pinned = [...jobs,...feast(),...orders()].map(o=>o.id);
    if (skill === 200 && held(21629)) pinned.push(21634);
    if (skill === 200 && !s.coral && (s.player.transmigration ?? 0) >= 2 && !s.items.some(it => it && [4980,1870,1871,1872].includes(itemId(it)))) pinned.push(4980);
    if (skill===201 && !held(12821) && (held(2207) || held(2208))) pinned.push(12821);
    if (iceMeals()) pinned.push(...[12700,12752,12903].filter(id=>!held(id)));
    if (pinned.length) all.sort((a,b) => Number(pinned.includes(b.id))-Number(pinned.includes(a.id)));
    if (!free && group.options.length === 1)
      for (const g of skill === 201 ? ['未点亮', '已点亮'] : new Set(all.map((p) => p.category)))
        group.add(new Option(g, g));
    render();
  }

  function sources(id: number) {
    const mat = library!.materials[id];
    const box = el('div', 'craft-sources');
    const places = (mat?.[2] ?? []).filter((p) => p[4] !== 4);
    const shop: Place = moonMaterial(id) ? moonShop : feastMaterial(id) ? [...banquetShop] : coralMaterial(id) ? coralShop : [...jadeShop];
    const linked = moonMaterial(id) || feastMaterial(id) || coralMaterial(id) || orders().some(o=>o.ingredients.includes(id));
    const list = linked ? [shop, ...places.filter(p=>p[0]!==shop[0])] : places;
    if (!list.length) box.textContent = '尚未核实获取地点';
    for (const [fl, x, y, who, kind, fame] of list) {
      const row = el('div', 'craft-place');
      if (kind === 3) {
        row.append(el('span', '', who));
        box.append(row);
        continue;
      }
      const label = (kind === 1 ? '掉落 · ' : kind === 2 ? '任务 · ' : '购买 · ') + who;
      const here = host.currentFloor();
      const gate = fl===5500 && here!==500 && here!==5500 ? '80级起，单人带不可思议的贝壳找萨村黑乌力'
        : fl===30692 && here!==30692 && here!==30696 ? '天空之岛剧情取得地戒指后，进入水之界取材'
        : id===1238 && fl===300 && x===205 && y===294 && !meatPlan(s.items).dishes.some(r=>r.id===12893 && r.missing)
          ? '需持贝丝的合约且尚缺大块肉' : '';
      row.append(el('span', '', label + '　' + host.floor(fl) + ' (' + x + ', ' + y + ')' +
        (fame ? ' · 另扣' + fame + '个人声望' : '') + (gate ? ' · '+gate : '')));
      if (!gate || (fl===5500 && (s.player.level??0)>=80 && held(2414) && !s.party[1])) {
        row.append(button('前往', () => {
          close();
          host.go(fl, x, y, kind === 1 ? '寻找' + who : who);
        }));
      }
      box.append(row);
    }
    return box;
  }

  function render() {
    if (!library || pending) return;
    const book = library,
      q = search.value.trim().toLowerCase();
    mode.textContent = free ? '配方' + title : '自由' + title;
    filters.hidden = free;
    pager.hidden = free;
    win.classList.toggle('free', free);
    search.placeholder = free ? '搜索背包材料' : '查配方、材料或编号';
    const scroll = list.scrollTop;
    list.replaceChildren();
    detail.replaceChildren();
    foot.replaceChildren();
    count.textContent = free
      ? '点击材料加入 · 点已选项移除'
      : skill === 201
        ? '料理图鉴　' + all.filter((p) => p.known).length + ' / ' + all.length
        : title + '配方　' + all.length + ' 条';
    let hint = '';
    if (free) {
      for (const it of bag.filter((i) => i.name.toLowerCase().includes(q))) {
        const n = manual.filter((x) => x === it).length;
        const b = button(
          '',
          () => {
            manual.push(it);
            render();
          },
          'noskin craft-row'
        );
        b.append(
          icon(it.gfx),
          el('span', 'craft-name', it.name),
          el('small', '', n === quantity(it) ? '已选完' : '余 ' + (quantity(it) - n) + ' ＋')
        );
        b.disabled = n >= quantity(it);
        list.append(b);
      }
      if (!list.childElementCount) list.append(el('p', '', '没有符合条件的' + (skill === 201 ? '食材' : '材料')));
      detail.append(el('b', '', '已选 ' + manual.length + ' 件 · 点击移除'));
      for (const it of new Set(manual)) {
        const b = button(
          '',
          () => {
            manual.splice(manual.indexOf(it), 1);
            render();
          },
          'noskin craft-row'
        );
        b.append(
          icon(it.gfx),
          el('span', 'craft-name', it.name + ' ×' + manual.filter((x) => x === it).length),
          el('small', '', '移除')
        );
        detail.append(b);
      }
      if (manual.length < 2) hint = '请至少选两件' + (skill === 201 ? '食材' : '材料');
      else if (manual.length > s.items.length - EQUIP_SLOTS) hint = '所选数量超出背包格数';
    } else {
      const rows = all.filter(
        (p) =>
          (!group.selectedIndex || p.category === group.value) &&
          (!status.selectedIndex || (status.selectedIndex === 1 ? p.ready : !p.reference && p.missing === 1)) &&
          (!q || (/^#\d+$/.test(q) ? q === '#' + p.id :
            (p.name + ' ' + p.id + ' ' + p.memo).toLowerCase().includes(q) ||
            p.lines.some(
              (l) => l.atom.includes(q) || l.ids.some((id) => book.materials[id][0].toLowerCase().includes(q))
            )))
      );
      const size = 24,
        pages = Math.max(1, Math.ceil(rows.length / size));
      page = Math.min(page, pages - 1);
      const keep = rows.findIndex((p) => p.id === chosen);
      if (keep >= 0) page = Math.floor(keep / size);
      const slice = rows.slice(page * size, (page + 1) * size);
      const p = slice.find((r) => r.id === chosen) ?? slice[0];
      chosen = p?.id ?? -1;
      for (const row of slice) {
        const b = button(
          '',
          () => {
            chosen = row.id;
            note.textContent = '';
            win.classList.add('detail');
            detail.scrollTop = 0;
            render();
          },
          'noskin craft-row'
        );
        b.classList.toggle('selected', row === p);
        b.title = row.known ? row.memo + '　#' + row.id : row.name;
        b.append(
          icon(row.gfx, row.known),
          el('span', 'craft-name', (meat().some(o=>o.id===row.id) ? '合约 · ' : feast().some(o=>o.id===row.id) ? '宴会 · ' : orders().some(o=>o.id===row.id) ? '勾玉 · ' : row.id === 4980 ? '红珊瑚 · ' : '') + row.name),
          el(
            'small',
            row.ready ? 'enough' : '',
            row.reference ? '查阅' : row.ready ? '齐全' : '缺' + row.missing + '种'
          )
        );
        list.append(b);
      }
      const turn = (d: number) => {
        page += d;
        chosen = -1;
        list.scrollTop = detail.scrollTop = 0;
        note.textContent = '';
        render();
      };
      const prev = button('上一页', () => turn(-1)),
        next = button('下一页', () => turn(1));
      prev.disabled = !page;
      next.disabled = page + 1 >= pages;
      pager.replaceChildren(prev, el('span', '', page + 1 + ' / ' + pages), next);
      if (!p) {
        list.append(el('p', '', '没有符合条件的配方'));
        hint = '请调整筛选条件';
      } else {
        const info = el('div', 'craft-product');
        const caption = el('div', 'craft-caption');
        caption.append(el('b', '', p.name));
        if (p.known) caption.append(el('div', 'craft-memo', p.memo));
        info.append(icon(p.gfx, p.known), caption);
        if (skill === 200) info.append(el('small', '', '#' + p.id));
        detail.append(info);
        drawPantry(p,book);
        detail.append(el('div', 'craft-rule', '所需材料 · 已有 / 需要'));
        for (const l of p.lines) {
          const id = l.items.length ? itemId(l.items[0]) : l.ids[0];
          const m = book.materials[id];
          const line = el('details', 'craft-material'),
            lab = el('summary');
          if (m) lab.append(icon(m[1]));
          const label = el('span', 'craft-name', m?.[0] ?? l.atom);
          const first: Place | undefined = moonMaterial(id) ? moonShop : feastMaterial(id) ? [...banquetShop] : coralMaterial(id) ? coralShop : orders().some(o=>o.ingredients.includes(id)) ? [...jadeShop] : m?.[2].find((p) => p[4] !== 4);
          let origin = '来源待核实';
          if (first?.[4] === 3) origin = '村镇集市';
          else if (first?.[4] === 1) origin = first[3] + '掉落';
          else if (first) origin = host.floor(first[0]);
          label.append(el('small', 'craft-origin', origin));
          lab.append(
            label,
            el('b', l.have >= l.count ? 'enough' : 'lack', l.have + ' / ' + l.count),
            el('small', 'craft-source-btn', '来源')
          );
          line.append(lab);
          line.ontoggle = () => {
            if (!line.open || line.children.length > 1) return;
            line.append(el('small', '', l.atom + ' · 目标成分值 ' + l.value));
            if (m) line.append(sources(id));
            if (l.ids.length > 1) {
              const other = l.ids.filter((x) => x !== id);
              const opts = el('select');
              opts.add(new Option('查看替代材料来源', ''));
              for (const x of other) opts.add(new Option(book.materials[x][0] + ' #' + x, String(x)));
              const extra = el('div');
              opts.onchange = () => extra.replaceChildren(...(opts.value ? [sources(Number(opts.value))] : []));
              line.append(opts, extra);
            }
            if (line.getBoundingClientRect().bottom > detail.getBoundingClientRect().bottom)
              line.scrollIntoView({ block: 'start' });
          };
          detail.append(line);
        }
        if (p.reference) hint = p.limited ? '超过普通宠物的匹配上限，仅供查阅' : '缺少同类原料记录，仅供查阅';
        else if (!p.ready) hint = '还缺 ' + p.missing + ' 种材料';
      }
    }
    list.scrollTop = scroll;
    if (!artisans(s, skill).length) {
      hint = '需学会' + title + '的宠物';
      foot.append(
        button('去学技能', () => {
          close();
          host.go(1003, 18, 13, '宠物技能店');
        })
      );
    } else if (!s.items.slice(EQUIP_SLOTS).includes(null)) hint = '请先腾出一格背包';
    action.disabled = !!hint;
    const order = orders().find(o=>o.id===chosen);
    const banquet = feast().some(o=>o.id===chosen);
    const readyMeat=meat().filter(row=>!row.missing);
    if(readyMeat.length) {
      const b=button('合约批量制作 ×'+readyMeat.length,()=>{
        if(pending) return;
        custom=false;
        queue=readyMeat.map(row=>row.id);
        nextDish();
      });
      b.disabled=!!pending || !artisans(s,skill).length;
      foot.append(b);
    }
    if (skill===201 && !free && !host.pure80 && chosen===12821 && (s.palace&1)) {
      const amount=(id:number)=>s.items.reduce((n,it)=>n+(it && itemId(it)===id ? quantity(it) : 0),0);
      const n=Math.min(s.palaceNeed-amount(12821),amount(12143),amount(12119),amount(12183));
      if(n>0) {
        const b=button('月宫大福 ×'+n,()=>{
          if(pending) return;
          custom=false;
          queue=Array(n).fill(12821);
          nextDish();
        });
        b.disabled=action.disabled;
        foot.append(b);
      }
    }
    if (order || feast().length) {
      const batch = order ? jadeBatch(s.jade,held) : feast().filter(o=>all.some(p=>p.id===o.id && p.ready)).map(o=>o.id);
      if (batch.length) {
        const b = button((order ? '批量制作 ×' : '宴会批量制作 ×')+batch.length, () => {
          if (pending) return;
          custom = false;
          queue = [...batch];
          nextDish();
        });
        b.title = order ? '每道未备好的勾玉料理各做一份，缺料时暂停' : '只做主角缺少的菜，缺料自动跳过';
        b.disabled = !!pending || !artisans(s,skill).length;
        foot.append(b);
      }
    }
    foot.prepend(
      el(
        'span',
        '',
        hint || (iceMeals() && chosen===12903 && !held(12903) ? '冰之魂交料理阶段，按配方制作首份豪华粥必成' :
          meat().some(o=>o.id===chosen) ? '合约指定料理必成' : chosen === 12821 && !free ? '中秋大福 · 成人仪式后必成' : banquet ? '宴会任务必成' : skill === 200 && !free && chosen === 4980 ? '红珊瑚任务加工必成' : order ? '勾玉任务必成' : petGear(chosen) && !free ? '宠装约千分之一，可能得到其他物品' : '随机产出，失败也可能耗材')
      )
    );
    foot.append(action);
  }

  function submit() {
    if (pending || action.disabled) return;
    const tool = artisans(s, skill).find((t) => t.pet === pet);
    const picked = free ? manual : all.find((p) => p.id === chosen && p.ready)?.picked;
    if (
      !tool ||
      !picked ||
      picked.length < 2 ||
      !s.items.slice(EQUIP_SLOTS).includes(null) ||
      picked.some(
        (it) => s.items[it.slot] !== it || !eligible(it, skill) || picked.filter((x) => x === it).length > quantity(it)
      )
    ) {
      custom = false; queue = [];
      note.textContent = '宠物或背包已变化，请重新选择';
      refresh();
      return;
    }
    pending = { dish: chosen, pet, slot: tool.slot, before: s.items.slice(), learned: s.dishes, picked: [...picked] };
    const prefix=meat().some(o=>o.id===chosen)?'B'+chosen+':':'';
    if (!host.send(pet, tool.slot, prefix+picked.map((it) => it.slot).join('|'))) {
      pending = undefined;
      custom = false; queue = [];
      note.textContent = '当前无法制作，请检查角色状态';
      return;
    }
    sfx.no(115);
    note.textContent = title + '中……';
    action.disabled = true;
    body.inert = true;
    mode.disabled = pets.disabled = true;
  }

  function result(ok: number, no: number, slot: number) {
    const run = pending;
    if (!run || run.pet !== no || run.slot !== slot) return;
    setTimeout(() => {
      if (!win.open || pending !== run) return;
      note.textContent = craftOutcome(run.before, run.picked, s.items, ok);
      const unlocked = skill === 201 && ok ? [...s.dishes].find((id) => !run.learned.has(id)) : undefined;
      if (unlocked !== undefined) {
        const dish = library?.recipes.find((r) => r[0] === unlocked);
        if (dish) {
          note.textContent = '首次做成「' + dish[1] + '」' + (free ? '　' + dish[4] : '');
          if (!free) {
            if (chosen !== unlocked) search.value = '';
            if (group.value === '未点亮') group.selectedIndex = 0;
            status.selectedIndex = 0;
            chosen = unlocked;
            detail.scrollTop = 0;
          }
        }
      }
      if (custom) {
        if (!ok) note.textContent += ' 批量制作已暂停。';
        cart.splice(cart.indexOf(run.dish),1);
        if (!queue.length || !ok || pet !== run.pet) custom = false;
      }
      if (!ok || pet !== run.pet) queue = [];
      pending = undefined;
      manual = [];
      body.inert = false;
      mode.disabled = false;
      refresh();
      if (queue.length) { nextDish(); return; }
      if (unlocked !== undefined && !free) list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
    }, 1000);
  }
  if (host.pantry) {
    s[store] = undefined;
    host.pantry(query);
  }
  async function load() {
    library = await craftBook();
    note.textContent = '';
    refresh();
  }
  note.textContent = '正在查阅配方…';
  load().catch(() => {
    note.textContent = '配方读取失败，请重新打开';
  });
  return { win, close, refresh, result };
}
