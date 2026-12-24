/** 图鉴列表的主属性色点。 */
export const ATTR_COLORS = ['#00ff00', '#00ffff', '#ff0000', '#ffff00'];

/** 地水火风统一用 0~100，每 10 点一格。 */
export function setElementGems(row: HTMLElement, k: number, value: number | undefined) {
  const n = Math.max(0, Math.min(100, value || 0));
  row.style.color = ['#65cb58', '#36d4ec', '#ff5531', '#ffda39'][k];
  row.title = `${'地水火风'[k]}属性 ${n / 10} / 10`;
  fillGems(row, n);
  return n;
}

export function fillGems(row: HTMLElement, percent: number) {
  row.classList.add('element-gems');
  for (let i = 0; i < 10; i++) {
    const cell = (row.children[i] ?? row.appendChild(document.createElement('i'))) as HTMLElement;
    const fill = Math.max(0, Math.min(10, percent - i * 10));
    cell.style.setProperty('--fill', `${fill * 10}%`);
  }
}

/** 图鉴和简版面板在条的两侧显示属性名、数值。 */
export function attrBars(v: (number | undefined)[]): HTMLDivElement {
  const box = document.createElement('div'); box.className = 'attrbars';
  '地水火风'.split('').forEach((name, k) => {
    const row = document.createElement('div'); row.className = 'attrrow';
    const lb = document.createElement('span'); lb.className = 'k'; lb.textContent = name;
    const slot = document.createElement('span');
    const n = setElementGems(slot, k, v[k]);
    const num = document.createElement('b'); num.textContent = String(n / 10);
    row.append(lb, slot, num);
    box.append(row);
  });
  return box;
}
