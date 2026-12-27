// 图形对比窗口的纯数据逻辑：分类筛选、动作/方向可选列表、同步帧选择和等比适配。
// 不读写全局 graphicsVariant，也不依赖 DOM，方便单测。

export interface CompareFrame {
  bmp: number;
  w: number;
  h: number;
  ox: number;
  oy: number;
  dx?: number;
  dy?: number;
}

export interface CompareAnim {
  time?: number;
  frames: CompareFrame[];
}

export interface CompareSpr {
  spr?: number;
  still?: CompareFrame;
  actions?: Record<string, Record<string, CompareAnim>>;
}

export interface CompareCoverage {
  total: number;
  hd: number;
  missing: number;
}

export interface CompareCatalogItem {
  id: string;
  sprite: number;
  name: string;
  aliases?: string[];
  hasHd: boolean;
  coverage: CompareCoverage;
}

export interface CompareCatalogCategory {
  id: string;
  label: string;
  items: CompareCatalogItem[];
}

export interface CompareCatalog {
  version: number;
  hdPack: { available: boolean; layers: string[] };
  categories: CompareCatalogCategory[];
}

export type CatalogHdFilter = 'all' | 'hd' | 'none';

export interface CompareActionOption {
  id: number;
  label: string;
  dirs: number[];
}

export interface ComparePlayback {
  kind: 'still' | 'anim';
  action: number | null;
  dir: number | null;
  time: number;
  frames: CompareFrame[];
  actions: CompareActionOption[];
  dirs: number[];
}

const ACTION_NAMES: Record<number, string> = {
  0: '攻击', 1: '受伤', 2: '倒地', 3: '站立', 4: '走路', 5: '坐下',
  6: '挥手', 7: '高兴', 8: '生气', 9: '悲伤', 10: '防御', 11: '点头', 12: '投掷',
};

export function actionName(action: number): string {
  return ACTION_NAMES[action] ? `${ACTION_NAMES[action]}（${action}）` : `动作 ${action}`;
}

function validFrames(frames: unknown): frames is CompareFrame[] {
  return Array.isArray(frames) && frames.length > 0
    && frames.every((frame) => frame && Number.isFinite(Number((frame as CompareFrame).bmp)));
}

export function playbackActions(spr: CompareSpr | null): CompareActionOption[] {
  if (!spr?.actions) return [];
  const result: CompareActionOption[] = [];
  const actions = Object.entries(spr.actions)
    .map(([key, dirs]) => [Number(key), dirs] as const)
    .filter(([action]) => Number.isFinite(action))
    .sort((a, b) => a[0] - b[0]);
  for (const [action, dirs] of actions) {
    if (!dirs || typeof dirs !== 'object') continue;
    const validDirs = Object.entries(dirs)
      .map(([key, anim]) => [Number(key), anim] as const)
      .filter(([dir, anim]) => Number.isFinite(dir) && validFrames(anim?.frames))
      .sort((a, b) => a[0] - b[0])
      .map(([dir]) => dir);
    if (validDirs.length) {
      result.push({ id: action, label: actionName(action), dirs: validDirs });
    }
  }
  return result;
}

/** 选择动作/方向；请求值不可用时按 站立→第一动作、方向1→第一方向回落。 */
export function selectPlayback(
  spr: CompareSpr | null,
  requestedAction?: number,
  requestedDir?: number,
): ComparePlayback | null {
  if (!spr) return null;
  const actions = playbackActions(spr);
  if (actions.length) {
    const action = actions.find((item) => item.id === requestedAction)
      ?? actions.find((item) => item.id === 3)
      ?? actions[0];
    const dir = action.dirs.includes(requestedDir ?? -1)
      ? requestedDir!
      : action.dirs.includes(1) ? 1 : action.dirs[0];
    const anim = spr.actions?.[String(action.id)]?.[String(dir)];
    if (anim && validFrames(anim.frames)) {
      return {
        kind: 'anim',
        action: action.id,
        dir,
        time: Number(anim.time) > 0 ? Number(anim.time) : 800,
        frames: anim.frames,
        actions,
        dirs: action.dirs,
      };
    }
  }
  if (spr.still && Number.isFinite(Number(spr.still.bmp))) {
    return {
      kind: 'still',
      action: null,
      dir: null,
      time: 0,
      frames: [spr.still],
      actions: [],
      dirs: [],
    };
  }
  return null;
}

/** 当前动作在所有可用方向里的全部帧，用来给方向切换保持同一缩放和锚点。 */
export function playbackFitFrames(
  spr: CompareSpr | null, playback: ComparePlayback | null,
): CompareFrame[] {
  if (!playback) return [];
  if (playback.kind !== 'anim' || playback.action == null) return playback.frames;
  const dirs = spr?.actions?.[String(playback.action)];
  if (!dirs || typeof dirs !== 'object') return playback.frames;
  const frames: CompareFrame[] = [];
  for (const dir of Object.keys(dirs).sort((a, b) => Number(a) - Number(b))) {
    const anim = dirs[dir];
    if (validFrames(anim?.frames)) frames.push(...anim.frames);
  }
  return frames.length ? frames : playback.frames;
}

export function playbackFrameIndex(elapsedMs: number, playback: ComparePlayback): number {
  if (playback.kind !== 'anim' || playback.frames.length <= 1) return 0;
  const frameMs = Math.max(1, playback.time / playback.frames.length);
  return Math.floor(Math.max(0, elapsedMs) / frameMs) % playback.frames.length;
}

/** 点击预览时切到当前动作的下一个可用方向；只有一个方向或静态图时返回 null。 */
export function nextPlaybackDir(playback: ComparePlayback | null): number | null {
  if (!playback || playback.kind !== 'anim' || playback.dirs.length < 2) return null;
  const index = playback.dir == null ? -1 : playback.dirs.indexOf(playback.dir);
  return playback.dirs[(index + 1) % playback.dirs.length];
}

export interface CompareFit {
  k: number;
  boundsW: number;
  boundsH: number;
  minX: number;
  minY: number;
  maxW: number;
  maxH: number;
  padding: number;
}

export function fitFrames(
  frames: readonly CompareFrame[], maxW: number, maxH: number, padding = 12, maxScale = 8,
): CompareFit | null {
  if (!frames.length) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const frame of frames) {
    const x = frame.ox + (frame.dx ?? 0), y = frame.oy + (frame.dy ?? 0);
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + frame.w);
    maxY = Math.max(maxY, y + frame.h);
  }
  const boundsW = Math.max(1, maxX - minX);
  const boundsH = Math.max(1, maxY - minY);
  const safePad = Math.max(0, padding);
  const cap = Math.max(0.05, maxScale);
  const k = Math.min(cap, Math.max(0.05, Math.min(
    Math.max(1, maxW - safePad * 2) / boundsW,
    Math.max(1, maxH - safePad * 2) / boundsH,
  )));
  return { k, boundsW, boundsH, minX, minY, maxW, maxH, padding: safePad };
}

export function compareFrameRect(frame: CompareFrame, fit: CompareFit): {
  x: number; y: number; w: number; h: number;
} {
  const anchorX = frame.ox + (frame.dx ?? 0);
  const anchorY = frame.oy + (frame.dy ?? 0);
  const left = (fit.maxW - fit.boundsW * fit.k) / 2;
  const top = (fit.maxH - fit.boundsH * fit.k) / 2;
  return {
    x: left + (anchorX - fit.minX) * fit.k,
    y: top + (anchorY - fit.minY) * fit.k,
    w: frame.w * fit.k,
    h: frame.h * fit.k,
  };
}

export function filterCatalogItems(
  items: readonly CompareCatalogItem[], query: string, hdFilter: CatalogHdFilter = 'all',
): CompareCatalogItem[] {
  const needle = query.trim().toLocaleLowerCase();
  return items.filter((item) => {
    if (hdFilter === 'hd' && !item.hasHd) return false;
    if (hdFilter === 'none' && item.hasHd) return false;
    if (!needle) return true;
    if (item.id.toLocaleLowerCase().includes(needle)) return true;
    if (item.name.toLocaleLowerCase().includes(needle)) return true;
    return (item.aliases ?? []).some((alias) => alias.toLocaleLowerCase().includes(needle));
  });
}

export type CoverageKind = 'full' | 'partial' | 'none' | 'empty';

export function coverageKind(coverage: CompareCoverage): CoverageKind {
  if (coverage.total <= 0) return 'empty';
  if (coverage.missing <= 0) return 'full';
  if (coverage.hd > 0) return 'partial';
  return 'none';
}

export function coverageLabel(coverage: CompareCoverage): string {
  const kind = coverageKind(coverage);
  if (kind === 'empty') return '无造型数据';
  if (kind === 'full') return '完整高清';
  if (kind === 'partial') return `部分高清 ${coverage.hd}/${coverage.total}`;
  return `无高清（回退原版 ${coverage.total} 帧）`;
}

/** 高清图集清单里当前帧是否回退原版；旧版清单没有 sources 时按未知/回退处理。 */
export function frameFallsBack(sources: Record<string, 'hd' | 'orig'> | undefined, bmp: number): boolean {
  return sources?.[String(bmp)] !== 'hd';
}
