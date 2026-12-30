import { petLabel } from './pet_label.ts';
// 0252 的 @QS 只读快照。低两位为来吉卡、积分，余下为宠物模板号。
import catalog from '../data/encounter.json' with { type: 'json' };
import { loadSpr, PET_PREVIEW_DIR, PET_PREVIEW_DIRS, pickPreviewSeq, type Frame } from '../sprites.ts';
import { goldFeather, paintWheel, prepareShrine } from './shrine_draw.ts';

export class ShrineSeen {
  private known?: Set<number>;
  update(words: number[]) {
    const fresh = this.known ? words.filter(n => !this.known!.has(n)) : [];
    this.known ??= new Set();
    for (const n of words) this.known.add(n);
    return fresh;
  }
}

export function drawResult(text: string) {
  const lines = text.trim().split(/\r?\n/);
  const summary = lines.at(-1)?.match(/^已抽(\d+)次，扣(\d+)(积分|张来吉卡)/);
  const count = Number(summary?.[1]);
  const single = lines.length === 3 && lines[1].includes('使用了1张来吉卡') && lines[2].startsWith('全队还可使用');
  const card = single || summary?.[3] === '张来吉卡';
  if (!single && !(count > 0 && count <= 10 && count === lines.length - 1)) return;
  if (!single && Number(summary?.[2]) !== count * (card ? 1 : 20)) return;
  const rewards = lines.slice(0, single ? 1 : count).map(raw => ({
    name: raw.split(/ · 代收 |（[^（）]*收取）/)[0].replace(/^【(极品|稀有)】/, ''),
    grade: raw.startsWith('【极品】') ? 2 : raw.startsWith('【稀有】') ? 1 : 0,
  }));
  return { card, rewards };
}

type Ctx = CanvasRenderingContext2D;
type Play = (kind: string) => void;
const pi = Math.PI;
const smooth = (v: number) => { const x = Math.max(0, Math.min(1,v)); return x*x*(3-2*x); };
function title(c: Ctx, text: string, y: number, size: number, color: string, width = 436) {
  c.font = 'bold '+size+'px "PingFang SC","Microsoft YaHei",sans-serif';
  c.textAlign = 'center'; c.lineJoin = 'round'; c.lineWidth = size * .135;
  c.strokeStyle = '#32190c'; c.strokeText(text,0,y,width);
  c.fillStyle = color; c.fillText(text,0,y,width);
}
function light(c: Ctx, t: number, flash: number) {
  const g = c.createRadialGradient(0,0,0,0,0,212);
  g.addColorStop(0,'#ffdd68'); g.addColorStop(.58,'#ef911c85'); g.addColorStop(1,'#db710000');
  c.fillStyle = g; c.fillRect(-212,-212,424,424);
  c.save(); c.rotate(t*.1);
  const rays = c.createRadialGradient(0,0,0,0,0,211);
  rays.addColorStop(0,'#ffe79c'); rays.addColorStop(1,'#ffdb5b00');
  c.fillStyle = rays;
  for(let i=0;i<32;i++) {
    c.rotate(pi/16); c.beginPath(); c.moveTo(0,0); c.lineTo(-12,205); c.lineTo(12,205); c.fill();
  }
  c.restore();
  for(let i=0;i<22;i++) {
    const a = i*2.4+t*.27, r = 151+27*Math.sin(i*7);
    const s = 1+Math.pow((1+Math.sin(t*5+i*3.7))/2,5)*10+flash*5;
    c.save(); c.translate(r*Math.sin(a),r*Math.cos(a)*.85);
    c.scale(s,s); c.shadowColor = '#ffb21a'; c.shadowBlur = 11;
    c.fillStyle = '#fffbd0'; c.fill(new Path2D('M0 -1.5 Q.1 -.12 1 0 Q.1 .12 0 1.5 Q-.1 .12 -1 0 Q-.1 -.12 0 -1.5'));
    c.restore();
  }
}

type Paint = (c: Ctx, t: number, width: number, height: number) => void;

async function picture(url: string) {
  const im = new Image();
  im.src = url;
  await im.decode();
  return im;
}

// 原版偏移按整套动作一起缩放，保证尾巴、耳朵不会被裁掉，站立时脚底不跳动。
async function petArt(gfx: number, withLeap: boolean): Promise<Paint> {
  const spr = await loadSpr(gfx);
  function facing(id: number) {
    return pickPreviewSeq(spr, id, PET_PREVIEW_DIR, PET_PREVIEW_DIRS) ?? undefined;
  }
  const stand = facing(3);
  const idle = stand && new Set(stand.frames.map(f => f.bmp)).size>1 ? stand : facing(4) ?? stand ?? facing(0);
  const leap = withLeap ? facing(0) : undefined;
  const frames = [...idle?.frames ?? [], ...leap?.frames ?? []];
  const images = new Map<number, HTMLImageElement>();
  await Promise.allSettled([...new Set(frames.map(f => f.bmp))].map(async bmp => {
    images.set(bmp,await picture('/api/gfx/'+bmp+'.png?orig=1'));
  }));
  function pose(list: Frame[], ms: number): Paint {
    const left = Math.min(...list.map(f => f.ox)), right = Math.max(...list.map(f => f.ox+f.w));
    const top = Math.min(...list.map(f => f.oy)), foot = Math.max(...list.map(f => f.oy+f.h));
    return (c,t,w,h) => {
      const f = list[Math.floor(t*1000/(ms||900)*list.length)%list.length];
      const im = images.get(f.bmp) ?? images.values().next().value;
      if (!im) return;
      const scale = Math.min(w/(right-left), h/(foot-top));
      c.imageSmoothingEnabled = scale<1;
      c.drawImage(im,(f.ox-(left+right)/2)*scale,(f.oy-foot)*scale+h/2,f.w*scale,f.h*scale);
    };
  }
  const rest = idle?.frames.length ? pose(idle.frames,idle.time) : undefined;
  const jump = leap?.frames.length ? pose(leap.frames,700) : undefined;
  return (c,t,w,h) => {
    if (jump && t<.7) {
      c.save(); c.translate(0,-25*Math.sin(pi*t/.7)); jump(c,t,w,h); c.restore();
    } else rest?.(c,Math.max(0,t-(jump ? .7 : 0)),w,h);
  };
}

async function portrait(word: number) {
  const pet = catalog.pets.find(p => p.no === (word >> 2));
  if (!pet) return;
  const paint = await petArt(pet.gfx,true);
  return (c: Ctx, t: number) => {
    light(c,t,Math.exp(-(((t-.47)/.14)**2)));
    c.beginPath(); c.ellipse(0,110,148,22,0,0,pi*2); c.fillStyle='#2a110774'; c.fill();
    c.strokeStyle='#ffc85d'; c.lineWidth=2; c.stroke();
    c.save(); c.translate(0,-14); paint(c,Math.max(0,t-.1),348,276); c.restore();
    title(c,petLabel(pet),183,39,'#ffdf6c');
    title(c,['','已加入来吉卡奖池','已加入积分奖池','已永久加入来吉卡和积分奖池'][word&3],234,26,'#fff2c9');
  };
}

// 负数是实际宠物造型，正数是背包图号。石币没有物品记录，使用游戏内钱袋图标。
async function prizeArt(id: number, leap: boolean): Promise<Paint> {
  if (id<0) return petArt(-id,leap);
  const im = await picture('/api/gra/'+(id || 24221)+'.png?orig=1');
  return (c,_t,w,h) => {
    const scale = Math.min(w/im.width,h/im.height);
    c.imageSmoothingEnabled = scale<1;
    c.drawImage(im,-im.width*scale/2,-im.height*scale/2,im.width*scale,im.height*scale);
  };
}

// 用服务端结算顺序区分同名、同图的奖品。旧版和六转没有逐行图号。
export function highlights(rewards: {grade:number}[], ids?: number[]) {
  if (!ids || ids.length!==rewards.length || ids.length<2) return [];
  let end=0;
  return rewards.flatMap(({grade},i)=>{
    if (grade!==2) return [];
    const start=end;
    end+=ids[i]<0 ? 2.55 : 1.95;
    return [{i,start,end}];
  });
}

function spotlight(c:Ctx,t:number,left:number,i:number,count:number,name:string,pet:boolean,paint?:Paint) {
  const burst=Math.exp(-(((t-.29)/.1)**2)), enter=smooth((t-.18)/.27);
  c.globalAlpha=smooth(left/.22);
  c.translate(0,-24);
  light(c,t*2,burst);
  if (t<.38) goldFeather(c,i,count,t);
  if (!enter) return;
  c.globalAlpha*=enter;
  c.save();
  c.scale(1,.23);
  for (const r of [155,166]) {
    c.beginPath(); c.arc(0,530,r,0,2*pi);
    c.shadowBlur=14; c.shadowColor='#ff9100'; c.strokeStyle='#ffe286'; c.lineWidth=4; c.stroke();
  }
  c.restore();
  c.save();
  const scale=.36+.64*enter+.09*Math.sin(pi*enter)+.1*burst;
  c.scale(scale,scale);
  c.shadowColor='#ffac16'; c.shadowBlur=16;
  paint?.(c,Math.max(0,t-.2),pet?344:185,pet?250:185);
  c.restore();
  title(c,'第 '+(i+1)+' 抽  ·  极品'+(pet?'宠物':''),-175,28,'#ffdf65');
  title(c,name.replace(/^(宠物|装备) · /,''),211,36,'#fff1a5',404);
}

const colors = ['#fff4ce','#ebc3ff','#ffdd55'];
// 直接装饰原来的结算行，保留代收人、未完成原因、扣费和原按钮。
function receipt(ids: number[], painters: Map<number,Paint>) {
  const rows = document.querySelectorAll<HTMLElement>('#dialog > .line');
  const grid = document.createElement('div');
  grid.style.cssText='display:grid;grid-template-columns:repeat('+ (ids.length>1 ? 2 : 1) +',minmax(0,1fr));gap:4px;margin-bottom:6px';
  grid.style.width=ids.length>1 ? 'min(80vw,510px)' : 'min(78vw,365px)';
  rows[0].before(grid);
  ids.forEach((id,i) => {
    const row = rows[i], canvas = document.createElement('canvas');
    const multi = ids.length>1;
    row.style.cssText='display:flex;align-items:center;gap:5px;background:#301e1280;padding:3px;line-height:1.25;min-width:0;';
    if (multi) row.style.fontSize='clamp(12px,1.7vw,16px)';
    if (row.textContent?.startsWith('【')) row.style.color=colors[row.textContent.startsWith('【极品')?2:1];
    canvas.width=canvas.height=112;
    canvas.style.cssText='flex:none;aspect-ratio:1;width:'+(multi?'clamp(30px,9vw,56px)':'clamp(70px,20vw,116px)');
    row.prepend(canvas); grid.append(row);
    const c = canvas.getContext('2d')!;
    c.translate(56,56);
    const start=performance.now();
    function tick(now:number) {
      if (!canvas.isConnected || !canvas.offsetWidth) return;
      const paint=painters.get(id);
      c.clearRect(-56,-56,112,112);
      paint?.(c,(now-start)/1000,108,108);
      if (id<0 || !paint) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  });
}

export class ShrineFX {
  private seen = new ShrineSeen();
  private queue: number[] = [];
  private timer = 0;
  private generation = 0;
  private loading = false;
  private stop?: () => void;
  private drawing = false;
  private play: Play;
  private busy: () => boolean;
  constructor(play: Play, busy: () => boolean) { this.play = play; this.busy = busy; }
  reset() {
    this.generation++; this.queue = []; this.seen = new ShrineSeen(); this.loading = false;
    this.stop?.(); clearTimeout(this.timer);
  }
  sync(words: number[]) {
    this.queue.push(...this.seen.update(words));
    this.schedule();
  }
  private schedule() {
    if (!this.queue.length || this.loading || this.stop) return;
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.next(), 240);
  }
  private async next() {
    if (this.stop || this.busy()) { this.schedule(); return; }
    const gen = this.generation;
    this.loading = true;
    const page = this.queue.slice(0,4);
    const pets = await Promise.all(page.map(portrait));
    if (gen !== this.generation) return;
    this.loading = false;
    if (this.stop || this.busy()) { this.schedule(); return; }
    this.queue.splice(0,page.length);
    this.show('奖 池 解 锁','shrine_unlock',4.5,(c,t) => {
      pets.forEach((paint,i) => {
        c.save();
        if (pets.length === 1) c.translate(0,-38);
        else {
          c.translate(i===2 && pets.length===3 ? 0 : i%2 ? 119 : -119, pets.length>2 ? (i<2 ? -115 : 106) : -28);
          c.scale(.51,.51);
        }
        paint?.(c,t); c.restore();
      });
    });
  }
  closeDraw() { if (this.drawing) this.stop?.(); }
  draw(text: string, ids?: number[]) {
    const result = drawResult(text);
    if (!result) return;
    const {card,rewards} = result;
    const multi = rewards.length>1;
    const spots=highlights(rewards,ids);
    const extra=spots.at(-1)?.end ?? 0;
    let played=-1, step=0, landed=false;
    const painters = new Map<number,Paint>();
    if (ids && ids.length===rewards.length) {
      for (const id of new Set(ids)) {
        void prizeArt(id,spots.some(s=>ids[s.i]===id)).then(paint=>painters.set(id,paint)).catch(()=>painters.set(id,()=>{}));
      }
      receipt(ids,painters);
    }
    if (document.hidden) return;
    this.stop?.();
    prepareShrine();
    this.drawing = true;
    this.show(card?'来吉卡转盘':'神社积分转盘',card?'shrine_box':'shrine_lot',multi?5.2+extra:3.75,(c,elapsedTime)=>{
      let t = elapsedTime - .6;
      if (!landed && elapsedTime >= 1.5) {
        this.play('shrine_stop');
        landed = true;
      }
      if (extra && t>=1.16) {
        const elapsed=t-1.16;
        const spot=spots.find(s=>elapsed<s.end);
        if (spot) {
          const {i,start,end}=spot, id=ids![i];
          if (played!==i) { this.play('shrine_jackpot'); played=i; }
          spotlight(c,elapsed-start,end-elapsed,i,rewards.length,rewards[i].name,id<0,painters.get(id));
          return;
        }
        t-=extra;
      }
      const reveal = extra && t<1.16 ? 0 : smooth((t-1.08)/.34);
      c.save(); c.translate(0,-36);
      light(c,elapsedTime,Math.exp(-(((t-.94)/.12)**2)));
      if (reveal<1 && (!extra || t<1.16)) {
        c.scale(1-.85*reveal,1-.85*reveal);
        const next = paintWheel(c,elapsedTime,rewards[0].name);
        if (next !== step && elapsedTime < 1.5) this.play('shrine_tick');
        step = next;
        title(c, (card ? '来吉卡' : '积分') + ' · 已抽 ' + rewards.length + ' 次', 236, 23, '#ffe4a6');
      }
      c.restore();
      if (!reveal) return;
      c.globalAlpha = reveal;
      if (multi) {
        c.fillStyle='#301b10ec'; c.fillRect(-228,-237,456,474);
      }
      rewards.forEach(({grade,name},i) => {
        const id=ids?.[i], pet=id!==undefined && id<0;
        const appear = smooth((t-1.08-i*.045)/.26);
        if (!appear) return;
        c.save();
        c.globalAlpha=appear;
        c.translate(multi ? (i%2?111:-111) : 0,multi ? -164+Math.floor(i/2)*86 : -30);
        const color=colors[grade], label=name.replace(/^(宠物|装备) · /,'');
        if (multi) {
          c.beginPath(); c.roundRect(-108,-40,216,80,7);
          c.fillStyle=['#513624','#50304b','#764417'][grade]; c.fill();
          c.lineWidth=grade?2:1; c.strokeStyle=grade?color:'#946439'; c.stroke();
          c.translate(-64,0);
        }
        c.save();
        c.scale(appear,appear);
        c.shadowBlur=grade?15:6; c.shadowColor=grade===2?'#ffa320':grade?'#b073ff':'#1b0d08';
        if (id!==undefined) painters.get(id)?.(c,t-1.08,multi?78:pet?334:184,multi?72:pet?276:184);
        c.restore();
        const tag=['','稀有','极品'][grade];
        if (multi) {
          c.translate(38,-10);
          c.textAlign='left'; c.fillStyle=color; c.font='bold 16px sans-serif';
          c.fillText((i+1)+'  '+tag,0,0);
          c.translate(63,0);
          title(c,label,26,21,color,123);
        } else {
          if (tag) title(c,tag,172,25,color);
          title(c,label,215,34,color,418);
        }
        c.restore();
      });
    }, extra ? () => spots.every(s=>painters.has(ids![s.i])) : undefined);
  }
  private show(heading: string, se: string, duration: number, paint: (c:Ctx,t:number)=>void, ready?:()=>boolean) {
    const layer = document.createElement('div'), panel = document.createElement('div');
    const canvas = document.createElement('canvas'), plaque = document.createElement('div');
    layer.className = 'shrine-fx';
    layer.dataset.popup = 'shrine';
    layer.style.cssText='position:fixed;inset:0;z-index:49;display:grid;place-items:center;background:#100904a8;cursor:pointer';
    panel.style.cssText='position:relative;width:min(520px,91vw,78vh);aspect-ratio:520/552;border-image:url(/api/ui/game/frame_stone.png) var(--stone-cut, 48) fill / 9% stretch;container-type:inline-size';
    plaque.style.cssText='position:absolute;left:23%;top:-5%;width:54%;height:13%;display:grid;place-items:center;background:url(/api/ui/game/blank_plank.png) center/100% 100%;font-size:6.25cqw;font-weight:bold;color:#fff2b5;text-shadow:1px 2px 2px #321a0c,-1px -1px #45200a';
    plaque.textContent=heading;
    canvas.width=520; canvas.height=552; canvas.style.cssText='display:block;width:100%;height:100%';
    const c=canvas.getContext('2d')!;
    const dialog = this.drawing ? document.getElementById('dialog') : null;
    if (dialog) dialog.style.visibility='hidden';
    panel.append(canvas,plaque); layer.append(panel); document.body.append(layer);
    let raf=0, start=performance.now(), sounded=false;
    const key=(e:KeyboardEvent) => {
      if (['Escape','Enter',' '].includes(e.key)) { e.stopImmediatePropagation(); e.preventDefault(); finish(); }
    };
    const finish=()=>{
      cancelAnimationFrame(raf); window.removeEventListener('keydown',key,true);
      layer.remove(); if (dialog) dialog.style.visibility='';
      this.stop=undefined; this.drawing=false; this.schedule();
    };
    layer.addEventListener('dismiss',finish,{once:true});
    this.stop=finish;
    layer.onpointerdown=e=>e.stopPropagation();
    layer.onclick=e=>{ e.stopPropagation(); finish(); };
    window.addEventListener('keydown',key,true);
    // 慢连接下短暂停在转盘停下时，加载失败也能继续看结算。
    let held=0;
    const tick=(now:number)=>{
      if (ready && now-start>=1750 && held<1200 && !ready()) {
        const delay=Math.min(now-start-1750,1200-held);
        start+=delay; held+=delay;
      }
      const t=Math.max(0,(now-start)/1000);
      if (t>=duration) { finish(); return; }
      if (!this.drawing && this.busy()) { finish(); return; }
      if (!sounded) { this.play(se); sounded=true; }
      layer.style.opacity=String(smooth(t/.16)*smooth((duration-t)/.22));
      panel.style.transform='scale('+(.88+.12*smooth(t/.32))+')';
      c.clearRect(0,0,520,552); c.save(); c.translate(260,276);
      c.fillStyle='#362317'; c.beginPath(); c.roundRect(-228,-237,456,474,18); c.fill(); c.clip();
      paint(c,t); c.restore();
      raf=requestAnimationFrame(tick);
    };
    raf=requestAnimationFrame(tick);
  }
}
