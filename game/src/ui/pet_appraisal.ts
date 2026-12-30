import { fillGems } from './bars.ts';
import { carving } from './pet_chart.ts';
import type { Pet } from '../net/status.ts';
import { gameGrowth, gradeTip, petGrowth, type GrowthResult } from './petgrowth.ts';

export function paw(grade: NonNullable<GrowthResult['grade']>) {
  const img = document.createElement('img');
  img.className = 'pet-paw';
  img.src = new URL('./pet-paw.svg', import.meta.url).href;
  img.alt = grade.name;
  img.dataset.grade = grade.name;
  return img;
}

const fmt = (n?: number) => n == null ? '—' : n.toFixed(2);
function growthBar(value?: number, min?: number, max?: number) {
  const bar = document.createElement('span');
  bar.className = 'pg-meter';
  if (value != null && min != null && max != null && max > min) {
    fillGems(bar, Math.max(0, Math.min(100, (value - min) / (max - min) * 100)));
    bar.setAttribute('aria-hidden', 'true');
  } else if (value != null && max && max > 0) {
    fillGems(bar, Math.max(0, Math.min(100, value / max * 100)));
    bar.setAttribute('aria-hidden', 'true');
  }
  return bar;
}

export function growthStrip(pet: Pet, onPerfect?: () => void) {
  const r = petGrowth(pet);
  const measured = pet.level > 1;
  const values = measured ? r.growth : r.theory;
  const score = measured ? r.score : r.theoryScore;

  const wrap = document.createElement('div');
  wrap.className = 'sk-win pg-strip';

  const chartSlot = document.createElement('span');
  chartSlot.className = 'pg-chart-slot';

  const panel = document.createElement('div');
  panel.className = 'pg-stats';
  if (values && score != null) {
    const table = document.createElement('table');
    const body = table.createTBody();
    ['血', '攻', '防', '敏', measured ? '成长' : '预估'].forEach((name, i) => {
      const value = i === 4 ? score : values[i];
      const low = i === 4 ? r.speciesMin : r.ref?.min[i];
      const limit = i === 4 ? r.speciesMax : r.ref?.max[i];
      const row = body.insertRow();
      const limText = limit == null ? '' : `[${fmt(limit)}]`;
      row.innerHTML = `<th>${name}</th><td></td><td>${fmt(value)}</td><td>${limText}</td>`;
      row.cells[1].append(growthBar(value, low, limit));
    });
    panel.append(table);
  } else {
    const note = document.createElement('div');
    note.className = 'pg-note';
    note.textContent = r.note ?? '暂无成长数据';
    panel.append(note);
  }

  const rank = document.createElement('strong');
  rank.className = 'pg-grade';
  function showGrade(r: GrowthResult) {
    wrap.title = gradeTip(r);
    rank.replaceChildren();
    rank.classList.toggle('pg-unrated', !r.grade);
    if (r.grade) {
      rank.style.color = r.grade.color;
      rank.dataset.grade = r.grade.name;
      if (r.grade.name === '完美') onPerfect?.();
      const seal = document.createElement('span');
      seal.className = 'pg-seal';
      seal.append(paw(r.grade));
      rank.append(seal, r.grade.name);
    } else rank.textContent = '未评级';
  }
  showGrade(r);

  wrap.append(chartSlot, panel, rank);

  const comparison = gameGrowth(r.turns);
  void comparison.then(all => {
    if (!all || !values || score == null || !chartSlot.isConnected) return;
    chartSlot.outerHTML = carving(values, all);
  });

  return wrap;
}
