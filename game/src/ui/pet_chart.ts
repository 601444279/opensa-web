import type { GrowthResult } from './petgrowth.ts';

let sequence = 0;
// 同转数共用线性坐标。单次升级的实测值可越界，只裁剪图形。
export function carving(values: number[], ref: Pick<NonNullable<GrowthResult['ref']>, 'max'>) {
  const labels = ['血', '攻', '敏', '防'];
  const order = [0, 1, 3, 2];
  const v = order.map(j => ref.max[j] > 0 ? Math.max(0, Math.min(1, values[j] / ref.max[j])) : 0);
  const coords = [[0, -23], [28, 0], [0, 23], [-28, 0]];
  const point = (k: number, t: number) => coords[k].map(x => x * t).join(',');
  const line = v.map((t, k) => point(k, t)).join(' ');
  const axes = coords.map((_, k) => point(k, 1)).join(' ');
  const id = ++sequence;
  const glyphs = labels.map((l, k) => `<text x="${[0,42,0,-42][k]}" y="${[-30,4,40,4][k]}" font-size="11" font-weight="900" font-family="Hannotate SC,Kaiti SC,serif" text-anchor="middle" stroke="#26190e" stroke-width="1.6" paint-order="stroke" fill="#fcecc5">${l}</text>`).join('');
  return `<svg class="pg-carving" viewBox="-49 -42 98 84" role="img" aria-label="${order.map((j,k)=>labels[k]+values[j].toFixed(2)).join('，')}" stroke-linejoin="round" stroke-linecap="round">
 <defs><symbol id="chip${id}" viewBox="114 728 192 152" preserveAspectRatio="none"><image width="1168" height="1760" href="/api/ui/26455.png"/></symbol></defs>
 <clipPath id="rock${id}"><path d="M-35 -2L-28 -7 -22 -14 -16 -16 -8 -22 -4 -27 5 -28 11 -26 20 -19 28 -10 34 -5 35 1 30 9 24 13 15 19 6 26 0 28 -8 26 -17 18 -21 14 -27 12 -35 5Z"/></clipPath><g class="rock" clip-path="url(#rock${id})"><use href="#chip${id}" x="-36" y="-29.5" width="72" height="59"/></g>
 <polyline points="0,-22 28,1 0,24 -28,1 0,-22" stroke="#fff0bf" opacity=".72" fill="none" stroke-width="1.7"/>
 <polygon points="${axes}" stroke="#48301d" fill="#3d2814" fill-opacity=".19" stroke-width="1.55"/>
 <path d="M0 -23V23 M-28 0H28" stroke="#50321c" opacity=".53" stroke-width=".85"/>
 <polygon points="${line}" fill="#ac3f1e" fill-opacity=".81" stroke="#3c2115" stroke-width="1.35"/>
 <clipPath id="pig${id}"><polygon points="${line}"/></clipPath>
 <g clip-path="url(#pig${id})" opacity=".22" style="mix-blend-mode:multiply"><use href="#chip${id}" x="-28" y="-23" width="56" height="46"/></g>
 <g clip-path="url(#pig${id})" opacity=".26" stroke="#ffefd2" stroke-width=".55">${[[-19,0,3,-17],[-2,13,19,-4],[-25,6,-18,1],[8,-2,18,-9],[0,20,13,10],[-5,-4,5,-12],[-20,9,-10,2]].map(([x,y,u,w])=>`<path d="M${x} ${y}L${u} ${w}"/>`).join('')}</g>
 <polygon points="${line}" fill="none" stroke="#ffb64d" stroke-width=".65"/>
 <path d="M-1.6 -11.5h3.2M14 -1.6v3.2M-1.6 11.5h3.2M-14 -1.6v3.2" stroke="#382216" stroke-width="1.7"/><path d="M-1.6 -11.5h3.2M14 -1.6v3.2M-1.6 11.5h3.2M-14 -1.6v3.2" stroke="#f7dba2" stroke-width=".9"/>
 ${v.map((r,k)=>`<circle cx="${coords[k][0]*r}" cy="${coords[k][1]*r}" r="1.28" fill="#ffebad" stroke="#442009" stroke-width=".65"/>`).join('')}
 ${glyphs}</svg>`;
}
