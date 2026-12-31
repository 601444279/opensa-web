import { EQUIP_SLOTS, type Item, type StatusStore } from '../net/status.ts';
import { sfx } from '../sfx.ts';
import { baseGrade, isAppraisalBook, isRefineBook, refinement, refineHint, type Refinement } from './refine.ts';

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
  if (it.slot < EQUIP_SLOTS || !(it.flags & 2) || isRefineBook(it) || isAppraisalBook(it)) return false;
  return skill === 202 ? it.type === 16 : (it.type === 20) === (skill === 201);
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
        category: skill === 201 ? (known ? '已点亮' : '未点亮') : skill === 202 ? lines[0].atom : category(r),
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
        (skill === 202 ? a.lines[0].value - b.lines[0].value : 0) ||
        a.id - b.id
    );
}

export function craftOutcome(before: (Item | null)[], picked: Item[], after: (Item | null)[], ok: number, index?: Refinement) {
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
  if (index && got.length === 1) {
    const id = got[0][0];
    const grade = index.byId.get(id)?.[4];
    if (grade !== undefined) {
      const upgraded = grade > baseGrade(index, picked.map(itemId));
      return (upgraded ? '精炼成功，获得' : '未升阶，返还') + '「' + names.get(id) + '」';
    }
  }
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
  icon: (id: number) => Promise<string | null>;
  floor: (fl: number) => string;
  go: (fl: number, x: number, y: number, label: string) => void;
  refine: (id: number) => void;
  send: (pet: number, slot: number, data: string) => boolean;
}
let crafts: Book | undefined;
let refining: Refinement | undefined;
export function openCraft(s: StatusStore, skill: Skill, preferred: number, host: Host, target = -1) {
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
    chosen = target,
    page = 0;
  let manual: Item[] = [],
    bag: Item[] = [],
    all: ReturnType<typeof plans> = [];
  let pending: { pet: number; slot: number; before: (Item | null)[]; learned: Set<number>; picked: Item[] } | undefined;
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
  left.append(search, filters, count, list, pager);
  right.append(back, detail, note, foot);
  body.append(left, right);
  win.append(head, body);
  document.body.append(win);
  win.showModal();
  if (target >= 0) win.classList.add('detail');

  function refresh() {
    if (!win.open || !library || pending) return;
    const tools = artisans(s, skill);
    if (!tools.some((t) => t.pet === pet)) pet = tools[0]?.pet ?? -1;
    pets.replaceChildren(...tools.map((t) => new Option(t.name + ' · Lv' + s.pets[t.pet]?.level, String(t.pet))));
    if (!tools.length) pets.add(new Option('没有会' + title + '的宠物', '-1'));
    pets.value = String(pet);
    pets.disabled = tools.length < 2;
    bag = s.items.filter(
      (x): x is Item => !!x && eligible(x, skill) && (skill !== 202 || refining!.byId.has(itemId(x)))
    );
    manual = manual.filter((it) => bag.includes(it));
    all = free ? [] : plans(library, skill, bag, s.dishes);
    if (!free && group.options.length === 1)
      for (const g of skill === 201 ? ['未点亮', '已点亮'] : new Set(all.map((p) => p.category)))
        group.add(new Option(g, g));
    render();
  }

  function sources(id: number) {
    const mat = library!.materials[id];
    const box = el('div', 'craft-sources');
    if (mat?.[2].some((p) => p[4] === 4) || (skill === 202 && refining!.targets.has(id))) {
      const row = el('div', 'craft-place');
      row.append(el('span', '', '宠物精炼 · ' + mat[0]), button('去精炼', () => host.refine(id)));
      box.append(row);
    }
    if (!box.childElementCount && !mat?.[2].length) box.textContent = '尚未核实获取地点';
    for (const [fl, x, y, who, kind] of mat?.[2] ?? []) {
      if (kind === 4) continue;
      const row = el('div', 'craft-place');
      if (kind === 3) {
        row.append(el('span', '', who));
        box.append(row);
        continue;
      }
      const label = (kind === 1 ? '掉落 · ' : kind === 2 ? '任务 · ' : '购买 · ') + who;
      row.append(
        el('span', '', label + '　' + host.floor(fl) + ' (' + x + ', ' + y + ')'),
        button('前往', () => {
          close();
          host.go(fl, x, y, kind === 1 ? '寻找' + who : who);
        })
      );
      box.append(row);
    }
    return box;
  }

  function appraisal(atom: string, grade: number) {
    const level = s.appraisal[atom] ?? -1;
    const chance = Math.min(100, 70 + (free ? 8 * (manual.length - 2) : 0) + Math.floor(Math.max(0, level) / 5));
    const box = el('div', 'craft-appraisal');
    const row = el('div', 'craft-place');
    row.append(
      el('b', '', atom + '鉴定 · ' + (level < 0 ? '未学习' : '熟练度 ' + level + ' / 100')),
      button('找杉卓', () => {
        close();
        host.go(7511, 24, 9, '杉卓');
      })
    );
    box.append(
      row,
      el('div', '', '升阶率 ' + chance + '% · 成功得 ' + (grade + 1) + ' 级，失败返 1 件 ' + grade + ' 级'),
      el('small', '', level < 0 ? '未学鉴定也能精炼。增加投料可提高成功率。' : '投相同材料可练熟练度。增加投料或熟练度可提高成功率。')
    );
    const guide = el('details');
    guide.append(
      el('summary', '', '技能书与鉴定指引 ▾'),
      el('div', '', '完成「贝克的愿望」后再次对话领书，双击选择有空技能格的宠物学习。'),
      el('div', '', '完成「搜捕窃贼贝特汉」后可向杉卓补领精炼书或学习牙鉴定。每次投入完全相同的材料可练熟练度，达到 60 再领下一种。')
    );
    box.append(guide);
    detail.append(box);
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
        const material = skill === 202 ? refining!.byId.get(itemId(it)) : undefined;
        const mixed = material && manual.length && refining!.byId.get(itemId(manual[0]))?.[3] !== material[3];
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
          el('span', 'craft-name', it.name + (material ? ' · ' + material[4] + '级' : '')),
          el('small', '', mixed ? '不同成分' : n === quantity(it) ? '已选完' : '余 ' + (quantity(it) - n) + ' ＋')
        );
        b.disabled = n >= quantity(it) || !!mixed || (skill === 202 && manual.length >= 5);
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
      if (skill === 202) {
        const ids = manual.map(itemId);
        hint = refineHint(refining!, ids);
        if (!hint) appraisal(refining!.byId.get(ids[0])![3], baseGrade(refining!, ids));
      } else if (manual.length < 2) hint = '请至少选两件' + (skill === 201 ? '食材' : '材料');
      else if (manual.length > s.items.length - EQUIP_SLOTS) hint = '所选数量超出背包格数';
    } else {
      const rows = all.filter(
        (p) =>
          (!group.selectedIndex || p.category === group.value) &&
          (!status.selectedIndex || (status.selectedIndex === 1 ? p.ready : !p.reference && p.missing === 1)) &&
          (!q ||
            (p.name + ' ' + p.id + ' ' + p.memo).toLowerCase().includes(q) ||
            p.lines.some(
              (l) => l.atom.includes(q) || l.ids.some((id) => book.materials[id][0].toLowerCase().includes(q))
            ))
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
          el('span', 'craft-name', row.name),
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
        detail.append(info, el('div', 'craft-rule', '所需材料 · 已有 / 需要'));
        for (const l of p.lines) {
          const id = l.items.length ? itemId(l.items[0]) : l.ids[0];
          const m = book.materials[id];
          const line = el('details', 'craft-material'),
            lab = el('summary');
          if (m) lab.append(icon(m[1]));
          const label = el('span', 'craft-name', m?.[0] ?? l.atom);
          const first = m?.[2][0];
          let origin = '来源待核实';
          if (first?.[4] === 4) origin = '宠物精炼';
          else if (first?.[4] === 3) origin = '村镇集市';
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
            line.append(el('small', '', l.atom + (skill === 202 ? ' · ' + l.value + ' 级' : ' · 目标成分值 ' + l.value)));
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
        if (skill === 202) appraisal(p.lines[0].atom, p.lines[0].value);
        if (p.reference) hint = p.limited ? '超过普通宠物的匹配上限，仅供查阅' : '缺少同类原料记录，仅供查阅';
        else if (!p.ready) hint = '还缺 ' + p.missing + ' 种材料';
      }
    }
    list.scrollTop = scroll;
    if (!artisans(s, skill).length) {
      hint = '需学会' + title + '的宠物';
      if (skill === 202) {
        hint = s.items.some((it) => it && isRefineBook(it)) ? '请双击背包里的精炼书教宠物' : '完成任务 184 后再找贝克领书';
      }
      foot.append(
        button(skill === 202 ? '找贝克' : '去学技能', () => {
          close();
          if (skill === 202) host.go(8007, 7, 12, '贝克');
          else host.go(1003, 18, 13, '宠物技能店');
        })
      );
    } else if (!s.items.slice(EQUIP_SLOTS).includes(null)) hint = '请先腾出一格背包';
    action.disabled = !!hint;
    foot.prepend(
      el(
        'span',
        '',
        hint || (skill === 202 ? '投料会消耗所选材料' : petGear(chosen) && !free ? '宠装约千分之一，可能得到其他物品' : '随机产出，失败也可能耗材')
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
      (skill === 202 && refineHint(refining!, picked.map(itemId))) ||
      !s.items.slice(EQUIP_SLOTS).includes(null) ||
      picked.some(
        (it) => s.items[it.slot] !== it || !eligible(it, skill) || picked.filter((x) => x === it).length > quantity(it)
      )
    ) {
      note.textContent = '宠物或背包已变化，请重新选择';
      refresh();
      return;
    }
    pending = { pet, slot: tool.slot, before: s.items.slice(), learned: s.dishes, picked: [...picked] };
    if (!host.send(pet, tool.slot, picked.map((it) => it.slot).join('|'))) {
      pending = undefined;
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
      note.textContent = craftOutcome(run.before, run.picked, s.items, ok, skill === 202 ? refining : undefined);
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
      pending = undefined;
      manual = [];
      body.inert = false;
      mode.disabled = false;
      refresh();
      if (unlocked !== undefined && !free) list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
    }, 1000);
  }
  async function load() {
    if (skill !== 202 && !crafts) {
      const response = await fetch(new URL('../data/craft.json', import.meta.url));
      crafts = await response.json();
    }
    if (skill === 202 && !refining) {
      const response = await fetch(new URL('../data/refine.json', import.meta.url));
      refining = refinement(await response.json());
    }
    library = skill === 202 ? refining!.book : crafts;
    note.textContent = '';
    refresh();
    if (target >= 0) list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
  }
  note.textContent = '正在查阅配方…';
  load().catch(() => {
    note.textContent = '配方读取失败，请重新打开';
  });
  return { win, close, refresh, result };
}
