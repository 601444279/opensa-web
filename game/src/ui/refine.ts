import type { Item, StatusStore } from '../net/status.ts';
import type { Book } from './craft.ts';

type Material = [id: number, name: string, gfx: number, atom: string, grade: number, places: Book['materials'][number][2]];

// 复用制作窗的缺料、堆叠和按格投料逻辑。精炼使用成分等级，不用加工的成分值。
export function refinement(rows: Material[]) {
  const book: Book = { materials: {}, needs: [], recipes: [] };
  const byId = new Map(rows.map((r) => [r[0], r]));
  const targets = new Set<number>();
  for (const [i, [id, name, gfx, atom, grade, places]] of rows.entries()) {
    book.materials[id] = [name, gfx, places];
    // craft_book.py 按成分、1～20 级连续输出，每档仅有一个编号。
    const lower = rows[i - 1];
    if (!lower || lower[3] !== atom || lower[4] !== grade - 1) continue;
    const key = book.needs.push([atom, grade - 1, [lower[0]]]) - 1;
    book.recipes.push([id, name, gfx, 16, atom + ' · ' + grade + ' 级', [key, key]]);
    targets.add(id);
  }
  return { book, byId, targets };
}

export type Refinement = ReturnType<typeof refinement>;

export function refineHint(index: Refinement, ids: number[]) {
  if (ids.length > 5) return '最多选 5 件材料';
  const first = index.byId.get(ids[0]);
  if (ids.length && (!first || ids.some((id) => index.byId.get(id)?.[3] !== first[3]))) return '只能选择同成分材料';
  if (ids.length < 2) return '请选择 2～5 件同成分材料';
  if (baseGrade(index, ids) === 20) return '材料已全部达到 20 级';
  return '';
}

export function baseGrade(index: Refinement, ids: number[]) {
  return Math.floor(ids.reduce((sum, id) => sum + index.byId.get(id)![4], 0) / ids.length);
}

export const isRefineBook = (it: Item) => (it.flags >>> 11) - 1 === 27101;
export const isAppraisalBook = (it: Item) => (it.flags >>> 11) - 1 === 27102;

export function learners(s: StatusStore): [string, number][] {
  const out: [string, number][] = [];
  s.pets.forEach((pet, i) => {
    if (!pet || s.petState[i] === 4) return;
    const skills = s.petSkills[i];
    if (skills.some((sk) => sk.id === 202) || skills.length >= Math.min(7, pet.maxSkill)) return;
    out.push([pet.freeName || pet.name, i + 1]);
  });
  return out;
}
