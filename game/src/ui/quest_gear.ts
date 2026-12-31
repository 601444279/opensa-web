import { EQUIP_SLOTS } from '../net/status.ts';

export const gearJobs = ['通用', '白狼勇士', '暗灵法师', '追猎者'];
const slots = ['头部', '身体', '主手', '饰品一', '饰品二', '腰带', '副手', '鞋子', '手套'];
export interface GearRow {
  owner:number; slot:number; id:number; turn:number; job:number; wearers:number; gfx:number; name:string;
}

// The backpack is sorted for display. Only the warehouse uses literal positions.
export function gearLocation(slot:number) {
  if (slot < 0) return '仓库第'+Math.ceil(-slot/48)+'页第'+((-slot-1)%48+1)+'格';
  return slot < EQUIP_SLOTS ? '已穿 · '+slots[slot] : '背包';
}

export function gearPage(text:string) {
  const [head,...entries]=text.split('~');
  const [,ticket,cursor,...info]=head.split(' ');
  const rows:GearRow[]=[], names:string[]=[];
  for (const entry of entries) {
    const fields=entry.split(' ');
    if (fields[0]==='p') names[+fields[1]]=fields.slice(2).join(' ');
    else {
      const [owner,slot,id,turn,job,wearers,gfx]=fields.slice(0,7).map(Number);
      rows.push({owner,slot,id,turn,job,wearers,gfx,name:fields.slice(7).join(' ')});
    }
  }
  return { ticket:+ticket, cursor:+cursor, error:+cursor===-2?info.join(' '):'', turn:+info[0], names, rows };
}

export function filterGear(rows:GearRow[], names:string[], _turn:number, key:string, job:number, state:number) {
  const q=key.trim().toLowerCase();
  return rows.filter(r=>(job<0 || job===r.job) &&
    (!state || (state===1 ? r.wearers : !r.wearers)) &&
    (!q || [r.name,r.id,names[r.owner],r.owner?'伙伴':'主角',gearLocation(r.slot)].join(' ').toLowerCase().includes(q)));
}
