import type { StatusStore } from '../net/status.ts';
import { dexKey } from '../store.ts';
import type { Training } from './profession_training.ts';

function key(s: Pick<StatusStore,'player'|'prof'>) {
  return dexKey('sa.training.' + JSON.stringify([s.player.name, s.prof.cls]));
}
export function trainingFor(s: Pick<StatusStore,'player'|'prof'>): Training {
  try {
    const saved = JSON.parse(localStorage.getItem(key(s)) || 'null');
    if (s.player.name && Array.isArray(saved?.ids)) return saved;
  } catch { /* 存储不可用时按普通模式战斗 */ }
  return { enabled: false, ids: [] };
}
export function saveTraining(s: StatusStore, plan: Training) {
  if (!s.player.name) return false;
  try { localStorage.setItem(key(s), JSON.stringify(plan)); return true; }
  catch { return false; }
}
