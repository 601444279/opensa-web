import type { Ctx, QuestDef, Where } from './quest.ts';

function at(floor:number,x:number,y:number,who:string):Where {return {floor,x,y,who}}
function step(text:string,where?:Where,tip?:string,kind:'doing'|'todo'|'locked'='doing'){
  return {kind,step:{text,where,tip}};
}

const xiao=at(3100,61,45,'小泽'), girl=at(200,488,524,'爱吃苹果的女孩');
const meat=at(3009,27,15,'加加的肉店'), rice=at(3009,27,36,'加加米店');
const apple=[[12154,'普通的苹果',at(3009,27,29,'水果店')],[12054,'晒干的蜥蜴',meat]] as const;
const skewers=[[2344,'小的肉',meat],[12202,'普通的串',rice],[12178,'普通的盐',rice],[12210,'晒干的炭',rice]] as const;
function cook(c:Ctx,fruit:boolean){
  const name=fruit?'白雪苹果':'烤焦的兽肉串烧', parts=fruit?apple:skewers;
  const tip='用宠物料理制作'+name+'，需要'+parts.map(p=>p[1]).join('、')+'各一份。'+
    (fruit?'成品带毒，留给女孩。':'小的肉也可以换成小块肉。保留吃过的白雪苹果。');
  for(const [id,item,shop] of parts){
    if(c.palaceCount?.(id)||c.has(item)||(id===2344&&c.has('小块肉')))continue;
    return step('做'+name+'，先去买'+item,shop,tip);
  }
  return step('打开宠物料理，制作'+name,undefined,tip);
}

export const PURE_FESTIVAL_QUESTS:QuestDef[]=[
  {id:'pure142',title:'【加鲁卡】小泽的白雪苹果（142 号）',level:30,state(c){
    if(c.end(142))return {kind:'done',reward:'灵气帽'};
    if(c.level<30)return step('先练到30级',undefined,undefined,'locked');
    if(!c.now(142))return step('找小泽接送苹果的委托',xiao,'需要一只会料理的宠物。','todo');
    // 周公给卡莉的信也叫“信”，伙伴代持时用说明辨认。
    if(c.palaceCount?.(1793)||c.memo?.('信').some(m=>m.includes('给小泽的信')))return step('把女孩的信交给小泽，领灵气帽',xiao);
    if(c.has('吃过的白雪苹果')){
      if(c.has('香甜的苹果'))return step('把香甜的苹果带回给小泽',xiao,'保留吃过的白雪苹果。');
      return c.has('烤焦的兽肉串烧')?step('带吃过的苹果和串烧去救女孩',girl):cook(c,false);
    }
    if(c.has('香甜的苹果'))return step('再问女孩病情，拿吃过的白雪苹果',girl);
    return c.has('白雪苹果')?step('把白雪苹果交给爱吃苹果的女孩',girl):cook(c,true);
  }},
  {id:'pureCat',title:'【萨伊纳斯】柯西的躲猫猫',level:1,state(c){
    const [f,x,y]=c.sideSpots?.slice(78,81)??[];
    const cat=f===2000&&x>0&&y>0?at(f,x,y,'柯西'):at(2000,62,33,'柯西');
    const n=[3,2,1].find(i=>c.has('贝壳碎片'+i))??0;
    if((c.ownItems??c).has('美丽的盐'))return step('先把美丽的盐存起来，再找柯西',undefined,'柯西见到盐就不肯玩。盐也可在店里买到。',n?'doing':'todo');
    return step(!n?'找柯西玩躲猫猫':n===3?'把贝壳碎片3交给柯西，换美丽的盐':'再找柯西，换贝壳碎片'+(n+1),
      cat,'每次交换后柯西会重新躲藏，点前往找他。',n?'doing':'todo');
  }},
  {id:'pure144',title:'【泪之海】失踪的渔夫（144 号）',level:140,state(c){
    const gail=at(3400,63,44,'盖尔');
    if(c.end(144))return {kind:'done',reward:'珊瑚耳饰和洛比特'};
    if(!c.end(4)||(c.level<30&&!(c.now(144)&&c.has('洛克侨的鳞片'))))return step('需30级并完成成人仪式',undefined,undefined,'locked');
    if(!c.now(144))return step('向盖尔打听失踪的渔夫',gail,'30级可接，洛克侨140级，另有四名120级跟班。','todo');
    if(c.has('洛克侨的鳞片')&&(c.trans??0)<1)return step('一转后交鳞片领取洛比特',undefined,undefined,'locked');
    if(c.has('洛克侨的鳞片'))return step('带鳞片回报盖尔，领耳饰和洛比特',gail,'留一个空宠位和一个道具空位。');
    return step('去史东尔洞窟地下六楼打洛克侨',at(8006,22,17,'洛克侨'),
      '下海前在加鲁卡（100,1018）找老渔民领鱼鳃草并吃下。经泪之海海底（386,199）进史东尔换气道。');
  }},
];
