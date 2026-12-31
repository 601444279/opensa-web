// 1820 合约书。只认物品编号，2344 同名“小的肉”不能交付。
export const meatMenu = [
  { id:12889, name:'一口肉', ids:[1235,1241,2135,13106] },
  { id:12890, name:'小的肉', ids:[13107,1236] },
  { id:12891, name:'丸丸肉', ids:[1242,2136,1236] },
  { id:12892, name:'大块的肉', ids:[1246,1247,1248,2204,2205,2200,2201,2202,2203,13108] },
  { id:12893, name:'满腹肉', ids:[1238,1244,2138] },
];
type Entry = {slot:number; flags?:number; pile?:number};
export function meatPlan<T extends Entry>(bag: readonly (T|null)[]) {
  const stock = new Map<number,T[]>(), keep = new Map<number,number>();
  for(const it of bag) {
    if(!it || it.slot<9) continue;
    const id=((it.flags ?? 0)>>>11)-1;
    if(!stock.has(id)) stock.set(id,[]);
    stock.get(id)!.push(it);
  }
  const contract=stock.has(1820);
  const take=(id:number,n:number) => {
    const picked:T[]=[];
    for(const it of stock.get(id) ?? []) {
      const used=keep.get(it.slot) ?? 0;
      const count=Math.min((it.pile || 1)-used,n-picked.length);
      if(count>0) {
        keep.set(it.slot,used+count);
        for(let k=0;k<count;k++) picked.push(it);
      }
      if(picked.length===n) break;
    }
    return picked;
  };
  const dishes=contract ? meatMenu.filter(row=>!take(row.id,1).length).map(row=>{
    const picked:T[]=[];
    for(const id of row.ids) picked.push(...take(id,2-picked.length));
    return {...row,picked,missing:2-picked.length};
  }) : [];
  return {contract,dishes,keep};
}
export function reserved(items: readonly (Entry|null)[],item: Entry) {
  return (meatPlan(items).keep.get(item.slot) ?? 0)>=(item.pile || 1);
}
