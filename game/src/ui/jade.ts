// 与服务端 JADE 同步。低五位为已领，第二组为本转要求，第三组为亲手做过。
export const jadeOrders = [
  { bit:4, id:12667, name:'烤猪排', ingredients:[2346,12176,12188] },
  { bit:8, id:12507, name:'味道爽口的肉汤', ingredients:[12208,1236,12176,12200] },
  { bit:16, id:12849, name:'威力上升蘑菇', ingredients:[12123,12175] },
];
export const jadeShop = [5500,35,8,'可怜的特产商人'] as const;
export function openOrders(state: number) {
  return jadeOrders.filter(o => (state >> 8 & o.bit) && !(state & o.bit));
}
export function jadeBatch(state: number, held: (id: number) => boolean) {
  return openOrders(state).filter(o => !(state >> 16 & o.bit) || !held(o.id)).map(o => o.id);
}

// 只列尚未备好的菜，合并两道菜共用的胡椒。
const ingredients: Record<number,string> = {
  2346:'大的肉',12176:'香味浓厚的胡椒',12188:'香味浓厚的油',12208:'溪流的水',
  1236:'带骨的肉',12200:'水分多的香草',12123:'大的香菇',12175:'黑胡椒',
};
export function shoppingList(orders: typeof jadeOrders, count: (name:string)=>number) {
  const ids = orders.flatMap(o=>o.ingredients);
  return [...new Set(ids)].flatMap(id=>{
    const name=ingredients[id];
    const n=ids.filter(x=>x===id).length-count(name);
    return n>0 ? [name+(n>1?' ×'+n:'')] : [];
  });
}
