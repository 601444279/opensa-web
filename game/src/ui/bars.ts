// 属性条（地水火风），照原版画法还原，只是分辨率跟着画面放大。
// 原版没有条图，是代码画的（menu.cpp 人物/宠物/相簿窗，login.cpp 选人、建角色、出生地宠物）：
//   StockBoxDispBuffer(x, y, x+长, y+8, 亮色, 实心)；再在 (+1,+1)、(+2,+2) 各画一个暗色空心框，压在实心块下面
//   → 看上去是一根亮色实心长条，右边和下边各有 2 像素暗色投影。连续长条，不分段；每点 0.8 像素（满 100 点 80 像素）。
//   颜色是 Windows 系统色（directdraw.h SYSTEM_PAL_*）：地 250 绿、水 254 青、火 249 红、风 251 黄，暗色用 2/6/1/3 号（一半亮度）。
// 样式在 skin.css 的“属性条”一节（实心块 + 两层 box-shadow 当投影）。

/** [亮色, 暗色]，顺序地水火风 */
export const ATTR_COLORS: [string, string][] = [
  ['#00ff00', '#008000'],
  ['#00ffff', '#008080'],
  ['#ff0000', '#800000'],
  ['#ffff00', '#808000'],
];

/** 把元素涂成第 k 种属性条（元素自己就是条，宽度由调用方给） */
export function paintAttr(el: HTMLElement, k: number): HTMLElement {
  el.classList.add('attrbar');
  el.style.setProperty('--c', ATTR_COLORS[k][0]); el.style.setProperty('--c2', ATTR_COLORS[k][1]);
  return el;
}

/** 人物窗、宠物窗里的地水火风四根条（值 0~100，原版每点 0.8 像素；数字照旧除以 10 显示） */
export function attrBars(v: (number | undefined)[]): HTMLDivElement {
  const box = document.createElement('div'); box.className = 'attrbars';
  '地水火风'.split('').forEach((name, k) => {
    const n = Math.max(0, Math.min(100, v[k] ?? 0));
    const row = document.createElement('div'); row.className = 'attrrow';
    const lb = document.createElement('span'); lb.className = 'k'; lb.textContent = name;
    const slot = document.createElement('span'); slot.className = 'attrslot';
    if (n > 0) { const b = paintAttr(document.createElement('i'), k); b.style.width = `calc(var(--u) * ${n * 0.8})`; slot.append(b); }   // 原版 0 就不画
    const num = document.createElement('b'); num.textContent = String(n / 10);
    row.append(lb, slot, num);
    box.append(row);
  });
  return box;
}
