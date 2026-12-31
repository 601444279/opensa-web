import data from '../data/quest_activities.json' with { type:'json' };
import encounters from '../data/encounter.json' with { type:'json' };
import corrections from '../data/quest_order_spots.json' with { type:'json' };
import type { Pet, StatusStore } from '../net/status.ts';
import type { PokedexPet, PokedexZone } from './auto_catch.ts';
import { resolveZoneTarget } from './pet_zones.ts';

const spot = (z:PokedexZone) => z.fl + '/' + z.x + '/' + z.y;
const targets = new Set(data.orders.flatMap(o=>o.targets.map(t=>t.name)));
// 四村出口的低等级遇敌组，兼作新手练级和第一张宠物委托的捕捉点。
export const starterHunts = [
  { village:1000, floor:100, x:628, y:490, who:'萨姆吉尔村西门外', pets:[113,114] },
  { village:2000, floor:100, x:82, y:610, who:'玛丽娜丝渔村外', pets:[1,3,212,213] },
  { village:3000, floor:200, x:568, y:372, who:'加加村外', pets:[31,32] },
  { village:4000, floor:200, x:304, y:595, who:'卡鲁它那村外', pets:[101,104] },
];
export function nearbyStarterHunt(c:{floor:number;x?:number;y?:number}) {
  const local=starterHunts.find(h=>c.floor>=h.village && c.floor<=h.village+49);
  const {x,y}=c;
  if (local || x==null || y==null) return local;
  const distance=(h:typeof starterHunts[number])=>(h.x-x)**2+(h.y-y)**2;
  return starterHunts.filter(h=>h.floor===c.floor).sort((a,b)=>distance(a)-distance(b))[0];
}
// tools/quest_order_spots.mjs verifies walkable tiles and the server's active encounter group.
const fixes:Record<string,number[]|null> = corrections;
function orderSpot(z:PokedexZone):PokedexZone[] {
  const point=fixes[spot(z)];
  if (point===null) return [];
  if (!point) return [resolveZoneTarget(z)];
  return [{...z,x:point[0],y:point[1],label:z.label.replace(/ \(\d+,\d+\)$/,'')}];
}
const species = new Map((encounters.pets as unknown as PokedexPet[]).filter(p=>targets.has(p.name))
  .map(p=>[p.no,{...p,zones:p.zones.flatMap(orderSpot)}]));
type Order = typeof data.orders[number];
type Goal = { pet:PokedexPet; need:number; have:number; zone?:PokedexZone };

// CHAR_PETGETLV is the level at capture. Old saves without it use level one,
// just like sidePetEligible. The server separately checks the current holder.
export function freshOrderPet(s:StatusStore,p:Pet) {
  return !p.freeName && !p.transmigration && p.level>0 && p.level<=(p.orderLevel ?? 1) &&
    !s.petGear?.[p.no]?.some(Boolean);
}
export function orderZones(ids:number[],level:number,turn:number,floor:number) {
  const local=level<15 && !turn && starterHunts.find(h=>ids.every(id=>h.pets.includes(id)));
  const zones = new Map<number,PokedexZone[]>();
  const shared = new Map<string,number>();
  for (const id of ids) {
    const pet=species.get(id);
    if (!pet || (pet.minTrans ?? 0)>turn) continue;
    // 方位的祠四楼以上要向石像交四枚勾玉。已在该层可以就地抓，不能从村里直接带上楼。
    let list=pet.zones.filter(z=>z.lvMin<=level+5 && (z.fl<31604 || z.fl>31609 || z.fl===floor));
    if (local) {
      const z=list.find(z=>z.fl===local.floor && z.lvMin===1 && z.label.includes(local.who.replace(/(西门)?外$/,'附近')));
      if (z) list=[{...z,x:local.x,y:local.y}];
    }
    // 只缺加美或加比时山脚就能捕捉，不必为最后一只另接火精灵仪式。
    if ((id===21 || id===22) && !ids.includes(23) && !ids.includes(24) &&
        !(floor>=20302 && floor<=20309) && list.some(z=>z.fl===20301))
      list=list.filter(z=>z.fl===20301 || z.fl===floor);
    zones.set(id,list);
    for (const k of new Set(list.map(spot))) shared.set(k,(shared.get(k)??0)+1);
  }
  const score=(z:PokedexZone)=>(shared.get(spot(z))??0)*1000 + (z.fl===floor?200:0) + z.prob;
  return new Map([...zones].map(([id,list])=>[id,list.sort((a,b)=>score(b)-score(a))[0]]));
}

// The unlock is saved by the server. Selections belong only to this character's
// current session and never modify the player's normal or training lists.
export class PetOrders {
  private selected=new Set<string>();
  private visit?: {zone:PokedexZone; ids:number[]};
  private full=false;
  private remaining=false;
  private enabled:()=>boolean;
  private team:()=>StatusStore[];
  constructor(enabled:()=>boolean,team:()=>StatusStore[]) {this.enabled=enabled;this.team=team}
  get active() { return this.selected.size>0 && this.enabled(); }
  private counts() {
    const counts=new Map<string,number>();
    for(const s of this.team()) for(const it of s.items)
      if (it?.name.includes('宠物委托书')) counts.set(it.name,(counts.get(it.name)??0)+(it.pile||1));
    return counts;
  }
  // Once a sheet leaves the team, a later purchase needs a fresh selection.
  reconcile(counts=this.counts()) {
    for (const name of this.selected) if (!counts.has(name)) this.selected.delete(name);
  }
  held() {
    if (!this.enabled()) return [];
    const counts=this.counts();
    this.reconcile(counts);
    return data.orders.flatMap(order=>{
      const copies=counts.get(order.name)??0;
      return copies ? [{order,copies,selected:this.selected.has(order.name)}] : [];
    });
  }
  toggle(order:Order) {
    if (!this.held().some(o=>o.order.name===order.name)) return;
    if (!this.selected.delete(order.name)) this.selected.add(order.name);
    this.visit=undefined;this.full=false;
    this.remaining=this.goals().some(g=>g.have<g.need);
  }
  clear() { this.selected.clear(); this.visit=undefined; this.remaining=this.full=false; }
  goals() {
    if (!this.active) return [];
    const all=new Map<number,Goal>();
    for (const {order,copies,selected} of this.held()) {
      if (!selected) continue;
      for (const t of order.targets) {
        const pet=species.get(t.id);
        if (!pet) continue;
        const g=all.get(t.id) ?? {pet,need:0,have:0};
        g.need+=t.count*copies;
        all.set(t.id,g);
      }
    }
    for (const s of this.team()) s.pets.forEach((p,i)=>{
      if (!p || i===s.battlePet || i===s.player.ridePetNo || s.petState?.[i]) return;
      const g=all.get(p.petId??-1);
      if (g && freshOrderPet(s,p)) g.have++;
    });
    return [...all.values()];
  }
  plan(floor:number) {
    const goals=this.goals(),player=this.team()[0].player;
    const zones=orderZones(goals.filter(g=>g.have<g.need).map(g=>g.pet.no),player.level??1,player.transmigration??0,floor);
    for (const g of goals) g.zone=zones.get(g.pet.no);
    return goals;
  }
  wants(name:string,gfx:number) {
    return this.active && targets.has(name) && this.goals().some(g=>g.pet.name===name && g.pet.gfx===gfx && g.have<g.need &&
      (g.pet.minTrans??0)<=(this.team()[0].player.transmigration??0));
  }
  start(id:number,floor:number) {
    const goals=this.plan(floor),g=goals.find(g=>g.pet.no===id),zone=g?.zone;
    if (!zone || !g) return;
    this.full=false;
    this.visit={zone,ids:goals.filter(t=>t.zone && spot(t.zone)===spot(zone)).map(t=>t.pet.no)};
    this.remaining=true;
    return {pet:g.pet,zone};
  }
  stop(floor:number,x:number,y:number) {
    if (!this.active && !this.visit) return '';
    const near=(zone:PokedexZone) => zone.fl===floor && Math.max(Math.abs(x-zone.x),Math.abs(y-zone.y))<=5;
    const local=this.visit && near(this.visit.zone) ? this.visit.ids : undefined;
    const goals=this.goals(),todo=goals.filter(g=>g.have<g.need);
    if (!goals.length) { this.clear(); return local?'委托书已不在队中，合并捕捉已停止。':''; }
    if (!todo.length && this.remaining) {
      this.visit=undefined; this.remaining=false;
      return '委托宠已抓齐，请回对应村庄确认交宠。';
    }
    if (local && !todo.some(g=>local.includes(g.pet.no))) {
      this.visit=undefined;
      return '这一处已抓够，请到合并捕捉查看下一处。';
    }
    const full=this.team().every(s=>s.pets.filter(Boolean).length>=5);
    if (!full) this.full=false;
    if (full && !this.full && (local || todo.some(g=>g.pet.zones.some(near)))) {
      this.full=true;
      return '队伍宠物栏已满，请先交宠或寄存。';
    }
    this.remaining=todo.length>0;
    return '';
  }
}
