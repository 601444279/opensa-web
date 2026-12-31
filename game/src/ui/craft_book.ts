import type { Book } from './craft.ts';

// Shared data only. Reading the materials never creates a crafting session.
let pending:Promise<Book> | undefined;
export function craftBook():Promise<Book> {
  return pending ??= fetch(new URL('../data/craft.json', import.meta.url))
    .then(r=>r.json()).catch(e=>{ pending=undefined; throw e; });
}

export function weaponMaterials(book:Book,id:number,copies=1) {
  const recipe=book.recipes.find(row=>row[0]===id);
  if (!recipe) return;
  const needs=recipe[5];
  const materials=[...new Set(needs)].map(index=>{
    const [atom,,ids]=book.needs[index];
    const options=ids.map(key=>book.materials[key][0]).join('或');
    return (options || atom)+' ×'+(copies*needs.filter(n=>n===index).length);
  });
  return { gfx:recipe[2], materials };
}
