// 0252 的 @QS 只读快照。低两位为来吉卡、积分，余下为宠物模板号。
import catalog from '../data/encounter.json' with { type: 'json' };
import { loadSpr, type Frame } from '../sprites.ts';
import { paintBox, paintLots, prepareShrine } from './shrine_draw.ts';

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
  const count = Number(lines.at(-1)?.match(/^已抽(\d+)次，扣\d+积分/)?.[1]);
  const card = lines.length === 3 && lines[1].includes('使用了1张来吉卡') && lines[2].startsWith('全队还可使用');
  if (!card && !(count > 0 && count <= 10 && count === lines.length - 1)) return;
  const rewards = lines.slice(0, card ? 1 : count).map(raw => ({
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

async function portrait(word: number) {
  const pet = catalog.pets.find(p => p.no === (word >> 2));
  if (!pet) return;
  const spr = await loadSpr(pet.gfx);
  const facing = (id: number) => {
    const dirs = spr?.actions?.[id];
    return dirs?.[1] ?? dirs?.[7] ?? Object.values(dirs ?? {})[0];
  };
  const idle = facing(3) ?? facing(4) ?? facing(0);
  const leap = facing(0) ?? idle;
  const images = new Map<number, HTMLImageElement>();
  for (const f of [...leap?.frames ?? [], ...idle?.frames ?? []]) {
    if (images.has(f.bmp)) continue;
    const im = new Image(); im.src = '/api/gfx/'+f.bmp+'.png?orig=1'; images.set(f.bmp,im);
  }
  await Promise.allSettled([...images.values()].map(im => im.decode()));
  function pose(frames: Frame[], time: number, moving: boolean) {
    const f = frames[Math.floor(time*frames.length)%frames.length];
    const im = images.get(f.bmp);
    if (!im?.naturalWidth) return;
    const foot = Math.max(...frames.map(a => a.oy+a.h));
    const left = Math.min(...frames.map(a => a.ox)), right = Math.max(...frames.map(a => a.ox+a.w));
    const height = Math.max(...frames.map(a => a.oy+a.h))-Math.min(...frames.map(a => a.oy));
    const scale = Math.min(3.1, 348/(right-left), 276/height);
    return { im, w:f.w*scale, h:f.h*scale, x:(f.ox-(left+right)/2)*scale,
      y: (f.oy-foot)*scale+124-(moving ? 25*Math.sin(pi*time) : 0) };
  }
  return (c: Ctx, t: number) => {
    const single = Math.max(0,t-.1);
    light(c,t,Math.exp(-(((t-.47)/.14)**2)));
    c.beginPath(); c.ellipse(0,110,148,22,0,0,pi*2); c.fillStyle='#2a110774'; c.fill();
    c.strokeStyle='#ffc85d'; c.lineWidth=2; c.stroke();
    const frame = single<.7 && leap?.frames.length ? pose(leap.frames,single/.7,true)
      : idle?.frames.length && pose(idle.frames,Math.max(0,single-.7)*1000/(idle.time||900),false);
    if (frame) {
      c.imageSmoothingEnabled=false; c.drawImage(frame.im,frame.x,frame.y,frame.w,frame.h);
    }
    title(c,pet.name,183,39,'#ffdf6c');
    title(c,['','已加入来吉卡奖池','已加入积分奖池','已永久加入来吉卡和积分奖池'][word&3],234,26,'#fff2c9');
  };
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
  draw(text: string) {
    const result = drawResult(text);
    if (!result || document.hidden) return;
    this.stop?.();
    const {card,rewards} = result;
    prepareShrine();
    this.drawing = true;
    this.show(card?'来吉卡盲盒':'神 社 羽 签',card?'shrine_box':'shrine_lot',rewards.length>1?3:2.15,(c,t)=>{
      const reveal = smooth((t-.72)/.24);
      c.save(); c.translate(0,-36);
      light(c,t,Math.exp(-(((t-.81)/.12)**2)));
      if (card) paintBox(c,t); else paintLots(c,t,rewards);
      c.restore();
      c.globalAlpha = reveal;
      if (rewards.length>1) {
        const shade=c.createLinearGradient(0,-20,0,161);
        shade.addColorStop(0,'#32190a00'); shade.addColorStop(.28,'#32190add'); shade.addColorStop(1,'#32190a00');
        c.fillStyle=shade; c.fillRect(-232,-20,464,181);
      }
      rewards.forEach(({grade,name},i) => {
        c.save();
        const multi = rewards.length>1;
        if (multi) c.translate(i%2?113:-113,38+Math.floor(i/2)*42);
        const tag = ['','稀有 · ','极品 · '][grade];
        if (grade) { c.shadowBlur=12; c.shadowColor=grade===2?'#ff8d20':'#cb8aff'; }
        const label=multi ? name.replace(/^(宠物|装备) · /,'') : name;
        title(c,(multi ? (i+1)+'. ' : '')+tag+label,multi?0:179,multi?22:34,['#fff4ce','#ebc3ff','#ffdd55'][grade],multi?211:425);
        c.restore();
      });
    });
  }
  private show(heading: string, se: string, duration: number, paint: (c:Ctx,t:number)=>void) {
    const layer = document.createElement('div'), panel = document.createElement('div');
    const canvas = document.createElement('canvas'), plaque = document.createElement('div');
    layer.className = 'shrine-fx';
    layer.style.cssText='position:fixed;inset:0;z-index:49;display:grid;place-items:center;background:#100904a8;cursor:pointer';
    panel.style.cssText='position:relative;width:min(520px,91vw,78vh);aspect-ratio:520/552;border-image:url(/api/ui/game/frame_stone.png) 64 fill / 9% stretch;container-type:inline-size';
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
    this.stop=finish;
    layer.onpointerdown=e=>e.stopPropagation();
    layer.onclick=e=>{ e.stopPropagation(); finish(); };
    window.addEventListener('keydown',key,true);
    const tick=(now:number)=>{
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
