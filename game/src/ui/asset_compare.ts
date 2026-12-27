// 图形对比窗口：按宠物、人物、NPC、道具四类浏览原版与高清图集。
// 只懒加载当前选中的造型；预览用独立画布，不读写游戏当前的 graphicsVariant。

import { SkWindow } from './windows.ts';
import { showBottomLine, U } from './skin.ts';
import {
  actionName,
  compareFrameRect,
  coverageKind,
  coverageLabel,
  filterCatalogItems,
  fitFrames,
  frameFallsBack,
  nextPlaybackDir,
  playbackFitFrames,
  playbackFrameIndex,
  selectPlayback,
  type CompareCatalog,
  type CompareCatalogCategory,
  type CompareCatalogItem,
  type CompareFrame,
  type ComparePlayback,
  type CompareSpr,
  type CatalogHdFilter,
  type CoverageKind,
} from './asset_compare_model.ts';
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, cls = '', text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}

function button(cls: string, text: string, click: () => void): HTMLButtonElement {
  const node = el('button', `${cls} noskin`, text);
  node.type = 'button';
  node.onclick = click;
  return node;
}

const COVERAGE_TEXT: Record<CoverageKind, string> = {
  full: '完整',
  partial: '部分',
  none: '无高清',
  empty: '无数据',
};

export class AssetCompareWindow extends SkWindow {
  private tabsEl: HTMLDivElement;
  private packEl: HTMLSpanElement;
  private refreshBtn: HTMLButtonElement;
  private searchInput: HTMLInputElement;
  private hdFiltersEl: HTMLDivElement;
  private countEl: HTMLDivElement;
  private listEl: HTMLDivElement;
  private nameEl: HTMLElement;
  private idEl: HTMLSpanElement;
  private aliasEl: HTMLDivElement;
  private coverageEl: HTMLSpanElement;
  private frameEl: HTMLSpanElement;
  private origWrap: HTMLDivElement;
  private hdWrap: HTMLDivElement;
  private origCanvas: HTMLCanvasElement;
  private hdCanvas: HTMLCanvasElement;
  private missingEl: HTMLDivElement;
  private stateEl: HTMLDivElement;
  private actionsEl: HTMLDivElement;
  private dirsEl: HTMLDivElement;
  private dirsRow: HTMLDivElement;

  private catalog: CompareCatalog | null = null;
  private categoryId = 'pets';
  private query = '';
  private hdFilter: CatalogHdFilter = 'all';
  private visible: CompareCatalogItem[] = [];
  private itemButtons = new Map<string, HTMLButtonElement>();
  private selectedByCategory = new Map<string, string>();
  private selectedId: string | null = null;
  private spriteLoaded = false;
  private loadedSprite = -1;
  private catalogSeq = 0;
  private loadToken = 0;

  private spr: CompareSpr | null = null;
  private playback: ComparePlayback | null = null;
  private fitFrames: CompareFrame[] = [];
  private sources: Record<string, 'hd' | 'orig'> = {};
  private images = new Map<string, HTMLImageElement>();
  private imageRevision = 0;
  private selectedAction: number | undefined;
  private selectedDir: number | undefined;
  private frameIndex = 0;
  private startedAt = 0;
  private raf = 0;
  private requestedDirect = new Set<string>();
  private resizeObserver: ResizeObserver | null = null;

  constructor(host: HTMLElement) {
    super(host, 'assetCompareWin', '图形对比', 'left');
    this.body.classList.add('ac-body');
    this.box.tabIndex = -1;

    const top = el('div', 'ac-top');
    this.tabsEl = el('div', 'ac-tabs');
    this.packEl = el('span', 'ac-pack', '高清包：检测中');
    this.refreshBtn = button('ac-refresh', '刷新', () => { void this.refreshCatalog(true); });
    this.refreshBtn.title = '重新读取高清包目录和当前造型的高清贴图';
    top.append(this.tabsEl, this.packEl, this.refreshBtn);

    const main = el('div', 'ac-main');
    const side = el('aside', 'ac-side');
    this.searchInput = document.createElement('input');
    this.searchInput.type = 'search';
    this.searchInput.className = 'ac-search';
    this.searchInput.placeholder = '搜索名称或编号…';
    this.searchInput.setAttribute('aria-label', '搜索图形素材');
    this.searchInput.oninput = () => {
      this.query = this.searchInput.value.trim();
      this.applyFilters();
    };
    this.searchInput.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.close();
    });
    this.hdFiltersEl = el('div', 'ac-hd-filters');
    this.hdFiltersEl.setAttribute('role', 'group');
    this.hdFiltersEl.setAttribute('aria-label', '按高清状态筛选');
    this.countEl = el('div', 'ac-count', '正在读取素材目录…');
    this.listEl = el('div', 'ac-list');
    side.append(this.searchInput, this.hdFiltersEl, this.countEl, this.listEl);

    const stage = el('section', 'ac-stage');
    const head = el('header', 'ac-head');
    const headLeft = el('div', 'ac-head-left');
    const nameRow = el('div', 'ac-name-row');
    this.nameEl = el('b', 'ac-name', '选择一个对象');
    this.idEl = el('span', 'ac-id');
    nameRow.append(this.nameEl, this.idEl);
    this.aliasEl = el('div', 'ac-aliases');
    headLeft.append(nameRow, this.aliasEl);
    const headRight = el('div', 'ac-head-right');
    this.coverageEl = el('span', 'ac-coverage');
    this.frameEl = el('span', 'ac-frame');
    headRight.append(this.coverageEl, this.frameEl);
    head.append(headLeft, headRight);

    const work = el('div', 'ac-work');
    const viewers = el('div', 'ac-viewers');
    const viewer = (variant: AvatarVariant): {
      wrap: HTMLDivElement; canvas: HTMLCanvasElement;
    } => {
      const panel = el('div', 'ac-viewer');
      panel.dataset.side = variant;
      const label = el('div', 'ac-viewer-head');
      label.append(
        el('b', '', variant === 'orig' ? '原版' : '高清包'),
        el('small', '', variant === 'orig' ? '原版像素' : '缺帧自动回退'),
      );
      const wrap = el('div', 'ac-canvas-wrap');
      const canvas = document.createElement('canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', variant === 'orig' ? '原版图形预览' : '高清图形预览');
      wrap.append(canvas);
      panel.append(label, wrap);
      viewers.append(panel);
      return { wrap, canvas };
    };
    const orig = viewer('orig');
    const hd = viewer('hd');
    this.origWrap = orig.wrap;
    this.origCanvas = orig.canvas;
    this.hdWrap = hd.wrap;
    this.hdCanvas = hd.canvas;
    this.bindTurn(this.origWrap, this.origCanvas);
    this.bindTurn(this.hdWrap, this.hdCanvas);
    this.missingEl = el('div', 'ac-missing', '该帧暂无高清（回退原版）');
    this.missingEl.hidden = true;
    this.hdWrap.append(this.missingEl);
    work.append(viewers);
    this.stateEl = el('div', 'ac-state', '正在读取素材目录…');
    work.append(this.stateEl);

    const controls = el('div', 'ac-controls');
    const actionRow = el('div', 'ac-control-row');
    actionRow.append(el('span', 'ac-control-label', '动作'));
    this.actionsEl = el('div', 'ac-control-items ac-actions');
    actionRow.append(this.actionsEl);
    this.dirsRow = el('div', 'ac-control-row');
    this.dirsRow.append(el('span', 'ac-control-label', '方向'));
    this.dirsEl = el('div', 'ac-control-items ac-dirs');
    this.dirsRow.append(this.dirsEl);
    controls.append(actionRow, this.dirsRow);

    stage.append(head, work, controls);
    main.append(side, stage);
    this.body.replaceChildren(top, main);

    this.renderHdFilters();
    this.initPlaceholder();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.isOpen) this.drawFrame();
      });
      this.resizeObserver.observe(this.origWrap);
      this.resizeObserver.observe(this.hdWrap);
    }
  }

  override open(): void {
    if (this.isOpen) {
      void this.refreshCatalog(true);
      return;
    }
    super.open();
    this.box.focus({ preventScroll: true });
    void this.refreshCatalog(true);
  }

  override close(): void {
    if (!this.isOpen) return;
    this.catalogSeq++;
    this.loadToken++;
    this.stopAnimation();
    this.images.clear();
    this.requestedDirect.clear();
    showBottomLine('');
    super.close();
  }

  dispose(): void {
    this.close();
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.box.remove();
  }

  private initPlaceholder(): void {
    this.showState('正在读取素材目录…');
    this.renderHeader(null);
    this.updateFrameMeta();
    this.renderControls();
  }

  private currentCategory(): CompareCatalogCategory | null {
    return this.catalog?.categories.find((cat) => cat.id === this.categoryId)
      ?? this.catalog?.categories[0]
      ?? null;
  }

  private async refreshCatalog(forceReload: boolean): Promise<void> {
    const seq = ++this.catalogSeq;
    this.refreshBtn.disabled = true;
    this.packEl.textContent = '高清包：正在读取…';
    if (!this.catalog) this.showState('正在读取素材目录…');
    let data: CompareCatalog;
    try {
      const response = await fetch('/api/gallery/catalog.json', { cache: 'no-store' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      data = await response.json() as CompareCatalog;
      if (!Array.isArray(data.categories) || !data.categories.length) {
        throw new Error('素材目录为空');
      }
    } catch {
      if (seq !== this.catalogSeq || !this.isOpen) return;
      this.refreshBtn.disabled = false;
      this.packEl.textContent = '高清包：读取失败';
      this.packEl.classList.add('warn');
      this.showState('读取素材目录失败，请确认素材服务已启动后点右上角“刷新”。');
      return;
    }
    if (seq !== this.catalogSeq || !this.isOpen) return;

    this.catalog = data;
    this.refreshBtn.disabled = false;
    if (!data.categories.some((cat) => cat.id === this.categoryId)) {
      this.categoryId = data.categories[0].id;
    }
    const layers = data.hdPack?.layers?.length ?? 0;
    const available = !!data.hdPack?.available;
    this.packEl.textContent = available
      ? `高清包：已加载${layers ? ` ${layers} 层` : ''}`
      : '高清包：未检测到';
    this.packEl.title = data.hdPack?.layers?.length
      ? `图层优先级：${data.hdPack.layers.join(' → ')}`
      : '未找到可用的高清包目录';
    this.packEl.classList.toggle('warn', !available);

    this.renderTabs();
    const visible = this.filteredItems();
    const preferred = this.selectedByCategory.get(this.categoryId);
    const next = visible.find((item) => item.id === preferred)?.id
      ?? visible[0]?.id
      ?? null;
    this.renderList();
    this.pickItem(next, { forceReload });
  }

  private filteredItems(): CompareCatalogItem[] {
    return filterCatalogItems(this.currentCategory()?.items ?? [], this.query, this.hdFilter);
  }

  private renderHdFilters(): void {
    const options: readonly { id: CatalogHdFilter; label: string; tip: string }[] = [
      { id: 'all', label: '全部', tip: '显示全部素材' },
      { id: 'hd', label: '高清', tip: '只显示至少有一帧高清的素材' },
      { id: 'none', label: '未高清', tip: '只显示尚未包含任何高清帧的素材' },
    ];
    const frag = document.createDocumentFragment();
    for (const option of options) {
      const node = button('ac-hd-btn', option.label, () => this.setHdFilter(option.id));
      node.dataset.hd = option.id;
      node.title = option.tip;
      node.setAttribute('aria-pressed', option.id === this.hdFilter ? 'true' : 'false');
      node.classList.toggle('on', option.id === this.hdFilter);
      frag.append(node);
    }
    this.hdFiltersEl.replaceChildren(frag);
  }

  private setHdFilter(filter: CatalogHdFilter): void {
    if (this.hdFilter === filter) return;
    this.hdFilter = filter;
    this.renderHdFilters();
    this.applyFilters();
  }

  private applyFilters(): void {
    this.renderList();
    if (this.selectedId && this.visible.some((item) => item.id === this.selectedId)) {
      this.markSelected();
      return;
    }
    this.pickItem(this.visible[0]?.id ?? null);
  }

  private renderTabs(): void {
    const frag = document.createDocumentFragment();
    for (const category of this.catalog?.categories ?? []) {
      const node = button('ac-tab', `${category.label} ${category.items.length}`, () => {
        this.setCategory(category.id);
      });
      node.dataset.category = category.id;
      node.setAttribute('aria-pressed', category.id === this.categoryId ? 'true' : 'false');
      node.classList.toggle('on', category.id === this.categoryId);
      frag.append(node);
    }
    this.tabsEl.replaceChildren(frag);
  }

  private setCategory(categoryId: string): void {
    if (this.categoryId === categoryId) return;
    this.categoryId = categoryId;
    this.renderTabs();
    const visible = this.filteredItems();
    const preferred = this.selectedByCategory.get(categoryId);
    const next = visible.find((item) => item.id === preferred)?.id
      ?? visible[0]?.id
      ?? null;
    this.renderList();
    this.pickItem(next);
  }

  private renderList(): void {
    this.visible = this.filteredItems();
    const total = this.currentCategory()?.items.length ?? 0;
    this.countEl.textContent = `${this.visible.length} / ${total} 项`;
    this.itemButtons.clear();
    const frag = document.createDocumentFragment();
    for (const item of this.visible) {
      const row = button('ac-item', '', () => {
        this.pickItem(item.id);
      });
      row.dataset.id = item.id;
      row.dataset.sprite = String(item.sprite);
      const kind = coverageKind(item.coverage);
      const text = el('span', 'ac-item-text');
      text.append(
        el('b', 'ac-item-name', item.name),
        el('small', 'ac-item-id', `#${item.sprite}`),
      );
      const badge = el('span', `ac-item-badge ${kind}`, COVERAGE_TEXT[kind]);
      badge.title = coverageLabel(item.coverage);
      row.append(text, badge);
      row.title = `${item.name} · 造型 ${item.sprite} · ${coverageLabel(item.coverage)}`;
      row.onpointerenter = () => showBottomLine(row.title);
      row.onpointerleave = () => showBottomLine('');
      this.itemButtons.set(item.id, row);
      frag.append(row);
    }
    if (!this.visible.length) {
      frag.append(el('div', 'ac-list-empty', '没有匹配的素材'));
    }
    this.listEl.replaceChildren(frag);
    this.markSelected();
  }

  private markSelected(): void {
    for (const [id, node] of this.itemButtons) {
      const on = id === this.selectedId;
      node.classList.toggle('on', on);
      node.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  private pickItem(
    id: string | null,
    opts: { forceReload?: boolean } = {},
  ): void {
    const item = (this.currentCategory()?.items ?? []).find((row) => row.id === id) ?? null;
    const sameSprite = item
      && this.selectedId === item.id
      && this.spriteLoaded
      && this.loadedSprite === item.sprite;
    this.selectedId = item?.id ?? null;
    if (item) this.selectedByCategory.set(this.categoryId, item.id);
    this.markSelected();
    this.renderHeader(item);
    if (!item) {
      this.loadToken++;
      this.stopAnimation();
      this.spriteLoaded = false;
      this.loadedSprite = -1;
      this.spr = null;
      this.playback = null;
      this.sources = {};
      this.images.clear();
      this.requestedDirect.clear();
      this.clearCanvases();
      this.updateFrameMeta();
      this.renderControls();
      this.showState('这一分类没有匹配的素材');
      return;
    }
    if (sameSprite && !opts.forceReload) return;
    void this.loadSelected(item, !!opts.forceReload);
  }

  private renderHeader(item: CompareCatalogItem | null): void {
    if (!item) {
      this.nameEl.textContent = '选择一个对象';
      this.idEl.textContent = '';
      this.aliasEl.textContent = '';
      this.coverageEl.textContent = '';
      this.coverageEl.className = 'ac-coverage';
      return;
    }
    this.nameEl.textContent = item.name;
    this.nameEl.title = item.name;
    this.idEl.textContent = `造型 #${item.sprite}`;
    const aliases = (item.aliases ?? []).filter((name) => name && name !== item.name);
    this.aliasEl.textContent = aliases.length ? `别名：${aliases.join(' / ')}` : '';
    this.coverageEl.textContent = coverageLabel(item.coverage);
    this.coverageEl.className = `ac-coverage ${coverageKind(item.coverage)}`;
  }

  private async loadSelected(item: CompareCatalogItem, forceReload: boolean): Promise<void> {
    const token = ++this.loadToken;
    this.spriteLoaded = false;
    this.loadedSprite = -1;
    this.stopAnimation();
    this.spr = null;
    this.playback = null;
    this.sources = {};
    this.images.clear();
    this.imageRevision = Date.now();
    this.fitFrames = [];
    this.selectedAction = undefined;
    this.selectedDir = undefined;
    this.frameIndex = 0;
    this.requestedDirect.clear();
    this.clearCanvases();
    this.updateFrameMeta();
    this.renderControls();
    this.showState('正在加载造型与高清对比贴图…');

    let spr: CompareSpr | null = null;
    try {
      const response = await fetch(`/api/gallery/spr/${item.sprite}.json`, { cache: 'no-store' });
      if (!response.ok) throw new Error('读取造型失败');
      const data = await response.json() as { spr: CompareSpr; sources: Record<string, 'hd' | 'orig'> };
      if (token !== this.loadToken || !this.isOpen) return;
      spr = data.spr;
      this.sources = data.sources;
    } catch {
      // 素材服务暂不可用时显示失败提示。
    }
    if (token !== this.loadToken || !this.isOpen) return;
    this.spr = spr;
    if (!spr) {
      this.showState('这个造型没有可用的造型数据');
      return;
    }
    const playback = selectPlayback(spr);
    if (!playback) {
      this.showState('这个造型没有可显示的帧');
      return;
    }
    this.spriteLoaded = true;
    this.loadedSprite = item.sprite;
    this.playback = playback;
    this.selectedAction = playback.action ?? undefined;
    this.selectedDir = playback.dir ?? undefined;
    this.fitFrames = playbackFitFrames(spr, playback);
    this.showState('正在读取当前动作贴图…');
    this.renderControls();
    this.startTimeline();
  }

  private startTimeline(): void {
    this.stopAnimation();
    if (!this.isOpen || !this.playback) return;
    this.startedAt = performance.now();
    this.frameIndex = 0;
    this.clearCanvases();
    this.drawFrame();
    if (this.playback.kind === 'anim' && this.playback.frames.length > 1) {
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  private stopAnimation(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private tick = (now: number): void => {
    this.raf = 0;
    const playback = this.playback;
    if (!this.isOpen || !playback || playback.kind !== 'anim' || playback.frames.length <= 1) {
      return;
    }
    const next = playbackFrameIndex(now - this.startedAt, playback);
    if (next !== this.frameIndex) {
      this.frameIndex = next;
      this.drawFrame();
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  private chooseAction(action: number): void {
    if (!this.spr) return;
    const playback = selectPlayback(this.spr, action, this.selectedDir);
    if (!playback) return;
    this.playback = playback;
    this.selectedAction = playback.action ?? action;
    this.selectedDir = playback.dir ?? undefined;
    this.fitFrames = playbackFitFrames(this.spr, playback);
    this.renderControls();
    this.startTimeline();
  }

  private chooseDir(dir: number): void {
    if (!this.spr) return;
    const playback = selectPlayback(this.spr, this.selectedAction, dir);
    if (!playback) return;
    this.playback = playback;
    this.selectedAction = playback.action ?? this.selectedAction;
    this.selectedDir = playback.dir ?? dir;
    this.fitFrames = playbackFitFrames(this.spr, playback);
    this.renderControls();
    this.startTimeline();
  }

  private bindTurn(wrap: HTMLDivElement, canvas: HTMLCanvasElement): void {
    wrap.addEventListener('click', () => this.turnDir());
    canvas.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      this.turnDir();
    });
  }

  private turnDir(): void {
    const next = nextPlaybackDir(this.playback);
    if (next == null) return;
    this.chooseDir(next);
  }

  private syncTurnHints(): void {
    const canTurn = nextPlaybackDir(this.playback) != null;
    for (const wrap of [this.origWrap, this.hdWrap]) {
      wrap.classList.toggle('can-turn', canTurn);
      if (canTurn) wrap.title = '点击切换方向';
      else wrap.removeAttribute('title');
    }
    const labels: readonly [HTMLCanvasElement, string][] = [
      [this.origCanvas, '原版图形预览'],
      [this.hdCanvas, '高清图形预览'],
    ];
    for (const [canvas, base] of labels) {
      if (canTurn) {
        canvas.tabIndex = 0;
        canvas.setAttribute('role', 'button');
        canvas.setAttribute('aria-label', `${base}，点击切换方向`);
      } else {
        canvas.removeAttribute('tabindex');
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', base);
      }
    }
  }

  private renderControls(): void {
    this.actionsEl.replaceChildren();
    this.dirsEl.replaceChildren();
    const playback = this.playback;
    if (!playback) {
      this.actionsEl.append(el('span', 'ac-control-none', '选择对象后可切换动作和方向'));
      this.dirsRow.hidden = true;
      this.syncTurnHints();
      return;
    }
    if (playback.kind === 'still') {
      this.actionsEl.append(el('span', 'ac-control-none', '此素材只有静止图，没有可切换的动作或方向'));
      this.dirsRow.hidden = true;
      this.syncTurnHints();
      return;
    }
    for (const action of playback.actions) {
      const on = action.id === playback.action;
      const node = button('ac-chip', action.label, () => this.chooseAction(action.id));
      node.dataset.action = String(action.id);
      node.classList.toggle('on', on);
      node.setAttribute('aria-pressed', on ? 'true' : 'false');
      node.title = `播放${actionName(action.id)}，可选方向 ${action.dirs.join('、')}`;
      this.actionsEl.append(node);
    }
    this.dirsRow.hidden = false;
    for (const dir of playback.dirs) {
      const on = dir === playback.dir;
      const node = button('ac-chip', `方向 ${dir}`, () => this.chooseDir(dir));
      node.dataset.dir = String(dir);
      node.classList.toggle('on', on);
      node.setAttribute('aria-pressed', on ? 'true' : 'false');
      node.title = `切换到方向 ${dir}`;
      this.dirsEl.append(node);
    }
    if (!playback.dirs.length) {
      this.dirsEl.append(el('span', 'ac-control-none', '该动作没有方向数据'));
    }
    this.syncTurnHints();
  }

  private updateFrameMeta(): void {
    const playback = this.playback;
    if (!playback) {
      this.frameEl.textContent = '';
      return;
    }
    if (playback.kind === 'still') {
      this.frameEl.textContent = '静止图 · 1 帧';
      return;
    }
    const action = playback.action == null ? '动作' : actionName(playback.action);
    const frame = Math.min(this.frameIndex + 1, playback.frames.length);
    this.frameEl.textContent = `${action} · 方向 ${playback.dir} · ${frame}/${playback.frames.length} 帧`;
  }

  private drawFrame(): void {
    const playback = this.playback;
    if (!playback || !this.isOpen) return;
    const index = Math.max(0, Math.min(playback.frames.length - 1, this.frameIndex));
    const frame = playback.frames[index];
    // 两侧必须同时拿到同一帧，避免异步解码造成方向、动作错位。
    const orig = this.requestImage(frame.bmp, 'orig');
    const hd = frameFallsBack(this.sources, frame.bmp) ? orig : this.requestImage(frame.bmp, 'hd');
    if (!orig || !hd) return;
    this.hideState();
    this.drawSide('orig', frame, orig, this.origCanvas);
    this.drawSide('hd', frame, hd, this.hdCanvas);
    this.updateMissingBadge(frame);
    this.updateFrameMeta();
  }

  private updateMissingBadge(frame: CompareFrame): void {
    const missing = frameFallsBack(this.sources, frame.bmp);
    this.missingEl.hidden = !missing;
  }

  private drawSide(
    variant: AvatarVariant,
    frame: CompareFrame,
    image: HTMLImageElement,
    canvas: HTMLCanvasElement,
  ): void {
    const cssW = canvas.clientWidth;
    const cssH = canvas.clientHeight;
    if (cssW < 2 || cssH < 2) return;
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const pixelW = Math.round(cssW * dpr);
    const pixelH = Math.round(cssH * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    const fit = fitFrames(this.fitFrames.length ? this.fitFrames : [frame], cssW, cssH, 12, U);
    if (!fit) return;
    const rect = compareFrameRect(frame, fit);
    const smooth = variant === 'hd' && !frameFallsBack(this.sources, frame.bmp)
      && (image.naturalWidth >= rect.w * 2 || image.naturalHeight >= rect.h * 2);
    ctx.imageSmoothingEnabled = smooth;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h);
  }

  private requestImage(bmp: number, variant: AvatarVariant): HTMLImageElement | undefined {
    const key = `${variant}:${bmp}`;
    const cached = this.images.get(key);
    if (cached) return cached;
    if (this.requestedDirect.has(key)) return undefined;
    this.requestedDirect.add(key);
    const token = this.loadToken;
    const image = new Image();
    image.onload = () => {
      if (token !== this.loadToken || !this.isOpen) return;
      this.images.set(key, image);
      this.drawFrame();
    };
    image.onerror = () => {
      if (token !== this.loadToken || !this.isOpen) return;
      this.showState('图片读取失败，请点刷新重试。');
    };
    image.src = `/api/gfx/${bmp}.png?${variant === 'orig' ? 'orig=1&' : ''}compare=${this.imageRevision}`;
    return undefined;
  }

  private clearCanvases(): void {
    for (const canvas of [this.origCanvas, this.hdCanvas]) {
      const ctx = canvas.getContext('2d');
      if (ctx && canvas.width && canvas.height) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
    }
    this.missingEl.hidden = true;
  }

  private showState(text: string): void {
    this.stateEl.textContent = text;
    this.stateEl.hidden = false;
  }

  private hideState(): void {
    this.stateEl.hidden = true;
  }
}

type AvatarVariant = 'orig' | 'hd';
