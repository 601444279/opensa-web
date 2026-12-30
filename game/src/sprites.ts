// 地图、战斗、选人、道具和图鉴都从同一张造型表取图。只共用数据，不改变各处的画质、方向或播放速度。
import { mixedCharFrame } from './hat_frames.ts';

export interface GfxMeta { bmp: number; w: number; h: number; ox: number; oy: number; ax?: number; ay?: number; pt?: number; hit?: number }
export interface Frame extends GfxMeta { dx: number; dy: number; snd?: number }
export interface SprSeq { time: number; frames: Frame[] }
export interface SprData { spr: number; still?: GfxMeta; actions?: Record<string, Record<string, SprSeq>> }

// 避开旧素材服务曾按一小时缓存的原图。新服务会对高清地址重新验证。
export const HD_QUERY = '';

// 宠物预览默认斜向 45°（方向 1 为左下 45°，7 为右下 45°，0 为正下）及无该方向时的回退顺序。
export const PET_PREVIEW_DIR = 1;
export const PET_PREVIEW_DIRS = [1, 7, 0] as const;

export function gfxFrameUrl(bmp: number, hd = true): string {
  return `/api/gfx/${bmp}.png${hd && !mixedCharFrame(bmp) ? HD_QUERY : '?orig=1'}`;
}

/** 按指定朝向优先挑选动画帧序列，缺失时依次按 fallbackDirs 与首个可用方向回退。 */
export function pickPreviewSeq(
  spr: SprData | null | undefined,
  action: number,
  preferredDir?: number,
  fallbackDirs: readonly number[] = [],
): SprSeq | null {
  const dirs = spr?.actions?.[String(action)];
  if (!dirs) return null;
  const order: number[] = [];
  if (preferredDir != null) order.push(preferredDir);
  for (const d of fallbackDirs) {
    if (!order.includes(d)) order.push(d);
  }
  for (const d of order) {
    const seq = dirs[String(d)];
    if (seq?.frames?.length) return seq;
  }
  return Object.values(dirs).find((seq) => seq?.frames?.length) ?? null;
}

/** 静态预览取帧：优先造型的 still 静图，否则按宠物默认斜向 45° 取站立/走路/首个可用动作的首帧。 */
export function pickStillOrPreviewFrame(
  spr: SprData | null | undefined,
  preferredDirs: readonly number[] = PET_PREVIEW_DIRS,
): GfxMeta | null {
  if (!spr) return null;
  if (spr.still) return spr.still;
  const primary = preferredDirs[0];
  const stand = pickPreviewSeq(spr, 3, primary, preferredDirs)?.frames[0];
  if (stand) return stand;
  const walk = pickPreviewSeq(spr, 4, primary, preferredDirs)?.frames[0];
  if (walk) return walk;
  if (spr.actions) {
    for (const actKey of Object.keys(spr.actions)) {
      const f = pickPreviewSeq(spr, Number(actKey), primary, preferredDirs)?.frames[0];
      if (f) return f;
    }
  }
  return null;
}

const recent = new Map<number, Promise<SprData | null>>();
export function loadSpr(no: number): Promise<SprData | null> {
  let p = recent.get(no);
  if (p) recent.delete(no);
  else {
    p = fetch(`/api/spr/${no}.json`).then(r => r.ok ? r.json() as Promise<SprData> : null).catch(() => null)
      .then(data => {
        if (!data && recent.get(no) === p) recent.delete(no);
        return data;
      });
  }
  recent.set(no, p);
  // 图鉴翻过数百种宠后不用保留整套动作。正在播放的造型另有引用，照常播放。
  if (recent.size > 256) recent.delete(recent.keys().next().value!);
  return p;
}
