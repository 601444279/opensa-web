import { HD_QUERY } from '../sprites.ts';
import { filterGear, gearJobs, gearLocation, gearPage, type GearRow } from './quest_gear.ts';
import { EQUIP_SLOTS } from '../net/status.ts';
import { plazasFor, stallOffsets } from './plazas.ts';
import rates from '../data/stock_rates.json' with { type: 'json' };

export const serviceNames = ['集市查货', '批量配药', '买委托书', '公会换件', '珊瑚转系', '装备查询'];
let gearTicket=0;
const trades = ['特产', '装备', '宠物', '补给', '奇珍', '材料'];
const grade = (g: number) => rates.评级[g] ?? '';
type Stock = { id:number; floor:number; x:number; y:number; kind:number; category:number; rank:number; price:number; name:string; place:string };
type Choice = { slot:number; from:number; source:string; id:number; price:number; name:string };

export function stockRows(text:string, village:(floor:number)=>string, pure80=false) {
  const [header, ...items] = text.split('~');
  const [,epoch,fl,s,trade] = header.split(' ');
  const floor=+fl, pos=plazasFor(pure80)[floor], offset=stallOffsets(floor)[+s];
  const rows:Stock[]=[];
  if (pos && offset && trade && trades[+trade]) for (const line of items) {
    const [fields,type]=line.split('^');
    const [id,cost,rank,...title]=fields.split(' ');
    const category=type==null ? +trade : Number(type);
    if (type==='' || !rates.商品类型[category]) continue;
    const name=title.join(' ').trim();
    if (!+id || !Number.isSafeInteger(+id) || !(+cost>0) || !Number.isSafeInteger(+cost) ||
        !name || !rank || !grade(+rank)) continue;
    rows.push({id:+id,category,floor,x:pos[0]+offset[0],y:pos[1]+offset[1],kind:+trade,rank:+rank,
      name,price:+cost,place:village(floor)});
  }
  return { epoch:+epoch, rows };
}

function node<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',text='') {
  const el=document.createElement(tag);
  el.className=cls; el.textContent=text;
  return el;
}
function button(label:string, run:()=>void) {
  const b=node('button','noskin',label);
  b.type='button'; b.onclick=run; return b;
}
function filter(label:string, names:string[], changed:()=>void) {
  const field=node('select');
  field.setAttribute('aria-label',label);
  for (const name of [label,...names]) field.append(node('option','',name));
  field.onchange=changed;
  return field;
}

// This view stays in the quest window, including during the regular status refresh.
export class SideRewards {
  private note=node('div','qtip');
  private body=node('div','qservice-items');
  private stock:Stock[]=[];
  private choices:Choice[]=[];
  private gear:GearRow[]=[];
  private owners:string[]=[];
  private serial=0;
  private epoch=0;
  private finished=false;
  private locked=false;
  private timer?:ReturnType<typeof setTimeout>;
  private mode:number;
  private send:(text:string)=>void;
  private village:(floor:number)=>string;
  private go:(floor:number,x:number,y:number,name:string)=>void;
  private ask:(text:string)=>Promise<boolean>;
  private pure80:boolean;
  constructor(mode:number,host:HTMLDivElement,send:SideRewards['send'],village:SideRewards['village'],
      go:SideRewards['go'],ask:SideRewards['ask'],back:()=>void,pure80=false) {
    this.pure80=pure80;
    this.mode=mode; this.send=send; this.village=village; this.go=go; this.ask=ask;
    const heading=node('div','qact');
    heading.append(node('b','qname',serviceNames[mode]),button('返回',back));
    host.replaceChildren(heading,this.note,this.body);
    host.scrollTop=0;
    if (mode===5) {
      this.note.textContent='正在查询全队装备…';
      this.requestGear(0);
      return;
    }
    this.note.textContent=mode ? '正在核对制作和交付记录…' : '正在核对已到访村庄的货单…';
    this.request(mode ? '@side '+mode : '@market scan 0 0');
  }
  close() { clearTimeout(this.timer); this.finished=true; }
  private request(cmd:string) {
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>this.stop(this.mode===5?'装备查询超时，请返回重试。':'暂未收到完整货单，请返回重试。'),8000);
    this.send(cmd);
  }
  private stop(s:string) { this.close(); this.body.replaceChildren(); this.note.textContent=s; }
  receive(text:string) {
    if (this.finished) return;
    if (this.mode===5) {
      if (!text.startsWith('gear ') || !this.serial) return;
      const page=gearPage(text);
      if (page.ticket!==this.serial) return;
      if (page.error) return this.stop(page.error);
      if (this.owners.length && this.owners.join('~')!==page.names.join('~'))
        return this.stop('队伍已变化，请返回重新查询。');
      this.owners=page.names;
      this.gear.push(...page.rows);
      if (page.cursor>=0) return this.requestGear(page.cursor);
      this.serial=0;
      this.showGear(page.turn);
      return;
    }
    const [header,...lines]=text.split('~');
    const [action,a,b,c,d,...rest]=header.split(' ');
    if (this.mode===0) {
      if (action==='stock') {
        const data=stockRows(text,this.village,this.pure80);
        if (!this.epoch || data.epoch===this.epoch) {
          this.epoch=data.epoch;
          this.stock.push(...data.rows);
        }
      } else if (action==='lookup') {
        if (a==='locked') return this.stop(this.pure80
          ? '六转开放。完成「追捕贝特汉」，将完整第三章交给瑞尔亚斯研究院的杉卓（24,9）。'
          : '六转搜捕窃贼贝特汉后，把完整第三章交给研究者塔夫。旧档遗失可向塔夫补领。');
        if (a==='busy') return this.stop('请在战斗、交易结束后由队长查货。');
        if (a==='expired' || (this.epoch && +a!==this.epoch)) return this.stop('摊位刚刚换货，请返回重新查询。');
        this.epoch=+a;
        if (+b>=0) return this.request('@market scan '+b+' '+a);
        this.showStock();
      }
    } else if (+a===this.mode) {
      if (action==='done') return this.stop([c,d,...rest].filter(Boolean).join(' '));
      if (action!=='options' && action!=='ready') return;
      if (this.serial && this.serial!==+b) return;
      this.serial=+b;
      if (action==='ready') return this.showChoices(+c,d);
      for (const line of lines) {
        const [id,price,...names]=line.split(' ');
        this.choices.push({slot:+c,from:+d,source:rest.join(' '),id:+id,price:+price,name:names.join(' ')});
      }
    }
  }
  private requestGear(cursor:number) {
    gearTicket=gearTicket%99999999+1;
    this.serial=gearTicket;
    this.request('@gear '+gearTicket+' '+cursor);
  }
  private showGear(turn:number) {
    clearTimeout(this.timer);
    this.note.textContent='主角 '+turn+' 转 · 查询本人和同行伙伴的装备栏、背包与仓库。按等级、职业和基础属性判断。';
    const bar=node('div','qservice-filter qgear-filter'), key=node('input');
    key.type='search'; key.placeholder='查装备、编号、队员或存放位置';
    key.setAttribute('aria-label',key.placeholder); key.autocomplete='off'; key.oninput=()=>render();
    const job=filter('全部职业',gearJobs,()=>render());
    const state=filter('全部装备',['有人达标','无人达标'],()=>render());
    const rows=node('div'), summary=node('div','qact');
    bar.append(key,job,state);
    this.body.replaceChildren(bar,summary,rows);
    this.gear.sort((a,b)=>Number(!!b.wearers)-Number(!!a.wearers));
    const render=(page=0)=>{
      const result=filterGear(this.gear,this.owners,turn,key.value,job.selectedIndex-1,state.selectedIndex);
      const pages=Math.max(1,Math.ceil(result.length/10));
      const prev=button('上一页',()=>render(page-1)), more=button('下一页',()=>render(page+1));
      prev.disabled=!page; more.disabled=page>=pages-1;
      summary.replaceChildren(node('span','qname',result.length+' 件 · '+(page+1)+'/'+pages+' 页'),prev,more);
      rows.replaceChildren();
      for (const r of result.slice(page*10,page*10+10)) {
        const row=node('div','qservice-row qgear-row');
        const icon=node('img');
        icon.alt=''; icon.onerror=()=>{ icon.hidden=true; };
        icon.src='/api/gra/'+r.gfx+'.png'+HD_QUERY;
        const place=(r.owner?this.owners[r.owner]:'主角')+' · '+gearLocation(r.slot);
        const members=this.owners.map((name,i)=>i?name:'主角').filter((_,m)=>r.wearers&(1<<m));
        const line=members.length ? '达标 · '+members.join('、') : r.turn>turn ? '需达到 '+r.turn+' 转' : '当前无人达标';
        row.append(icon,node('b','qname',r.name),node('span','qprice',(r.turn?r.turn+'转 · ':'')+(gearJobs[r.job]??'职业限定')),
          node('span','qplace',place),node('span',members.length?'qfit':'qtip',line));
        rows.append(row);
      }
      if (!result.length) rows.append(node('div','qtip','没有符合条件的装备。'));
    };
    render();
  }
  private showStock() {
    clearTimeout(this.timer);
    if (!this.stock.length) return this.stop('已到访村庄暂无在售商品。到访新村庄后可再查。');
    const refresh=new Date((this.epoch+1)*7200000).toTimeString().slice(0,5);
    this.note.textContent=refresh+' 换货，可查本轮未售商品。到摊位购买，需开启「路人」。';
    const bar=node('div','qservice-filter'), key=node('input');
    key.type='search'; key.placeholder='查商品或村庄'; key.setAttribute('aria-label',key.placeholder);
    key.autocomplete='off'; key.oninput=()=>render();
    const type=filter('全类型',rates.商品类型,()=>render());
    const stars=filter('全评级',rates.评级,()=>render());
    const rows=node('div'), summary=node('div','qtip');
    bar.append(key,type,stars); this.body.replaceChildren(bar,summary,rows);
    let page=0;
    const render=(next=0)=>{
      const q=key.value.trim().toLowerCase();
      const filtered=this.stock.filter(r=>(!q || (r.name+r.place+trades[r.kind]+r.id).toLowerCase().includes(q)) &&
        (!type.selectedIndex || type.selectedIndex===r.category+1) && (!stars.selectedIndex || stars.selectedIndex===r.rank+1));
      filtered.sort((a,b)=>a.price-b.price);
      page=next;
      const pages=Math.max(1,Math.ceil(filtered.length/12));
      const prev=button('上一页',()=>render(page-1)), more=button('下一页',()=>render(page+1));
      prev.disabled=!page;more.disabled=page>=pages-1;
      summary.className='qact';
      summary.replaceChildren(node('span','qname',filtered.length+' 件 · '+(page+1)+'/'+pages+' 页'),prev,more);
      rows.replaceChildren();
      for (const r of filtered.slice(page*12,page*12+12)) {
        const row=node('div','qact qservice-row qstock');
        const label=node('b','qname',[r.name,rates.商品类型[r.category],grade(r.rank)].join(' · '));
        const place=node('div','qplace',trades[r.kind]+'摊 · '+r.place+' ('+r.x+','+r.y+')');
        row.append(label,place,node('span','qprice',r.price.toLocaleString('zh-CN')+' 石币'),button('带路',()=>{
          if (Math.floor(Date.now()/7200000)!==this.epoch) return this.stop('货单已过期，请重新查询。');
          this.go(r.floor,r.x,r.y,r.name+' · '+trades[r.kind]+'摊');
        }));
        rows.append(row);
      }
      if (!filtered.length) rows.append(node('div','qtip','本轮没有符合条件的在售商品。'));
    };
    render();
  }
  private showChoices(limit:number,sizes='') {
    clearTimeout(this.timer);
    if (this.mode===1) {
      this.note.textContent='每瓶消耗 3 根逃走呼拔拔的骨。本次最多配 '+limit+' 瓶。';
      const row=node('div','qact qservice-filter'),qty=node('select');
      qty.setAttribute('aria-label','配制数量');
      for (let i=1;i<=limit;i++) if (sizes[i-1]!=='0') {
        const option=node('option','',i+' 瓶');
        option.value=String(i); qty.append(option);
      }
      row.append(qty,button('配制',()=>void this.confirm({slot:-1,from:2446,source:'',id:2449,price:0,name:'麻痹解药'},+qty.value)));
      this.body.replaceChildren(row); return;
    }
    if (this.choices.length!==limit) return this.stop('清单不完整，请返回重试。');
    this.note.textContent=this.mode===2?'按原价买一份。完成后仍需回委托村庄交宠。':
      this.mode===3?'交回背包原件，限同职业同转数且亲手制作过的款式。强化不会转移。':
      '同部位转系，每次 10,000 石币。两个系都要完成三阶精工，强化不会转移。';
    for (const r of this.choices) {
      const row=node('div','qact qservice-row'),label=node('div','qname');
      if (r.from) label.append(node('div','qplace','背包第 '+(r.slot-EQUIP_SLOTS+1)+' 格 · '+r.source+' →'));
      label.append(node('b','',r.name));
      row.append(label,node('span','qprice',r.price?r.price.toLocaleString('zh-CN')+' 石币':'原件换领'),
        button(r.from?'换件':'购买',()=>void this.confirm(r,1)));
      this.body.append(row);
    }
  }
  private async confirm(r:Choice,qty:number) {
    if (this.locked || this.finished) return;
    this.locked=true;
    const pay=this.mode===1 ? qty*3+' 根逃走呼拔拔的骨' :
      [r.from?'背包第 '+(r.slot-EQUIP_SLOTS+1)+' 格的'+r.source:'',r.price?r.price+' 石币':''].filter(Boolean).join('和');
    const ok=await this.ask('用'+pay+'换取'+r.name+' × '+qty+'？'+(r.from && this.mode!==1?'原件会收回，强化不会转移。':''));
    if (!ok || this.finished) { this.locked=false;return; }
    this.request(['@side',this.mode,this.serial,r.slot,r.from,r.id,qty,r.price].join(' '));
  }
}
