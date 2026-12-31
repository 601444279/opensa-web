import { itemNeed } from './quest_item_need.ts';
import { poruRoute } from './quest_late_region.ts';
import { darkGate } from './quest_late_trans.ts';
import type { Ctx, QuestDef, Where } from './quest.ts';

function at(floor:number,x:number,y:number,who:string):Where { return { floor,x,y,who }; }
function moving(c:Pick<Ctx,'sideSpots'>,i:number,base:Where) {
  const [f,x,y]=c.sideSpots?.slice(i,i+3)??[];
  return f===base.floor && x>0 && y>0 ? at(f,x,y,base.who) : base;
}
function doing(text:string,where:Where,tip?:string) {return {kind:'doing' as const,step:{text,where,tip}};}

// 迷路的小喽啰只收成品。与料理簿一致，三种同档肉任选其一。
const supper=[
  [12700,'山煮蘑菇',[[12122,'晒干的香菇',26],[12118,'有点过期的豆子',26],[12070,'普通的花枝',17],[12206,'好喝的水',34]]],
  [12752,'温泉蛋',[[12050,'普通的蛋',15],[12208,'溪流的水',34]]],
  [12903,'豪华粥',[[12208,'溪流的水',34],[12144,'新米',34],[12212,'品质优良的炭',34],[12064,'深海鱼',17],[1236,'带骨的肉',0]]],
] as const;
function supperStep(has:(id:number)=>boolean) {
  const shops:Record<number,string>={26:'蔬菜店（之２）',17:'超商的鱼店',15:'超商的肉店',34:'玛丽娜丝的米店'};
  for(const [dish,name,parts] of supper){
    if(has(dish))continue;
    const tip='宠物料理「'+name+'」需要'+parts.map(p=>p[1]).join('、')+'各一份。'+
      (dish===12903?'带骨的肉也可换成带骨的气力肉或布洛多斯的肉。保留护身符和四色之魂。':'');
    for(const [id,item,y] of parts){
      if(has(id)||(!y&&(has(1242)||has(2136))))continue;
      if (!y) return doing('去阿布的洞窟打绿龟，取带骨的肉',at(10001,39,3,'阿布的洞窟绿龟'),tip+'原地遇敌，有机会掉落。80级起可单人带不可思议的贝壳找萨村黑乌力，去五十年前波拉岛（35,8）购买。');
      return doing('做'+name+'，先去买'+item,at(2009,27,y,shops[y]),tip);
    }
    return {kind:'doing' as const,step:{text:'打开宠物的料理技能，做一份'+name,tip}};
  }
  return doing('三道料理交给迷路的小喽啰，换令牌',at(7600,64,235,'迷路的小喽啰'),'山煮蘑菇、温泉蛋、豪华粥各一份，放进自己的背包。');
}

// sa80/draw/draw3 逐只收取 1 级幼宠；遇敌范围取自 encount 252、501、615、913、628。
const colors:[number,Where][]=[
  [44,at(10406,16,34,'贝洛宝利')],[23,at(20307,44,74,'加比奥')],
  [88,at(32005,49,3,'朵洛将恩')],[766,at(31203,8,40,'格尔希洛')],
  [252,at(32018,44,13,'布林帖斯')],
];
const painter=at(7513,17,18,'纱美加');
const spirits=['哈鲁','芙雷雅','提欧','西鲁菲雅','美鲁菲','爱鲁菲','所鲁菲','渥鲁菲','米鲁菲','阿西美拉','美丽尼亚','柯雅拉','威鲁'];
const aunt=at(7519,15,15,'好心的大妈');
const grandma=at(7518,15,14,'艾弥婆婆');

const iceWord='坤为地坎为水离为火巽为风';
// ptalk08 的24级事件同时收取五道成品。先在玛丽娜丝做完四道，烤松露的胡椒最后再买。
const tamMenu=[
  [12638,'小面包',[[12147,'大的橡树果',26],[12051,'大的蛋',15],[12211,'燃烧完全的炭',34]]],
  [12876,'草莓酱汁牛排',[[2346,'大的肉',15],[12212,'品质优良的炭',34],[12160,'水分多的草莓',29]]],
  [12556,'健康温青菜',[[12209,'多多的好喝的水',37],[12093,'柯奥产的红萝卜',37],[12125,'加加产的香菇',37],[12225,'柯奥产的白菜',37],[12105,'柯奥产的茄子',37]]],
  [12776,'高级香草茶',[[12200,'水分多的香草',34],[12208,'溪流的水',34],[12212,'品质优良的炭',34]]],
  [12816,'烤松露',[[12204,'有香味的串',34],[12124,'新鲜的香菇',26],[12212,'品质优良的炭',34],[12176,'香味浓厚的胡椒',0]]],
] as const;
function tamMeal(c:Ctx,hint:string) {
  const shops:Record<number,string>={15:'超商的肉店',26:'蔬菜店（之２）',29:'水果店',34:'玛丽娜丝的米店',37:'地方特产品贩卖员'};
  const held=(id:number,name:string)=>c.palaceCount?.(id)??c.ownItems?.count(name)??0;
  for(const [id,name,parts] of tamMenu){
    if(held(id,name))continue;
    if(c.has?.(name)||c.compHas?.(name))return {kind:'doing' as const,step:{text:'从伙伴身上取回'+name+'，放进自己的背包'}};
    const tip='用宠物料理制作'+name+'，需要'+parts.map(p=>p[1]).join('、')+'各一份。'+
      (id===12816?'同配方也会做出烤超上等香菇，不能代替烤松露。建议多买几组，没做出就再试。':'五道菜要一起交，先别吃掉。');
    for(const [mat,item,y] of parts){
      if(held(mat,item))continue;
      if(c.has?.(item)||c.compHas?.(item))return {kind:'doing' as const,step:{text:'从伙伴身上取回'+item+'，准备做'+name,tip}};
      if(y)return doing('做'+name+'，先买'+item,at(2009,27,y,shops[y]),tip);
      const past=c.level>=80&&c.palaceCount?.(2414);
      return doing('做烤松露，先买香味浓厚的胡椒',past?at(5500,35,8,'可怜的特产商人'):at(7409,20,14,'料理商人'),
        tip+(past?'单人带不可思议的贝壳找萨村黑乌力去五十年前波拉岛。':''));
    }
    return {kind:'doing' as const,step:{text:'打开宠物的料理技能，做一份'+name,tip}};
  }
  return {kind:'doing' as const,step:{text:'带齐五道料理，找空地喂塔蜜缇雅',tip:hint+'交齐后等级上限升到26级。'}};
}
const answers:Record<number,string>={2:'塔蜜缇雅',4:'喜欢',6:'默',14:'是',18:'都重要',28:'水',32:'回',34:'受',40:'阿布的水',48:'八个',50:'拉',64:'好',74:iceWord};
const memories:Record<number,Where>={
  10:at(7520,17,16,'好心的大妈家'),20:at(112,5,19,'结婚会场'),36:at(817,145,21,'泪之海海底'),
  66:at(10408,22,4,'迷幻洞窟最底层'),70:at(7600,159,139,'无息之境'),
};

export const PURE_REGION_QUESTS:QuestDef[]=[
  {
    id:'pure213',title:'【瑞尔亚斯】瑞鲁与冰之魂',level:120,
    state(c) {
      const chief=at(7506,17,21,'首长瑞尔纳'),queen=at(7215,45,18,'女王娜丽斯');
      const has=(id:number)=>!!c.palaceCount?.(id);
      if(c.end(233))return {kind:'done',reward:'已将瑞鲁交给娜丽斯，获得巴朵兰恩和一件合成装备。'};
      // 首长发瑞鲁就结 213，女王另收 79 级瑞鲁。队友的宠物不能代交。
      const prince=(c.carriedPets??c.ownPets??c.pets).find(p=>p.petId===215);
      if(c.end(213)&&!prince)return {kind:'done',reward:'首长已赠瑞鲁。带回79级瑞鲁可向女王换巴朵兰恩和一件合成装备。'};
      if(c.level<90||[4,81,112,116,186].some(n=>!c.end(n)))
        return {kind:'locked',step:{text:'需90级并完成成人仪式、伊甸寻根、萨登、尼克斯公主和贝克的愿望'}};
      if(c.end(213)&&prince){
        if(prince.level<79)return doing('让瑞鲁出战练到79级（当前'+prince.level+'级）',at(8000,27,34,'史东尔换气道'),'这里的怪物约70～80级，建议组队保护瑞鲁，也可以自行选地点。交给女王会收走他。');
        if(!c.ownPets?.some(p=>p.petId===215&&p.level>=79))
          return {kind:'doing',step:{text:'先让79级以上的瑞鲁休息，再找娜丽斯。'}};
        return doing('带瑞鲁去参加庆典，找娜丽斯领奖',queen,'交付会收走瑞鲁，换巴朵兰恩和一件合成装备。预留道具和宠物空位。');
      }
      if(!c.now(213))return {kind:'todo',step:{text:'找首长接下送信委托',where:chief,tip:'备好山煮蘑菇、温泉蛋和豪华粥各一份。'}};
      if(c.floor===7523&&!has(22857))return doing('捡起地上的钥匙，再离开民房',at(7523,19,13,'钥匙'),'出口在（15,21），没有钥匙无法出去。');
      if(has(22855))return doing('带冰之结晶、四色之魂和护身符交首长领瑞鲁',chief,'留一个空宠位。');
      if(has(22856))return doing('凭小喽罗的令牌进民房，打倒强盗老大',at(7522,15,15,'强盗老大'),'单人进入瑞尔亚斯（37,20）的民房。');
      if(has(22854))return supperStep(has);
      if(has(22849)){
        const need=['绿','蓝','红','黄'].filter((_,i)=>!has(22850+i));
        // 1155 优先于覆盖全图的 1156，中央区域不会刷出带任务物品的盗贼。
        if(need.length)return doing('带护身符打盗贼团，收集'+need.join('、')+'冰之魂',at(7600,209,22,'盗贼团出没区'),'护身符放在自己的背包里，在（209,22）附近遇敌。');
        return doing('把四种冰之魂交给首长合成',chief);
      }
      if(has(22848))return doing('将伊蕾丝的回信交给首长，领取护身符',chief);
      if(has(22847))return doing('把瑞鲁写的信交给尼克斯王宫的娜丽斯',queen);
      return doing('向首长确认送信委托',chief);
    },
  },
  {
    id:'pure185',title:'【瑞尔亚斯】纱美加的画作',level:110,
    state(c) {
      if(c.end(185))return {kind:'done',reward:'五张人物画作'};
      if(!c.end(81)||!c.end(48))return {kind:'locked',step:{text:'先完成伊甸寻根和首次转生'}};
      if(!c.now(185))return {kind:'todo',step:{text:'向纱美加打听颜料',where:painter}};
      for(const [i,[id,w]] of colors.entries()) {
        if(c.palaceCount?.(21475+i))continue;
        const color='红黄黑白蓝'[i]+'色颜料';
        if((c.ownPets??c.pets).some(p=>p.petId===id&&p.level===1))
          return doing('交1级'+w.who+'换'+color,at(7509,27,47,'迪伊恩'),'背包至少留一格给颜料。交宠前让它休息，保留的同种宠物请先寄存。');
        if(c.carriedPets?.some(p=>p.petId===id&&p.level===1))return {kind:'doing',step:{text:'先让1级'+w.who+'休息，再去调配'+color}};
        if(id===23&&(c.floor<20302||c.floor>20309)){
          if(!c.end(4))return {kind:'doing',step:{text:'先完成成人仪式，再进拉特拉山抓加比奥',requires:'e4'}};
          if(!c.end(40)&&!c.now(40))
            return doing('先找真红接火精灵仪式，取得拉特拉通行资格',at(5106,26,15,'真红（达那村长老房间）'),'保留红色颜料，接到仪式就能单人通过守门人。');
        }
        if(id===88||id===252){
          if(c.level<80)return {kind:'doing',step:{text:'自己进漆黑的洞窟抓'+w.who+'要80级',tip:'也可向其他玩家收一只1级'+w.who+'。'}};
          const gate=darkGate(c);
          if(gate)return {kind:'doing',step:gate};
        }
        if(id===766&&(c.trans??2)<2)return {kind:'doing',step:{text:'白色颜料需要1级格尔希洛，自己捕捉要二转',tip:'也可以向其他玩家收一只1级格尔希洛后交给迪伊恩。'}};
        const tip='建议先在瑞尔亚斯之都（48,52）记录，每次抓到后可回记录点交宠。颜料不能丢到地上。';
        if(id===252)return {kind:'doing',step:{text:'捕捉1级布林帖斯调配蓝色颜料',where:w,
          alternate:c.floor>=32011&&c.floor<=32019?at(32014,51,11,'护士'):undefined,
          tip:'漆黑的洞窟地下18楼全层都能遇到，幼宠少见。满血有成功率就可直接抓，显示0%时可用无伤催眠，或确定不会打死再压血。耐久不足可回地下14楼找护士。'+tip}};
        return doing('捕捉1级'+w.who+'调配'+color,w,tip);
      }
      return doing('交齐五色颜料，请纱美加作画',painter,'先恢复人物原貌，留五个空位。');
    },
  },
  {
    id:'pure187',title:'【瑞尔亚斯】慰灵一族的十三精灵印',level:111,
    state:poruRoute(c=>{
      if(c.end(187)||c.end(188))return {kind:'done',reward:c.end(187)?'妮提希思的健康手环':'年迈的母亲的智慧手环'};
      const talim=moving(c,15,at(500,453,652,'塔莉姆'));
      if(c.end(190))return c.palaceCount?.(21153)
        ? {kind:'doing',step:{text:'把光明精灵印交妮提希思换谢礼',where:at(5546,3,4,'妮提希思'),alternate:at(5545,3,8,'找父亲'),tip:'也可选择交给过去的父亲换5万石币。二选一。'}}
        : {kind:'done',reward:'阻止出海，获得固力摩'};
      if(c.end(189))return doing('到过去的波拉岛找父亲',at(5545,3,8,'父亲'),'留一个宠物空位。');
      if(c.level<111||!c.end(186))return {kind:'locked',step:{text:'111级且完成贝克的愿望'}};
      if(!c.now(187))return {kind:'todo',step:{text:'听妮提希思的请求',where:at(7515,11,9,'妮提希思')}};
      if(!c.now(188))return doing('再听年迈的母亲讲述往事',at(7515,18,18,'年迈的母亲'),'出发前建议备好神木、硬的皮、火焰草各13份，还要带上不可思议的贝壳和路费。');
      if(c.palaceCount?.(21153))return doing('告诉塔莉姆「不要出海」',talim);
      const missing=spirits.findIndex((_,i)=>!c.palaceCount?.(21140+i));
      if(missing>=0&&!c.palaceCount?.(21139)) {
        const left=spirits.filter((_,i)=>!c.palaceCount?.(21140+i)).length;
        const tip='剩下'+left+'枚印需神木、硬的皮、火焰草各'+left+'份。每次只能换一支香火，要往返过去与现在的波拉岛。';
        // 精灵印同名，逐枚按编号查。原料可从在队伙伴背包自动取回，队外伙伴另行提示。
        for(const [id,name] of [[11847,'硬的皮'],[11819,'神木'],[12039,'火焰草']] as const){
          if(c.palaceCount?.(id)||c.has(name))continue;
          if(c.compHas(name))return itemNeed(c,name)!;
          if(id===11847)return doing('在瑞尔亚斯便利商店买硬的皮',at(7509,25,25,'素材屋(牙、皮)'),tip);
          if(id===11819)return doing('在琉璃洞窟9楼打贝洛洛克取神木',at(21009,28,4,'贝洛洛克出没处'),tip+'也可到卡鲁它那庄园平房2（4036，7,3）或瑞尔亚斯庄园素材贩售店（7535，4,5），每份花10万石币和30个人声望购买。');
          return doing('在深红洞窟地下8楼打拉奇鲁哥取火焰草',at(30008,79,76,'拉奇鲁哥出没处'),tip+'在入口附近遇敌，掉落较少。');
        }
        const herbs=c.palaceCount?.(12039)??0;
        const alternate=herbs>0&&herbs<left&&!c.compHas('火焰草')?at(30008,79,76,'继续采火焰草'):undefined;
        return {kind:'doing',step:{text:c.now(189)?'找塔莉姆换慰灵香火':'去过去的波拉岛找塔莉姆',where:talim,
          alternate,tip:alternate?tip+'已带'+herbs+'株火焰草。也可先在深红洞窟地下8楼打拉奇鲁哥，凑齐再走。':tip}};
      }
      const tablet=moving(c,72,at(5540,453,650,'慰灵碑'));
      if(missing<0)return {kind:'doing',step:{
        text:'三选一：在慰灵碑前说「光明的精灵请赐给我力量」合成光明印，或回民房换手环',
        where:tablet,
        // 只带至两人之间的空地。不得自动调查任一收印人，交出十三印会锁定结局。
        alternate:at(7515,14,14,'回民房选手环'),
        tip:'合成或交出十三印后不能改选。合成光明印后带不可思议的贝壳回过去，可救全家、领固力摩。要手环则在民房亲自交印，找妮提希思（11,9）换健康手环，或找年迈的母亲（18,18）换智慧手环。',
      }};
      return doing('在慰灵碑前说「'+spirits[missing]+'的精灵请赐给我力量」',tablet,'每次祈福后位置都会改变。');
    }),
  },
  {
    id:'pure191',title:'【瑞尔亚斯】救治塔蜜缇雅',level:111,
    state(c) {
      if(c.now(221)||c.end(222))return {kind:'done',reward:'塔蜜缇雅和项链'};
      if(c.end(220)&&(c.trans??0)<4)return {kind:'locked',step:{text:'四转后向大妈领取塔蜜缇雅和项链'}};
      if(c.end(220))return doing('重新进民房向大妈领塔蜜缇雅',at(7520,17,16,'好心的大妈'),'留一个宠物空位和一个道具空位。');
      if(c.level<81||![186,69,70].every(n=>c.end(n)))return {kind:'locked',step:{text:'81级，完成贝克的愿望和精灵王任务69、70'}};
      if(!c.now(191)&&!c.end(191))return {kind:'todo',step:{text:'找好心的大妈打听受冻的女孩',where:aunt}};
      if(c.palaceCount?.(21577))return doing('趁花还开着，立刻交给大妈',aunt);
      if([21573,21574,21575,21576].some(id=>c.palaceCount?.(id)))return doing('带花盆回大妈身边，等开花就交',aunt,'全程约两小时，保持在线。重登会重新计算当前阶段，开花后只有一分钟可交。');
      if(c.palaceCount?.(21578))return {kind:'doing',step:{text:'先丢弃标注「枯萎」的培植花盆',tip:'只丢枯萎的花盆，艾弥婆婆才会补发洁素冰晶。'}};
      if(!c.palaceCount?.(21636))return doing('向艾弥婆婆领取洁素冰晶',grandma);
      if(!c.palaceCount?.(21579))return doing('带冰晶打翼龙，取得谜之榖物',at(7600,160,140,'翼龙出没处'),'在无息之境（158,132）到（183,164）范围遇敌。');
      return doing('交冰晶和谜之榖物换花盆',grandma);
    },
  },
  {
    id:'pure193',title:'【瑞尔亚斯】塔蜜缇雅与流冰回廊',level:111,
    state(c) {
      if(c.end(222))return {kind:'done',reward:'罗多克雷骑乘技巧学习书'};
      if(!c.now(221)||![69,70,191,220].every(n=>c.end(n)))return {kind:'locked',step:{text:'先救治塔蜜缇雅，领取宠物和项链'}};
      if(c.level<91)return {kind:'locked',step:{text:'人物升到91级才能通过冰龙试炼'}};
      if(!c.end(221)) {
        const pet=(c.carriedPets??c.pets).find(p=>p.petId===1216);
        const necklaceMissing=c.palaceCount?.(21581)===0;
        const hint=necklaceMissing?'用愿藏祖母给的项链放出塔蜜缇雅，对她说「你好」补领专属项链，再与她交谈，最后点她捡回。'
          :'让她休息，再对她使用项链。面对她说「你好」，答完后点她捡回，继续练级。';
        // 放到地上时会从宠物栏消失，问题卷本身不记题号。保留答题提示，避免让玩家提前捡回。
        if(!pet&&c.palaceCount?.(21580)){
          const answer=c.tamLimit&&answers[c.tamLimit];
          return {kind:'doing',step:{text:answer?'面对塔蜜缇雅说「'+answer+'」':'对照宠物等级回答塔蜜缇雅的问题',
            tip:answer?'问题卷消失后，点她捡回。':Object.entries(answers).map(([n,a])=>n+'级「'+a+'」').join('，')}};
        }
        if(!pet)return {kind:'doing',step:{text:'带上塔蜜缇雅，已放出就面对她说话',tip:'她在地上时先对话再捡回。练到78级后与她交谈，记住入口咒语。'}};
        // king/event69_7 的同名项链也能放出她，ptalk08 的首个事件会补发专属项链。
        if(necklaceMissing&&!c.palaceCount?.(19624))
          return doing('项链遗失，先找愿藏的祖母领另一条',at(2000,49,47,'愿藏的祖母'),hint);
        const lv=pet.level;
        const target=c.tamLimit||(lv!==1&&lv%2?lv+1:lv);
        if(target>lv){
          const spot=target<=20?at(8112,42,7,'冰封通道入口'):target<=36?at(817,145,21,'泪之海海底入口'):at(7600,159,139,'无息之境');
          const sea=spot.floor===817?'下海前建议在加鲁卡（100,1018）找老渔民领鱼鳃草吃下。':'';
          return doing('将塔蜜缇雅练到'+target+'级再与她交谈',spot,'可组队在'+spot.who+'练宠，也可自行选地点。'+sea+hint);
        }
        if(lv===20&&(c.floor<110||c.floor>116)) {
          const index=[1012,2012,3012,4012].findIndex(f=>c.floor===f||c.floor===f-12);
          const village=index<0?0:index;
          if(!c.palaceCount?.(2521+village))
            return doing('向门票贩卖员领聊天室门票',at(1012+1000*village,18,16,'门票贩卖员'),'领票后解散队伍，找向导进入聊天室，再去结婚会场。');
        }
        if(lv===24)return tamMeal(c,hint);
        const where=memories[lv];
        if(lv===42&&!c.palaceCount?.(2400))
          return doing('找阿布之泉的卖水人买阿布的水',at(10007,38,24,'阿布之泉的卖水人'),'面对卖水人说「给我力量吧神圣之水啊发出耀眼的光芒吧」。');
        const answer=answers[lv];
        const text=lv===78?'用项链放出塔蜜缇雅，向她问入口咒语'
          :lv===42?'带一份阿布的水，与塔蜜缇雅交谈'
          :where?'到'+where.who+'与塔蜜缇雅交谈'
          :answer?'与塔蜜缇雅交谈，拿到问题卷答「'+answer+'」'
          :'与塔蜜缇雅交谈，继续升级';
        return {kind:'doing',step:{text,where,tip:hint}};
      }
      if(c.floor===79)return doing('找艾斯卓恩领取骑乘技巧学习书',at(79,13,8,'艾斯卓恩'));
      if(c.floor===78)return doing('挑战冰龙艾斯卓恩',at(78,13,8,'艾斯卓恩'));
      if(c.floor>=80&&c.floor<=99)return doing('穿过流冰回廊，打赢古斯特',at(99,23,4,'古斯特'));
      return doing('在回廊入口喊「'+iceWord+'」',at(7600,165,149,'流冰回廊入口'));
    },
  },
];
