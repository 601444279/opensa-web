import type { QuestDef, Where } from './quest.ts';

function at(floor:number,x:number,y:number,who:string):Where {return {floor,x,y,who}}
function step(text:string,where?:Where,tip?:string,kind:'doing'|'todo'|'locked'='doing'){
  return {kind,step:{text,where,tip}};
}

const mayor=at(3006,20,14,'加加的村长'),ambassador=at(3000,60,122,'欧乐大使');
const elder=at(51105,12,8,'幽居老者');
const keys=['双鱼宫钥匙','水瓶宫钥匙','白羊宫钥匙'];
const sleepers=[at(3000,104,99,'沉睡的小树'),at(3000,96,63,'沉睡的花丛'),
  at(3000,75,91,'沉睡的养猪老头'),at(3000,62,109,'沉睡的村舍志愿兵')];
const herbs=[['郁草芯',92,7],['烟黄根',18,70],['鱼皮枝',93,45],
  ['水蓝叶',40,21],['泪云芽',70,59],['慧灵原',34,20]] as const;

export const PURE_OLE_QUESTS:QuestDef[]=[{
  id:'pureOle',title:'【加鲁卡】欧乐村的解药',level:80,state(c){
    if(c.end(228))return {kind:'done',reward:'银色捉宠器和工具包。捉宠器放在主角背包就能捕捉迷宫银宠，每次使用后须等一小时。耐久下降后，将工具包拖到捉宠器上修复。'};
    if(!c.end(227)){
      if(c.level<80)return step('需80级才能调查加加村的怪病',undefined,undefined,'locked');
      if(!c.now(227)){
        // 村长同意调查不代表能进宫。缺少停发的凭证时不主动引导新角色接下整条任务。
        if(!c.has('觐见书')||!keys.some(n=>c.has(n)))return step('后续需自备觐见书和钥匙，当前没有发放活动',undefined,
          '钥匙限双鱼宫、水瓶宫、白羊宫三种，任选一把。没有凭证只能在加加村调查怪病。','locked');
        return step('找加加的村长调查怪病',mayor,'保留觐见书和星宫钥匙，完成村内调查后交给大使。','todo');
      }
      const n=[4,3,2,1].find(i=>c.has('指引信'+i))??0;
      if(n===4)return step('把指引信4交给加加的村长',mayor);
      return step('调查'+sleepers[n].who+'（'+n+'/4）',sleepers[n]);
    }
    if(c.has('解药')&&c.now(228))return step('带解药回加加的村长处领奖',mayor,'先留两个空格。离开欧乐村需回记录点。');
    if(c.end(235))return step('找回幽居老者制作的解药',undefined,'请检查伙伴背包。老者不会重复制药，不必再消耗钥匙进宫。');
    if(!c.end(236)){
      if(!c.has('觐见书'))return step('村内调查已完成，缺觐见书，目前没有发放活动',undefined,'不必重做调查。','locked');
      if(!keys.some(n=>c.has(n)))return step('村内调查已完成，缺星宫钥匙，目前没有发放活动',undefined,'先保留觐见书，集齐凭证再找大使。','locked');
      return step('找欧乐大使交觐见书',ambassador,'交书后会登记资格，还需双鱼宫、水瓶宫或白羊宫钥匙才能进迷宫。');
    }
    if(c.floor<51000||c.floor>51108){
      const key=keys.find(n=>c.has(n));
      if(!key)return step('缺星宫钥匙，暂不能进欧乐村',undefined,'双鱼宫、水瓶宫或白羊宫钥匙任选一把。原活动目前没有发放钥匙。','locked');
      return step('解散队伍，找欧乐大使用'+key+'进迷宫',ambassador,'每次进入消耗一把钥匙。三条路都通欧乐村，取得解药前不要回记录点。');
    }
    if(!c.now(228))return step('请欧乐村村长指路',at(51103,13,25,'欧乐村村长'));
    if(!c.now(235))return step('向幽居老者打听解药',elder,'留六个道具空位采药。');
    const i=herbs.findIndex(([name])=>!c.has(name));
    if(i<0)return step('交齐六味药材，请幽居老者制作解药',elder);
    const [herb,bx,by]=herbs[i],j=81+i*3, f=51001+i;
    const [floor,x,y]=c.sideSpots?.slice(j,j+3)??[];
    const who='巫医00'+(i+1);
    return step('找'+who+'取'+herb,floor===f&&x>0&&y>0?at(f,x,y,who):at(f,bx,by,who),
      '巫医会移动，位置有变时重新点前往。不必重新过大使的门。');
  },
}];
