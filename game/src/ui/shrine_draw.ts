// 直接使用背包图号，原图与高清包都沿用素材服务的映射。
type Ctx = CanvasRenderingContext2D;
type Reward = { grade: number; name: string };
const BOX=24309, JAR=12924, SIGN=24313;
const GREEN=24378, BLUE=24379, FIRE=24225, GOLD=24381;
const icons = new Map<number,HTMLImageElement>();
function icon(id:number) {
  let im=icons.get(id);
  if (!im) {
    im=new Image();
    im.onerror=()=>icons.delete(id);
    im.src='/api/gra/'+id+'.png';
    icons.set(id,im);
  }
  return im;
}
export function prepareShrine() {
  [BOX,JAR,SIGN,GREEN,BLUE,FIRE,GOLD].forEach(icon);
}
function ease(t:number) { return 1-(1-Math.max(0,Math.min(1,t)))**3; }
function stamp(c:Ctx,id:number,x:number,y:number,w:number) {
  const im=icon(id);
  if (!im.naturalWidth) return;
  c.imageSmoothingEnabled=im.naturalWidth>64;
  const h=w*im.naturalHeight/im.naturalWidth;
  c.drawImage(im,x-w/2,y-h/2,w,h);
}
export function paintBox(c:Ctx,t:number) {
  // 沿原来吉卡礼盒的 V 形盖沿分两层，同一张图只移动盒盖。
  const open=ease((t-.68)/.46);
  c.save(); c.translate(0,28-Math.abs(Math.sin(t*10))*12*(1-open));
  c.rotate(Math.sin(t*20)*.12*(1-open));
  if (!open) stamp(c,BOX,0,0,232);
  else {
    const lid=new Path2D('M-120 -130 H120 V-28 L-8 64 L-120 -15 Z');
    const base=new Path2D('M-120 -15 L-8 64 L120 -28 V130 H-120 Z');
    c.save();c.clip(base);stamp(c,BOX,0,0,232);c.restore();
    const g=c.createRadialGradient(0,11,0,0,11,118);
    g.addColorStop(0,'#fffce9');g.addColorStop(.5,'#ffe47abc');g.addColorStop(1,'#ffc32d00');
    c.fillStyle=g;c.fillRect(-118,-107,236,236);
    c.translate(16*open,-90*open); c.rotate(.14*open);
    c.clip(lid);stamp(c,BOX,0,0,232);
  }
  c.restore();
}
function feather(c:Ctx,id:number,x:number,y:number,w:number,angle:number) {
  c.save();c.translate(x,y);c.rotate(angle-.86);
  stamp(c,id,0,0,w);c.restore();
}
function featherId(r:Reward) {
  if (r.grade===2) return GOLD;
  if (r.grade===1) return FIRE;
  return /^(宠物|装备)/.test(r.name) ? BLUE : GREEN;
}
export function goldFeather(c:Ctx,slot:number,count:number,t:number) {
  const d=2*slot/(count-1)-1, f=ease(t/.32);
  c.save();
  c.globalAlpha=1-ease((t-.22)/.16);
  c.shadowColor='#ffbc19'; c.shadowBlur=26;
  feather(c,GOLD,d*168*(1-f),(-82+47*d*d)*(1-f),101+125*f,d*.92*(1-f)+.45*f);
  c.restore();
}
export function paintLots(c:Ctx,t:number,rewards:Reward[]) {
  const jump=ease((t-.64)/.52), many=rewards.length>1;
  c.save();
  c.translate(many ? 0 : -82*jump, many ? 12-5*jump : 56-23*jump);
  const size=many ? .65-.42*jump : 1-.28*jump;
  c.scale(size,size);c.rotate(Math.sin(t*25)*.16*(1-jump));
  c.globalAlpha=many ? 1-jump : 1-.23*jump;
  stamp(c,JAR,0,0,162);
  for(let i=-3;i<=3;i++) {
    feather(c,[BLUE,GREEN,FIRE,GOLD][Math.abs(i)],i*26,-94+4*i*i+7*Math.cos(i+t*22)*(1-jump),110,i*.31);
  }
  // 罐口前沿遮住羽根，神签原图贴在罐身上。
  c.save();c.clip(new Path2D('M-85 -71 Q0 -4 85 -71 V110 H-85 Z'));stamp(c,JAR,0,0,162);c.restore();
  c.rotate(.81);stamp(c,SIGN,28,28,63);
  c.restore();
  if (!jump) return;
  rewards.forEach((r,i)=>{
    const d=many ? 2*i/(rewards.length-1)-1 : 1;
    const x=d*(many?168:106)*jump, y=(many?-82+47*d*d:-41)-69*Math.sin(jump*Math.PI);
    c.save();
    c.shadowColor=r.grade===2?'#ffbf16':r.grade===1?'#ff5626':'#ffeab2';
    c.shadowBlur=r.grade?22:7;
    feather(c,featherId(r),x,y,(many?101:165)*jump,d*jump*(many ? .92:.39));
    c.restore();
  });
}
