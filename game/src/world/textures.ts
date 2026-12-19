// 地图、人物共用 Pixi 素材。按完整 URL 区分高清和原图，切画质时旧请求不会写进新图。
// 字节按解码后的 RGBA 估算，不含显存里的 mipmap。预算只管闲置的图，不会赶走当前画面。
import { Assets, Texture } from 'pixi.js';

const SPARE_BYTES = 96 * 1024 * 1024;
const BATCH = 32;
export const RETRY_MS = 3000;
const GRACE_MS = 5000; // 刚进场和转身的帧留一会儿，避免边走边反复卸载
interface Entry { tex: Texture; bytes: number; used: number }

export class WorldTextures {
  private ready = new Map<string, Entry>();
  private loading = new Map<string, Promise<Texture>>();
  private failed = new Map<string, number>();
  private releasing = new Map<string, Promise<void>>();

  get(url: string) {
    const hit = this.ready.get(url);
    if (hit) hit.used = performance.now();
    return hit?.tex;
  }

  warm(url: string) {
    if (this.ready.has(url) || this.loading.has(url) || this.failed.has(url)) return;
    void this.load(url); // load 已登记失败时间，等 trim 解禁后再试
  }

  load(url: string): Promise<Texture> {
    const hit = this.get(url);
    if (hit) return Promise.resolve(hit);
    const pending = this.loading.get(url);
    if (pending) return pending;
    const failed = this.failed.get(url);
    if (failed !== undefined && performance.now() - failed < RETRY_MS) return Promise.reject(new Error('retry later'));
    // Pixi 卸载也是异步的。折返取同一张图时，要等它从 Pixi 自己的缓存里移除。
    const fetch = () => Assets.load<Texture>({ src: url, parser: 'texture' });
    const release = this.releasing.get(url);
    const p = (release ? release.then(fetch) : fetch()).then(tex => {
      tex.source.scaleMode = 'nearest';
      this.ready.set(url, { tex, bytes: tex.source.pixelWidth * tex.source.pixelHeight * 4, used: performance.now() });
      this.failed.delete(url);
      this.loading.delete(url);
      return tex;
    });
    this.loading.set(url, p);
    p.catch(() => {
      this.loading.delete(url);
      this.failed.set(url, performance.now());
    });
    return p;
  }

  trim(live: Set<Texture>, now: number) {
    for (const [url, at] of this.failed) if (now - at >= RETRY_MS) this.failed.delete(url);
    let spare = 0;
    const cold: [string, Entry][] = [];
    for (const [url, entry] of this.ready) {
      if (live.has(entry.tex)) { entry.used = now; continue; }
      spare += entry.bytes;
      if (now - entry.used >= GRACE_MS) cold.push([url, entry]);
    }
    if (spare <= SPARE_BYTES) return false;
    cold.sort((a, b) => a[1].used - b[1].used);
    // 分批退还显存，避免换图后一帧销毁几百张贴图。
    for (const [url, entry] of cold.slice(0, BATCH)) {
      if (spare <= SPARE_BYTES) break;
      this.ready.delete(url);
      spare -= entry.bytes;
      const bitmap = entry.tex.source.resource;
      const done = Assets.unload(url).then(() => {
        if (entry.tex.destroyed && typeof ImageBitmap !== 'undefined' && bitmap instanceof ImageBitmap) bitmap.close();
      }).catch(() => {
        if (!entry.tex.destroyed && !this.loading.has(url)) this.ready.set(url, entry);
      }).finally(() => this.releasing.delete(url));
      this.releasing.set(url, done);
    }
    return spare > SPARE_BYTES && cold.length > BATCH;
  }
}
