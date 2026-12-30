// 地图、战斗、选人、道具和图鉴都从同一张造型表取图。只共用数据，不改变各处的画质、方向或播放速度。
export interface GfxMeta { bmp: number; w: number; h: number; ox: number; oy: number; ax?: number; ay?: number; pt?: number; hit?: number }
export interface Frame extends GfxMeta { dx: number; dy: number; snd?: number }
export interface SprData { spr: number; still?: GfxMeta; actions?: Record<string, Record<string, { time: number; frames: Frame[] }>> }

export function pickPreviewSeq(
  spr: SprData | null | undefined,
  action: number,
  preferredDir?: number,
  fallbackDirs: readonly number[] = [],
): {time: number; frames: Frame[]} | null {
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
