import { fillGems } from './bars.ts';
import { carving } from './pet_chart.ts';
import type { Pet } from '../net/status.ts';
import { gameGrowth, petGrowth, type GrowthResult } from './petgrowth.ts';

export function paw(grade: NonNullable<GrowthResult['grade']>) {
  const img = document.createElement('img');
  img.className = 'pet-paw';
  img.src = new URL('./pet-paw.svg', import.meta.url).href;
  img.alt = grade.name;
  img.dataset.grade = grade.name;
  return img;
}

const fmt = (n?: number) => n == null ? '—' : n.toFixed(2);
function growthBar(value?: number, limit?: number) {
  const bar = document.createElement('span');
  bar.className = 'pg-meter';
  if (value != null && limit && limit > 0) {
    fillGems(bar, value / limit * 100);
    bar.setAttribute('aria-hidden', 'true');
  }
  return bar;
}

export function growthStrip(pet: Pet) {
  const r = petGrowth(pet);
  const measured = pet.level > 1;
  const values = measured ? r.growth : r.theory;
  const score = measured ? r.score : r.theoryScore;
  const label = measured ? '成长' : '预估成长';
  const max = r.turns ? '样本最高' : '上限';
  const wrap = document.createElement('div');
  wrap.className = 'sk-win pg-strip';
  const btn = document.createElement('button');
  btn.className = 'noskin pg-open';
  btn.type = 'button';
  btn.setAttribute('aria-label', `${label} ${fmt(score)}，${max} ${fmt(r.speciesMax)}，查看明细`);
  const limit = r.speciesMax == null ? '' : `<span class="pg-limit">[${fmt(r.speciesMax)}]</span>`;
  btn.innerHTML = `<span></span><span class="pg-score">${label}
    <span class="pg-pair"><strong>${fmt(score)}</strong>${limit}</span></span>`;
  const center = btn.querySelector('.pg-score')!;
  if (r.speciesMax != null) center.append(growthBar(score, r.speciesMax));
  const rank = document.createElement('strong');
  rank.className = 'pg-grade';
  if (r.grade) {
    rank.style.color = r.grade.color;
    rank.dataset.grade = r.grade.name;
    const seal = document.createElement('span');
    seal.className = 'pg-seal';
    seal.append(paw(r.grade));
    rank.append(seal, r.grade.name);
  } else { rank.textContent = '未评级'; btn.title = r.note ?? ''; }
  btn.append(rank);
  const comparison = gameGrowth(r.turns);
  void comparison.then(all => {
    if (!all || !values || score == null) return;
    btn.firstElementChild!.outerHTML = carving(values, all);
  });
  btn.onclick = async () => {
    const all = await comparison;
    if (!btn.isConnected || document.querySelector('dialog.pg-detail[open]')) return;
    const dialog = document.createElement('dialog');
    dialog.className = 'sk-win pg-detail';
    dialog.dataset.popup = '1';
    dialog.innerHTML = `<header><strong></strong><button class="noskin" aria-label="关闭成长明细">×</button></header>
      <section>${values && all ? carving(values, all) : ''}
      <table><thead><tr><th></th><th>${measured ? '实测' : '预估'}</th><th></th><th>${max}</th></tr></thead>
      <tbody></tbody></table></section>`;
    dialog.querySelector('strong')!.textContent = `${pet.freeName || pet.name} · ${r.grade?.name ?? '未评级'}`;
    const body = dialog.querySelector('tbody')!;
    ['血', '攻', '防', '敏', '成长'].forEach((name, i) => {
      const value = i === 4 ? score : values?.[i];
      const limit = i === 4 ? r.speciesMax : r.ref?.max[i];
      const row = body.insertRow();
      row.innerHTML = `<th>${name}</th><td>${fmt(value)}</td><td></td><td>${fmt(limit)}</td>`;
      row.cells[2].append(growthBar(value, limit));
    });
    dialog.querySelector('button')!.onclick = () => dialog.close();
    dialog.onclick = e => { if (e.target === dialog) dialog.close(); };
    dialog.addEventListener('dismiss', () => dialog.close());
    dialog.onclose = () => dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  };
  wrap.append(btn);
  return wrap;
}
