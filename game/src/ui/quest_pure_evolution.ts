import type { Ctx, QState, QuestDef, Where } from './quest.ts';

const at = (floor:number,x:number,y:number,who:string):Where => ({floor,x,y,who});
const step = (text:string,where?:Where,tip?:string,kind:QState['kind']='doing'):QState => ({kind,step:{text,where,tip}});
const director = at(1209,21,18,'塔鲁巴鲁');
const master = at(1215,14,12,'捷克比');
const dragons = [
  at(300,355,166,'利则诺顿'), at(300,358,166,'扬奇洛斯'),
  at(300,412,308,'邦浦洛斯'), at(300,358,166,'邦奇诺'), at(300,412,308,'布鲁顿'),
];
const giftIds=[2518,2520,2519,2525,2526];
const gifts = ['利诺恩的首饰','奇洛斯的戒指','奇诺的手环','布鲁德的竖琴','浦洛斯的笛'];

// 五本片段同名，按道具编号核对。重复的同一本不能替代另一本。
function evolution(c:Ctx):QState {
  if(c.end(206)) return {kind:'done',reward:'已领取一只进化人龙，可向捷克比徒弟换取愤怒之泉'};
  if(c.level<110 || !c.end(4) || !c.end(48) || !c.end(31))
    return step('需110级、成人仪式、首次转生和五兄弟的山寨',undefined,undefined,'locked');
  if(!c.end(199)) {
    if(!c.now(199)) {
      if(!c.palaceCount?.(21791)) {
        const [f,x,y]=c.sideSpots?.slice(69,72)??[];
        return step('捡起地上的宣传文件',f>0&&x>=0&&y>=0?at(f,x,y,'宣传文件'):at(40,16,13,'宣传文件'),
          '纸张有人捡过就会换位置。确认拾取后，带到柯尔克便利商店。','todo');
      }
      return step('出示宣传文件进研究所，向塔鲁巴鲁接委托',director);
    }
    const parts=[[20761,'息灾'],[20762,'增益'],[21788,'调伏'],[21789,'敬爱'],[21790,'钩召']] as const;
    const missing=parts.filter(([id])=>!c.palaceCount?.(id)).map(([,name])=>name);
    if(!missing.length) return step('向塔鲁巴鲁交出五种奥义片段各一本',director,'随身的宣传文件和翻译也会收走，遗失后无需补拿。');
    if(!c.palaceCount?.(20765)) return step('向浿莉丝领取醒龙奥义的翻译',at(1209,25,21,'浿莉丝'));
    const task=c.bagFree===0?'背包已满，先留出'+missing.length+'格':'带翻译到沙姆岛收集不同的奥义片段';
    return step(task+'（'+(parts.length-missing.length)+'/5）',at(400,75,55,'夺书魔兽出没区'),
      '在附近遇敌，还缺「'+missing.join('」「')+'」。查看片段说明区分同名道具，保留翻译和每种片段各一本。');
  }
  if((c.trans??0)<6) return step('六转后可向捷克比交付五色人龙',undefined,'进化人龙满档成长超过六转常规上限。','locked');
  if(!c.now(200)) return step('到普拓洞穴找捷克比，准备进化仪式',master);
  // 91、92、94 同在山寨附近，93、95 同在东南面。按编号来回过洞会多走一千多步。
  const i=[0,1,3,2,4].find(k=>!c.pets.some(p=>p.petId===91+k&&p.orderOk));
  if(i!==undefined) {
    const w=dragons[i];
    if(c.carriedPets?.some(p=>p.petId===91+i&&p.orderOk))
      return step('先让'+w.who+'休息，再准备进化仪式',undefined,'出战或骑乘的宠物无法交付。');
    const full=c.petSpace===false || c.carriedPets?.length===5;
    const same=c.carriedPets?.find(p=>p.petId===91+i);
    return step((full?'先腾出宠位，再':'')+'捕捉'+w.who+'，为进化仪式备齐五色人龙',{...w,who:w.who+'出没区'},
      (same?'已有同种宠物，先卸装备、恢复原名并设为休息。已升级或转生的需另找。':'')+
      '山寨奖励或野外捕捉均可，不必是1级。捕捉率为0%时先压低血量。二转后完成「赛尔的委托」可提高5个百分点。'+
      '只收休息中、未升级、未转生、原名且无装备的人龙。可由同账号的同行伙伴携带，其他玩家的宠物不计。');
  }
  return step('交出五色人龙各一只，选择一只进化人龙',master,'确认选择后会收走五只，想保留的请先寄存。');
}

export const PURE_EVOLUTION_QUESTS:QuestDef[]=[
  {id:'pure199',title:'【柯尔克】醒龙奥义与人龙进化',level:110,state:evolution},
  {id:'pure200',title:'【吉鲁岛】五兄弟的力量',level:110,state(c) {
    if(c.end(200)||c.palaceCount?.(21787)) return {kind:'done',reward:'愤怒之泉，可用于进化人龙'};
    if(!c.end(199)||!c.end(206)) return step('先完成人龙进化',undefined,undefined,'locked');
    if(c.level<110||!c.end(4)) return step('进普拓洞穴内室需110级并完成成人仪式',undefined,undefined,'locked');
    const missing=gifts.filter((_,i)=>!c.palaceCount?.(giftIds[i]));
    const held=missing.find(name=>c.has?.(name)||c.compHas?.(name));
    if(held) return step('先从伙伴'+(c.compHas?.(held)||'')+'取回'+held+'，放进自己背包');
    if(missing.length) return step('集齐五兄弟的信物，还缺'+missing.join('、'),undefined,
      '山寨通关时每人五选一。请与选了其他奖励的伙伴凑齐，取回自己背包后再去普拓洞穴。','todo');
    const worn=gifts.find((name,i)=>c.equipped?.(name)&&c.palaceCount?.(giftIds[i])===1);
    if(worn) return step('先卸下'+worn+'放进背包，再交五件信物');
    return step('将五件信物交给捷克比徒弟',at(1215,5,14,'捷克比徒弟'),'会收走五件信物，留一个背包空位。');
  }},
];
