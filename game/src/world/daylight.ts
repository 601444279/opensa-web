// 与 handletime.c 和右上角日月钟共用同一个 90 分钟游戏日。
let epoch = 912771809000;
export function syncGameTime(seconds: number) {
  epoch = Date.now() - seconds * 1000;
}
export function gameHour() {
  const phase = (Date.now() - epoch) % 5400000;
  return Math.floor((phase < 0 ? phase + 5400000 : phase) * 1024 / 5400000);
}

// 时刻、地景颜色、萤火亮度。@clock night 落在 307，切换后直接进入月色。
const keys = [
  [0, 0xffffff, 0], [200, 0xffffff, 0], [246, 0xffc898, 0],
  [277, 0xc490aa, 0.25], [301, 0x8588cf, 0.8], [480, 0x737dc0, 1],
  [700, 0x8588cf, 0.8], [760, 0xb9bfef, 0], [840, 0xffe5c6, 0],
  [930, 0xffffff, 0], [1024, 0xffffff, 0],
];

export function blend(a: number, b: number, t: number) {
  const channel = (shift: number) => Math.round(((a >> shift) & 255) * (1 - t) + ((b >> shift) & 255) * t);
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}
export function daylight(hour: number) {
  const i = keys.findIndex(k => k[0] > hour);
  const [start, a, low] = keys[i - 1], [end, b, high] = keys[i];
  const t = (hour - start) / (end - start);
  const fade = t * t * (3 - 2 * t);
  return { tint: blend(a, b, fade), glow: low + (high - low) * fade };
}
