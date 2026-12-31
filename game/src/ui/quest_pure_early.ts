import type { Ctx, QState, QuestDef } from './quest.ts';
import { shellNeed, unequipForDelivery } from './quest_item_need.ts';

const at = (floor:number, x:number, y:number, who:string) => ({floor,x,y,who});
const step = (text:string, where?:ReturnType<typeof at>, tip?:string, kind:QState['kind']='doing'): QState =>
  ({kind,step:{text,where,tip}});
const locked = (text:string):QState => ({kind:'locked',step:{text}});
function spot(c:Ctx, i:number, fallback:ReturnType<typeof at>) {
  const [f,x,y] = c.sideSpots?.slice(i,i+3) ?? [];
  return f > 0 && x >= 0 && y >= 0 ? at(f,x,y,fallback.who) : fallback;
}

// 纯净服 sa60/hidao2、sa80/penance 和 rearas_7506_17_20。186 号不是旧版的搜捕任务。
function beke(c:Ctx):QState {
  if (c.end(186)) return {kind:'done',reward:'精炼宠技学习书，开启瑞尔亚斯后续委托'};
  if (c.level < 80 || [4,81,126,133].some(n=>!c.end(n)))
    return locked('需80级，完成成人仪式、伊甸寻根、海贼王的考验和宝箱任务（4、81、126、133号）');
  const count = (id:number) => c.palaceCount?.(id) ?? 0;
  const npc = at(8007,7,12,'贝克');
  const needShell = c.floor === 8007 ? null : shellNeed(c);
  const seaTip=c.floor===8007?'':'下海前在加鲁卡（100,1018）找老渔民领鱼鳃草，使用后可在水中呼吸一小时。';
  if (count(1719)) return needShell ?? step('先用宠技钥匙，自选宠技罐头',at(8007,3,13,'宝箱'),seaTip);
  if (count(1718)) return (c.trans ?? 0)<4 ? locked('四转可开海贼王兜宝箱，贝克不接受带钥匙的角色')
    : needShell ?? step('先用装备钥匙，自选海贼王兜净化能力',at(8007,8,9,'宝箱'),seaTip);
  if (count(21631)) return count(21600) ? step('先寄存身上的精炼宠技学习书，再交惩戒令')
    : needShell ?? step('把惩戒令交给沉船的贝克，领取精炼宠技学习书',npc,'留一个空位，回沉船需要不可思议的贝壳。'+seaTip);
  if (count(21628)) return step('研究书第二章交给首长，换取惩戒令',at(7506,17,21,'首长瑞尔纳'));
  const inVillage=c.floor===1000 || c.floor===1009;
  const supplies=(required:number)=>{
    // 沉船有料可先加工。缺料回村时按剩余漩涡核算，不能只报一次加工的用量。
    for(const [id,name,y,who] of [[12006,'漂亮的水晶',26,'宠装素材(素材与水晶)'],[12016,'光辉的砂',37,'素材屋(属性)']] as const){
      const held=count(id);
      if(held>=required || (!inVillage && held>0)) continue;
      if(c.count(name)>held||c.compHas(name)) return step('先从伙伴取回'+name+'，放进主角背包');
      return step('到萨姆吉尔便利商店买'+name+'，至少还需'+(required-held)+'份',at(1009,27,y,who),
        '水晶（27,26）3500、砂（27,37）455石币，各用一份。加工会失败，建议各备20份。堆叠后留七格，粉用完找贝克重领。',
        c.now(186)?'doing':'todo');
    }
  };
  if (!c.now(186)) {
    if (count(21269)) return step('先寄存恒冰之枪 4，贝克检查背包里是否有这把枪');
    if (c.palaceCount && inVillage && count(21634)<5) {
      const missing=supplies(5-count(21634));if(missing)return missing;
    }
    return needShell ?? step('向沉船的贝克领7份炼金粉末',npc,'留7个空格。准备会加工的宠物，多备光辉的砂、漂亮的水晶。'+seaTip,'todo');
  }
  // 从南往北依次通过，63 列是动画，实际对话点在 62 列。
  const gates = [51,47,43,39,35].filter(y=>c.floor!==8113 || c.x<40 || c.y>=y);
  if (!gates.length) return step('调查深海通道入口旁的无名物件，拿研究书第二章',spot(c,75,at(8113,64,9,'研究书第二章')));
  const n=count(21634);
  if (n<gates.length) {
    if (!count(21629)) return needShell ?? step('找贝克重新领取炼金粉末',npc,'先取消旧委托，再对话重接。已经合成的首饰保留，留7个空格。'+seaTip);
    return supplies(gates.length-n) ?? step('宠物加工欧拓首饰 '+n+'/'+gates.length,undefined,
      '每次各选炼金粉末、光辉的砂、漂亮的水晶一份。合成可能失败，多备材料。首饰分开放，备齐再出发。');
  }
  return step('交一件欧拓首饰通过深海漩涡，还剩'+gates.length+'道',at(8113,62,gates[0],'深海漩涡'),
    '朝北对话。每道收一件首饰，过完五道再调查上方的无名物件。');
}

// sa80/smelt：先取研究书第五章再拿家书，才能同时领任务宠。
function smelt(c:Ctx):QState {
  if(c.end(223)) return {kind:'done',reward:'强化宠技学习书'};
  if(c.level<80||!c.end(4)||!c.end(81)||!c.end(186)) return locked('需80级，完成成人仪式、伊甸寻根和贝克的愿望（186号）');
  const has=(id:number)=>!!c.palaceCount?.(id);
  const professor=at(7511,19,8,'研究者梅屋。塔夫');
  const wife=at(7521,15,16,'可娜丝');
  if(c.end(196)&&c.end(197)) return has(21633)?step('交研究书第五章，领取强化宠技学习书',professor):step('向可娜丝补领研究书第五章',wife);
  if(!c.now(223)) return step('找塔夫接取寻回研究书第五章的委托',professor,'先在瑞尔亚斯之都（48,52）记录，离开黄泉后可直接回城。','todo');
  if(has(21635)&&has(21630)) return step('把家书交给可娜丝',wife,'有第五章再交家书能多领一只任务宠。留一个空宠位。黄泉没有步行出口，回记录点后继续带路。');
  if(c.floor===8121) return step('向祭司的弟子出示结界绳',at(8121,20,32,'祭司的弟子'));
  if(!has(21630)||![8122,8123].includes(c.floor)) return {kind:'doing',step:{
    text:'夜里找祭司爱津，拿结界绳进黄泉',where:at(7500,47,49,'祭司爱津'),
    alternate:at(7500,48,52,'记录点位置'),
    tip:'黄泉需回记录点离开。想改回城位置，可先去旁边（48,52）手动与储存点对话。白天祭司只闲聊，可点右上角时钟选夜晚后再对话，同服玩家一起生效。',
  }};
  if(!has(21633)&&!c.end(196)) {
    if(c.floor===8123 && c.y>50) return c.x<48 ? step('打败鬼王，找回研究书第五章',at(8123,24,70,'鬼王'))
      : step('捡起鬼王掉落的研究书第五章',spot(c,63,at(8123,75,72,'鬼王掉落的物品')));
    return step('经黄泉通道去打鬼王',at(8123,24,70,'鬼王'),'先打鬼王取书，再救亚曼塔。');
  }
  const thief=spot(c,60,at(8123,14,8,'窃贼亚曼塔'));
  if(c.floor===8123 && c.y<25 && Math.abs(c.x-thief.x)<10) return step('找亚曼塔取家书',thief);
  if(!has(21632)) return step('打黄泉小鬼，取鬼卒掉落的钥匙',at(8122,23,67,'黄泉小鬼出没区'),'带着结界绳和钥匙找对应牢房的黄泉大鬼。');
  const gate=thief.x<25?[12,9]:thief.x<50?[34,11]:thief.x<80?[68,9]:[82,10];
  return step('带钥匙打黄泉大鬼，进亚曼塔所在的牢房',at(8122,gate[0],gate[1],'黄泉大鬼'));
}

// sa80/pursuit：三职业的搜捕令同名不同编号。传送格按每人背包判定，不随队长通行。
function pursuit(c:Ctx):QState {
  if(c.end(198)) return {kind:'done',reward:'凿孔、精炼宠技学习书和牙鉴定学习书，六转解锁集市查货'};
  if(c.level<80||[4,81,186,196,197].some(n=>!c.end(n)))
    return locked('需80级，完成成人仪式、伊甸寻根、贝克的愿望和亚曼塔的家书');
  const has=(id:number)=>!!c.palaceCount?.(id);
  if(has(21638)) return step('交研究书第三章，向杉卓领三本学习书',at(7511,24,9,'研究者杉卓'),'至少留三个空格。');
  if(!c.prof) return locked('先就职，搜捕令按职业发放');
  const captain=at(7508,39,28,'守卫队队长涅齐');
  if(!c.now(198)||!has(21638+c.prof)) return step('去议会厅找涅齐领取本职业搜捕令',captain,
    '白狼勇士、暗灵法师、追猎者各领一张，通行前集中到同一个人身上。',c.now(198)?'doing':'todo');
  const missing=['白狼勇士','暗灵法师','追猎者'].filter((_,i)=>!has(21639+i));
  if(missing.length) return step('请'+missing.join('、')+'队员分别找涅齐领令，再把搜捕令交给主角',
    c.floor===captain.floor&&Math.max(Math.abs(c.x-captain.x),Math.abs(c.y-captain.y))<=1 ? undefined : captain,
    '涅齐只给对话者本职业的搜捕令。其他两人也要完成贝克和家书任务。三种搜捕令同名，从队伍背包取回后再进洞。');
  if(!has(21637)) return step('带三种搜捕令，进沉睡洞窟内室取足迹',at(8119,48,52,'窃贼贝特汉'),
    '独自进洞，东、北、南三门各查一种搜捕令。西侧机关（16,36）通向内室。');
  const target=spot(c,66,at(8120,46,48,'窃贼贝特汉'));
  return step('追上贝特汉，取研究书第三章（'+(has(21643)?2:has(21642)?1:0)+'/3）',target,
    '每次对话后他会换位置。其他人先追到时，按新的位置继续前往。');
}

// 321/frog_talk、xueni 和 eden3/princess/tori。送水用 181，205 保留给旧档补签。勾玉的结束位 208、209 不代表已交发卡和蜕变物。
function frog(c:Ctx):QState {
  if(c.end(183)) return {kind:'done',reward:'青蛙王子的随从一只'};
  const has=(id:number)=>!!c.palaceCount?.(id);
  const prince=at(32018,48,44,'青蛙王子');
  const angel=at(32021,30,28,'雪妮');
  const nurse=at(7215,24,5,'奶妈多莉');
  if((c.floor<32001||c.floor>32021)&&(c.level<80||[39,40,42,46].some(n=>!c.end(n))))
    return locked('进漆黑洞窟需80级，完成本转四精灵任务');
  if(!c.end(181)){
    if(!has(18560)&&(c.now(181)||c.floor!==32018)) return step('先去波拉岛泰坦洞穴买一壶水',at(5541,13,7,'水贩'),
      '50石币。提前备好水，去漆黑洞窟地下18楼接到委托后可直接交付。',c.now(181)?'doing':'todo');
    return c.now(181)?step('把波拉岛的水交给青蛙王子',prince):
      step('去漆黑洞窟地下18楼找青蛙王子接委托',prince,'有水也要先接取，再对话交水。','todo');
  }
  if(!c.now(183)) return step('找雪妮接取帮王子变成人的委托',angel,'地下20楼打赢帖拉所伊朵，雪妮在精灵王旁边。');
  // 蜕变物同名，任意顺序都可以领取，每份由不同的王子保管。
  const gifts=[
    at(30011,44,4,'青蛙王子（深红地下5楼）'), at(21009,34,33,'青蛙王子（琉璃9楼）'),
    at(21213,54,26,'青蛙王子（碧青地下13楼）'), at(11213,35,22,'青蛙王子（玄黄地下13楼）'),
  ];
  const missing=gifts.filter((_,i)=>!has([22524,22525,22523,22522][i]));
  if(missing.length) return step('向'+missing[0].who+'领蜕变物（'+(4-missing.length)+'/4）',missing[0],
    '四件同名，各洞窟领一次，顺序不限。');
  if(has(22529)) return step('交给雪妮四件蜕变物和眼泪，领王子的随从',angel,'留一个空宠位。');
  if(c.now(124)&&c.level>=90&&[4,81,112].every(n=>c.end(n)))
    return step(c.now(116)?'先找多莉领公主伊蕾丝，留一个宠物空位':'先和多莉谈公主出行，再对话领公主伊蕾丝',nurse);
  // 第一次交发卡后进行位 184 一直保留。丢失眼泪时多莉会重新给画像，须再取一次发卡。
  if(c.now(184)&&!c.end(182)) return step('再与多莉对话，领取公主的眼泪',nurse);
  if(has(22528)) return step(has(22526)?'将画像和发卡交还多莉':'先找多莉补拿画像，再交还画像和发卡',nurse);
  if(has(22527)&&has(22526)) return step('带假钻石打败恶霸，取回发卡',at(1200,36,27,'恶霸'),'恶霸300级，建议组队挑战。');
  if(has(22526)) return step('带画像找柯尔克村长夫人，领取假钻石',at(1206,27,15,'村长夫人'));
  if(c.end(182)) return step('眼泪遗失，找多莉重新拿画像，再取发卡',nurse);
  return step('找尼克斯王宫的多莉拿公主画像',nurse,'若正在护送小公主，先处理多莉当前的王子委托。');
}

// sa70/brother。两组敌人分别检查包裹和头饰，交付只收足迹。白狼试炼沿用 145。
function brother(c:Ctx):QState {
  if(c.end(148)) return {kind:'done',reward:'救援宠技罐头'};
  if(c.level<30||!c.end(4)) return locked('需30级并完成成人仪式');
  const has=(id:number)=>!!c.palaceCount?.(id);
  const vincent=at(5000,49,40,'文森');
  if(!c.now(148)) {
    if(c.now(145)&&[1986,1987,1988].some(has)) return step('找文森重新登记委托，已有物品可继续用',vincent,'留一个空格，接取后再按现有物品继续。');
    return step('找福尔德村的文森，领取旅行包裹',vincent,'留出三个道具空格，通关处每次收费300石币。','todo');
  }
  if(has(1988)) return step('把恶霸逃走的足迹交给文森',vincent,'留一个空格，领取救援宠技罐头。');
  if(has(1987)) return step('带恶霸的头饰，在奇努伊海底通路遇敌打老大',at(31401,90,27,'恶霸老大出没区'),'头饰放在背包里。拿到恶霸逃走的足迹就可以回村交付。');
  if(has(1986)) return step('带旅行包裹，在吉鲁海底通路遇敌打老二、老三',at(31301,10,16,'恶霸老二、老三出没区'),'拿到恶霸的头饰后，再去另一条海底通路找老大。');
  return step('找文森补领旅行包裹',vincent);
}

// sa60/desert、snake、gift、mouse。旅途中必须带上触发遭遇的物品。
function desert(c:Ctx):QState {
  if(c.end(137))return {kind:'done',reward:'卡坦的旋风'};
  if(c.level<30||!c.end(4))return locked('需30级，完成成人仪式');
  const giver=at(1400,98,104,'塔可登');
  if(!c.now(137))return step('找卡坦村的塔可登领假的货物',giver,'留两个空格。','todo');
  if(c.has('盗贼的悔过书'))return step('交回盗贼的悔过书和假的货物',giver);
  if(!c.has('假的货物'))return step('找塔可登补领假的货物',giver);
  return step('带假的货物遇敌，打沙漠之鹰盗贼取悔过书',at(100,255,182,'沙漠之鹰盗贼出没区'),'在（245,174）至（277,196）之间遇敌，拿到盗贼的悔过书后回村。');
}

function scales(c:Ctx):QState {
  if(c.end(138))return {kind:'done',reward:'四种蛇鳞换蛇之铠，单种换饰品，二选一'};
  if(c.level<30||!c.end(4))return locked('需30级，完成成人仪式');
  const giver=at(3300,68,57,'莫西克');
  if(!c.now(138))return step('找莫西克领取唤蛇之石',giver,'留五个空格。交一片就会结束任务，想拿蛇之铠请收齐再交。','todo');
  const floors:[string,number,number][]=[['地',30,31],['水',20,21],['火',21,18],['风',20,20]];
  const missing=floors.filter(([e])=>!c.has(e+'蛇之鳞'));
  if(!missing.length)return step('四种蛇鳞交给莫西克，换蛇之铠',giver);
  if(!c.has('唤蛇之石'))return step(missing.length===4?'找莫西克补领唤蛇之石':'先寄存已有的蛇鳞，再找莫西克补石',giver,'带着蛇鳞对话会优先收取单片，结束任务。补领后记得取回蛇鳞。');
  const [e,x,y]=missing[0],n=floors.indexOf(missing[0])+1;
  return step('龙的巢穴'+n+'楼遇敌取'+e+'蛇之鳞（'+(4-missing.length)+'/4）',at(20800+n,x,y,e+'蛇出没区'),'带着唤蛇之石。四种齐全才换蛇之铠，提前交单片只能换饰品，任务也会结束。');
}

function lovers(c:Ctx):QState {
  const girl=at(1100,78,55,'伊芙丽'),boy=at(1400,95,81,'多吉尔');
  if(c.end(139))return {kind:'done',reward:'结婚蛋糕。可重做，旧档没收到蛋糕也可重接。',step:{
    text:'找伊芙丽或多吉尔重接，确认婚礼邀请后再对话领信',where:c.floor===1400?boy:girl,
    tip:'确认婚礼邀请会清除本次完成记录，再次送完两封信可领结婚蛋糕。'}};
  if(c.has('给多吉尔的信')){
    if(c.has('爱情御饭团'))return step('把信和爱情御饭团交给卡坦村的多吉尔',boy);
    const tip='用好吃的米、井户水、美丽的海藻各一份料理。失败可再买材料重试。';
    if(!c.has('好吃的米')||!c.has('井户水'))return step('买好吃的米和井户水，准备爱情御饭团',at(2009,27,34,'玛丽娜丝的米店'),tip);
    if(!c.has('美丽的海藻'))return step('买美丽的海藻，准备爱情御饭团',at(2009,27,17,'超商的鱼店'),tip);
    return step('宠物料理爱情御饭团，带信交给多吉尔',boy,tip);
  }
  if(c.has('给伊芙丽的信')){
    if(c.has('合成戒指 1'))return unequipForDelivery(c,['合成戒指 1']) || step('把信和合成戒指 1 交给柯奥村的伊芙丽',girl);
    const tip='用黏黏的黏土、土色的贝壳、小鱼的鳞各一份加工。失败可再买材料重试。';
    if(!c.has('黏黏的黏土'))return step('买黏黏的黏土，准备合成戒指 1',at(1009,27,24,'素材屋(牙、皮)'),tip);
    if(!c.has('土色的贝壳')||!c.has('小鱼的鳞'))return step('买土色的贝壳和小鱼的鳞',at(1009,27,28,'素材屋(贝、鳞)'),tip);
    return step('宠物加工合成戒指 1，带信交给伊芙丽',girl,tip);
  }
  if(c.now(139))return step('回信遗失，找伊芙丽取消后重新接取',girl,'确认取消后再对话领信。');
  if(c.floor===1400)return step('找卡坦村的多吉尔领信',boy,'送信时一起带上合成戒指 1，回程带回信和爱情御饭团。也可以从柯奥村的伊芙丽开始。','todo');
  return step('找柯奥村的伊芙丽领信',girl,'送信时一起带上爱情御饭团，回程带回信和合成戒指 1。也可以从卡坦村的多吉尔开始。','todo');
}

function mouse(c:Ctx):QState {
  if(c.end(140))return {kind:'done',reward:'随机一只珍珠手环'};
  const giver=at(3000,63,101,'帕尔多');
  if(!c.now(140))return step('找加加村帕尔多领取老鼠爱吃的大福',giver,'带上不可思议的贝壳。','todo');
  if(c.has('老鼠的牙')){
    if(c.has('老鼠的骨'))return step('把老鼠的牙和骨交给帕尔多',giver);
    return step('带老鼠的牙，在村长家遇敌打贪吃的老鼠',at(3006,14,13,'贪吃的老鼠出没区'),'战斗里显示为吉比，拿到老鼠的骨后回村交任务。');
  }
  if(!c.has('老鼠爱吃的大福'))return step('找帕尔多补领大福',giver);
  return shellNeed(c)??step('与偷吃的老鼠对话，直到拿到老鼠的牙',at(3000,119,93,'偷吃的老鼠'),'第一次只吃掉一半，同一处再对话一次。');
}

// eden3/gan，实际依次检查四本指南、三只任务宠和借据。服务器没有永久完成位。
function gan(c:Ctx):QState {
  const giver=at(3000,94,60,'霍奇斯'),well=at(3016,31,49,'庄董');
  const rest=c.ownPets??c.pets.filter(p=>!p.holder),carried=c.carriedPets??rest;
  const turnIn=(id:number,name:string)=>{
    const pet=rest.find(p=>p.petId===id);
    if(pet){
      const fresh=pet.level===79&&!pet.trans&&(!pet.shown||pet.shown===pet.name);
      if(!fresh||carried.filter(p=>p.petId===id).length>1)return step(
        '请先寄存要保留的'+name+'，庄董会收走一只',undefined,
        '只带一只刚捕获的79级休息宠再前往。确认交付后不能取回。',c.has('加加村旅游指南')?'doing':'todo');
      return step('交给庄董会收走'+name+'，珍贵宠先寄存',well,'只带要交的休息宠，确认后不能取回。');
    }
    if(carried.some(p=>p.petId===id))return step('把要交的'+name+'设为休息，珍贵宠先寄存',undefined,'庄董会收走这只宠物，请先取消骑乘、出战或邮件状态。');
    return null;
  };
  if(c.level<30||!c.end(4))return locked('需30级，完成成人仪式，井下委托需抓79级宠物');
  if(c.has('手电筒')&&!c.has('加加村旅游指南'))return step('带手电筒进加加村水井找庄董',well);
  // 捕捉成功时已经消耗海底指南、牙或收据。按庄董实际检查顺序判断交宠。
  if(!c.has('借据')&&!c.has('讦谯龙写的信')){
    const pay=turnIn(953,'雷诛')??turnIn(961,'艾蜜')??(!c.has('加加村旅游指南')?turnIn(962,'讦谯龙'):null);
    if(pay)return pay;
  }
  if(c.has('借据')){
    if(c.has('讦谯龙写的信'))return step(c.gold<20000?'找庄董换收据，还差'+(20000-c.gold)+'石币':'带信、借据和2万石币找庄董换收据',
      well,'交信和借据时扣除2万石币。航班和通关费另算，到达后余额不足可先取钱。');
    return step('带借据打讦谯龙，取得它写的信',at(300,250,130,'讦谯龙出没区'),'此时还不能捕捉。拿到信后回水井找庄董，路费之外另备2万石币。');
  }
  if(c.has('讦谯龙写的信'))return step('先寄存讦谯龙写的信，再重新取得借据',undefined,'找霍奇斯重新领手电筒，拿到借据后再取回信。');
  if(c.has('收据'))return step('带收据捕捉79级讦谯龙',at(300,250,130,'讦谯龙出没区'),'这次要捕捉，回来交宠领酒。');
  if(c.has('布伊比的牙'))return step('带布伊比的牙，到山寨4楼捕捉79级雷诛',at(31704,19,25,'雷诛出没区'),'在4楼原地遇敌。');
  const underwater=c.has('柯奥海底隧道通行指南');
  if(c.has('玛丽娜丝庄园旅游指南')&&underwater)return step('去玛丽娜丝渔村捕捉79级艾蜜',at(2000,72,34,'艾蜜出没区'),'渔村指南触发遇敌，海底指南用于捕捉，两本都要保留。');
  if(underwater)return step('去柯奥海底隧道2层打艾蜜，取渔村指南',at(10202,18,36,'艾蜜出没区'),'保留这本海底指南，后面捕捉还要用。');
  if(c.has('乌鲁力村旅游指南'))return step('进乌鲁力村屋内打艾蜜，取海底指南',at(3304,12,15,'艾蜜出没区'));
  if(c.has('加加村旅游指南'))return step('在加加村打艾蜜，取乌鲁力村旅游指南',at(3000,93,63,'艾蜜出没区'),'前面三处打倒即可，最后在玛丽娜丝渔村捕捉。');
  return step('找加加村的霍奇斯领手电筒',giver,'要抓三只79级宠物，路费之外另备2万石币，预留四个道具格和一个宠物位。','todo');
}

export const PURE_EARLY_QUESTS: QuestDef[] = [
  {id:'pureGan',title:'【加鲁卡】加加村的水井与庄董的同伴',level:80,state:gan},
  {id:'pure137',title:'【萨伊那斯】塔可登与沙漠之鹰（137 号）',level:60,state:desert},
  {id:'pure138',title:'【加鲁卡】莫西克的四种蛇鳞（138 号）',level:50,state:scales},
  {id:'pure139',title:'【萨伊那斯】伊芙丽与多吉尔的信（139 号）',level:20,state:lovers},
  {id:'pure140',title:'【加鲁卡】偷吃的老鼠（140 号）',level:50,state:mouse},
  {id:'pureBrother',title:'【吉鲁岛】文森与恶霸三兄弟',level:80,state:brother},
  {id:'pure186',title:'【瑞尔亚斯】贝克的愿望（186 号）',level:80,state:beke},
  {id:'pure195',title:'【瑞尔亚斯】研究书第五章与家书（195～197 号）',level:80,state:smelt},
  {id:'pure198',title:'【瑞尔亚斯】追捕贝特汉（198 号）',level:80,state:pursuit},
  {id:'pure205',title:'【漆黑洞窟】青蛙王子与雪妮',level:130,state:frog},
];
