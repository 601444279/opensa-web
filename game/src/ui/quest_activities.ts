import { menu, banquetShop, foodNames, meats } from './banquet.ts';
import data from '../data/quest_activities.json' with { type: 'json' };
import { heroStep, liveSpot } from './quest_late_region.ts';
import { orderZones } from './pet_orders.ts';
import { shellNeed } from './quest_item_need.ts';
import type { Ctx, QuestDef, QState, Where } from './quest.ts';

const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });
const step = (text: string, where?: Where, tip?: string, kind: QState['kind'] = 'doing'): QState =>
  ({ kind, step: { text, where, tip } });
const locked = (text: string) => step(text, undefined, undefined, 'locked');
const adult = () => locked('先完成成人仪式（4 号）');
const missing = (c: Ctx, names: string[]) => names.filter(name => !c.has(name));
// 地系信物有时限。玛丽娜丝村配齐其余食材，胡椒留到最后。
const angelMenu = [
  [12907,'镜年糕',[[12145,'柯奥产的米',37],[12213,'加加产的高级炭',37],[12217,'萨姆吉尔产的橘子',37],[12089,'卡鲁它那产海藻',37]]],
  [12640,'大饭团',[[12143,'好吃的米',34],[12207,'井户水',34],[12179,'粗盐',34],[12087,'美丽的海藻',17]]],
  [12822,'草莓大福',[[12119,'大粒的豆子',26],[12158,'野草莓',29],[12143,'好吃的米',34],[12183,'细砂糖',34]]],
  [12748,'特制沙拉',[[12128,'粗的芦笋',23],[12108,'水分多的包心菜',23],[12188,'香味浓厚的油',34],[12180,'美丽的盐',34],[12176,'香味浓厚的胡椒',0]]],
] as const;
function angelMeal(c:Ctx, start:Where) {
  const held = (id:number,name:string) => c.palaceCount ? c.palaceCount(id)>0 : (c.ownItems??c).has(name);
  const shop = {17:'超商的鱼店',23:'蔬果店（之１）',26:'蔬菜店（之２）',29:'水果店',34:'玛丽娜丝的米店',37:'地方特产品贩卖员'};
  for (const [dish,name,parts] of angelMenu) {
    if (held(dish,name)) continue;
    if (c.has(name)||c.compHas?.(name)) return step('从伙伴身上取回'+name+'，放进自己的背包');
    const tip = '宠物料理「'+name+'」用'+parts.map(p=>p[1]).join('、')+'各一份。可能做出别的菜，建议多备几份原料，成品留着一起交。';
    for (const [id,item,y] of parts) {
      if (held(id,item)) continue;
      if (c.has(item)||c.compHas?.(item)) return step('从伙伴身上取回'+item+'，准备做'+name,undefined,tip);
      if (id===12176) {
        const past = c.level>=80 && held(2414,'不可思议的贝壳') && !c.inParty;
        return step('做特制沙拉，先买'+item,past?at(5500,35,8,'可怜的特产商人'):at(7409,20,14,'料理商人'),
          tip+'去五十年前波拉岛需80级，单人带不可思议的贝壳找萨村黑乌力。也可到风城料理店购买。');
      }
      return step('做'+name+'，先买'+item,at(2009,27,y,shop[y]),tip);
    }
    return step('打开宠物的料理技能，做一份'+name,undefined,tip);
  }
  return step('四道料理齐了，交给古瓜',start,'交齐后去找卡尔夫。');
}

const traveler = at(1000, 73, 72, '流浪旅人');
const branches = [
  { name: '帖尼布', set: '柳牙', flags: [102], start: at(7130,14,6,'古瓜'), finish: at(7129,35,21,'卡尔夫'),
    hunt: at(150,43,37,'魔兽帖尼布出没区'), guide: at(150,10,6,'古斯特'), boss: at(158,7,6,'帖尼布头目') },
  { name: '帖尼贝', set: '雪泪', flags: [88,89], start: at(7200,104,27,'近卫长邬莉叶'), finish: at(7200,104,27,'近卫长邬莉叶'),
    hunt: at(151,41,36,'魔兽帖尼贝出没区'), guide: at(151,12,11,'古斯特'), boss: at(160,15,13,'帖尼贝头目') },
  { name: '帖尼恩', set: '阳炽', flags: [110,111], start: at(7300,71,70,'赫肯豪'), finish: at(7300,71,70,'赫肯豪'),
    hunt: at(152,40,3,'魔兽帖尼恩出没区'), guide: at(152,30,6,'古斯特'), boss: at(162,6,5,'帖尼恩头目') },
  { name: '帖尼斯', set: '疾翎', flags: [112,113,114,115], start: at(7411,24,8,'福列克斯'), finish: at(7411,24,8,'福列克斯'),
    hunt: at(153,45,22,'魔兽帖尼斯出没区'), guide: at(153,26,24,'古斯特'), boss: at(164,13,12,'帖尼斯头目') },
];

function angel(c: Ctx): QState {
  const [id, state, due, paid = 0] = c.angel ?? [];
  const bag = c.ownItems ?? c;
  const hero = state === 3 && !(paid & 1) && bag.has('精灵勇者信物');
  const envoy = state === 3 && !(paid & 2) && bag.has('精灵使者信物');
  if (due && (!id || state === 4 || (state === 3 && !hero && !envoy))) {
    if ((c.trans ?? 6) < 5) return locked('勇者资格已寄存，五转后再找萨村的流浪旅人领取');
    return step('回萨村流浪旅人处领取寄存的勇者奖励', traveler, '原路线五选一，五转起领取，弓要六转。已寄存的资格不受原召唤时限影响。');
  }
  if ((state === 3 || state === 4) && paid === 3) return { kind: 'done', reward: '本轮勇者和使者奖励均已领取。' };
  const b = branches[id - 1];
  if (!b) {
    if (c.has('精灵勇者信物')) return step('双击精灵勇者信物核对分支和时限', undefined, '等待召唤进度同步。');
    if ((c.trans ?? 6) < 4) return locked('精灵召唤四转开放，推荐五转挑战。');
    if (c.level < 100 || !c.end(4) || !c.end(81) || !branches.some(a => a.flags.every(n => c.end(n))))
      return locked('需100级、成人仪式、伊甸寻根及任一分支前置（地102、水88和89、火110和111、风112至115）');
    return step('当队长带30级以上伙伴，点右上角「精灵召唤」', undefined,
      '伙伴和自己各留两格背包。系统从已解锁路线选一条，伙伴自动交信物。双击勇者信物查时限。四转可接，推荐五转。勇者五选一，弓需六转，其余需五转。使者四转起四选一。'+(c.end(102)?'地系限时，建议先备齐'+angelMenu.map(a=>a[1]).join('、')+'。':''), 'todo');
  }
  if (state === 4) return step('召唤已超时，找流浪旅人确认', traveler);
  if (state === 3) {
    if (!hero && !envoy) return step('先取回' + (paid & 1 ? '精灵使者信物' : paid & 2 ? '精灵勇者信物' : '勇者和使者的信物'),
      undefined, '检查伙伴背包，把本轮信物交给队长，再找萨村的流浪旅人。');
    if (!hero) return step('回萨村交使者信物，领取使者奖励', traveler, '原使者伙伴要在队中，队长带本轮精灵使者信物。四转起四选一。');
    if (!envoy) return step((c.trans ?? 6) < 5 ? '回萨村交勇者信物，寄存勇者资格' : '回萨村交勇者信物，领取勇者奖励',
      traveler, '勇者从' + b.set + '五件装备中选一件，弓需六转，其余需五转。四转可先寄存。');
    return step('回萨村找流浪旅人，分别交两枚信物', traveler,
      '让使者伙伴留在队中，队长带两枚信物。勇者从' + b.set + '五件装备中选一件（弓需6转，其余5转）。使者4转起四选一。务必在本轮时限内交信物，转数不足可先寄存勇者资格。');
  }
  if (state !== 2 || !c.has('精灵勇者信物')) return step('等使者伙伴交来信物，两人都要留背包空位');
  const name = '魔兽' + b.name;
  const start = id === 1 ? liveSpot(c, '古瓜') ?? b.start : b.start;
  if (c.has(name + '头目的牙')) return step('把' + name + '头目的牙交给' + b.finish.who, b.finish);
  if (!c.now(224) && !c.end(224)) return step('找' + b.start.who + '接讨伐' + name + '的委托', start, '全程带精灵勇者信物，双击看剩余时间。');
  if (id === 1) {
    if (!c.end(224)) return step('向卡尔夫打听情况', b.finish);
    if (!c.end(225)) return c.now(225) ? angelMeal(c, start)
      : step('回餐厅找古瓜接料理委托', start);
    if (!c.now(226)) return step('找卡尔夫接讨伐令', b.finish);
  }
  if (id === 3 && !c.now(225)) return c.has('火灵勇士的证书') ? step('把证书交给赫肯豪', b.start)
    : step('找拉法特领取火灵勇士的证书', at(7302,22,21,'拉法特'));
  if (id === 4 && !c.has('燃烧的火把')) {
    if (c.has('优质木头') || c.has('熄灭的火把')) return step('请伐木工人点燃火把', at(703,202,140,'伐木工人'));
    return step('向柯比罗尔领取优质木头', at(7015,16,3,'柯比罗尔'));
  }
  const shell = shellNeed(c);
  if (shell) return shell;
  if (id === 2 && !c.now(225)) {
    // 守门人判断的 207 是别名，任务回包只含本转的 82 和跨转保留的动物园资格。
    const zoo = c.end(82) || !!((c.habitats ?? 0) & (1 << 11));
    const required = [
      [221,at(200,222,564,'克邦凯斯出没区')],
      [242,at(31401,49,31,'姆伊出没区')],
      [322,zoo ? at(7025,125,56,'萨美洛斯出没区') : at(5540,465,515,'萨美洛斯出没区')],
    ] as const;
    const need = required.find(([no]) => !(c.ownPets ?? c.pets).some(p => p.petId === no));
    if (need && c.carriedPets?.some(p=>p.petId===need[0]))
      return step('先让'+need[1].who.slice(0,-3)+'休息，再准备交给水怪克拉肯',undefined,'出战或骑乘的宠物无法交付。');
    if (need) return step('捕捉'+need[1].who.slice(0,-3)+'交给水怪克拉肯',need[1],
      '姆伊、克邦凯斯、萨美洛斯各一只。交付时放在自己身上并设为休息，要保留的宠物请先寄存。');
    if (c.floor < 60201 || c.floor > 60213) return step('带贝壳找卡麦叶传送，深入水怪洞窟', at(7200,97,26,'近卫队员卡麦叶'));
    return step(c.end(224) ? '交姆伊、克邦凯斯、萨美洛斯各一只' : '带贝壳与水怪克拉肯交谈，再交三只宠物',
      at(60213,18,11,'水怪克拉肯'), '会收走三只宠物，请先寄存要保留的同种宠物。');
  }
  if (c.floor === b.boss.floor) return step('打败' + b.boss.who + '，取得头目的牙', b.boss);
  const n = c.count(name + '的牙');
  if (n >= 5) return step('带五颗牙和贝壳找古斯特，传到头目面前', b.guide);
  return step('在龙蜥洞窟打' + name + '的牙（' + n + '/5）', b.hunt,
    '进洞走动遇敌，凑齐再找古斯特。不要装备会抑制遇敌的使者信物。');
}

function heroic(c: Ctx): QState {
  // 胜利后先传送到领奖房间，再收到 154 从进行中变为完成的消息。
  if (c.floor === 8213 && (c.now(154) || c.end(154))) return step('留一格背包，找路普勒斯领流星手套', at(8213,18,150,'路普勒斯'), '登出会回到第一层，领完手套再离开。');
  if (c.floor !== 8205 && !c.now(154) && !c.end(154) && !c.end(153) && !c.now(153) && !c.end(152))
    return c.has('流星手套') ? { kind: 'done', reward: '流星手套' } : locked('先完成英雄战场前两段，击败第60层斯洛伐特');
  // 每间房独立封闭，8212 还与前 60 层共用。不要按历史阶段寻找隔墙的守卫。
  const room = data.guards.find(({place:p}) => p.floor === c.floor &&
    Math.floor(p.x / 60) === Math.floor(c.x / 60) && Math.floor(p.y / 60) === Math.floor(c.y / 60));
  if (!room) return heroStep(c);
  return step('第' + room.number + '层，击败' + room.place.who + '后继续', room.place,
    '登出或重新入场会回到第一层。80层柯尔特、100层艾斯克巴、120层马塔洛夫、132层路普勒斯。最后再对话领奖。');
}

function moon(c: Ctx): QState {
  if (c.moonDone) return {kind:'done', reward:'已解锁弗丽露补抽。持很钝的斧可在梦幻的洞窟一层（60,33）补抓。六转双头狼见图鉴。'};
  if (!c.end(4)) return adult();
  const cook = at(6004,19,15,'圆煮'), wood = at(8255,9,22,'无干');
  const own = c.ownItems ?? c;
  if (own.has('很钝的斧')) {
    if ((c.trans ?? 0) < 3 || (c.trans === 3 && c.level < 100)) return locked('斧头已拿到，三转100级起可持斧捕捉弗丽露。');
    return step('持很钝的斧到梦幻的洞窟抓弗丽露', at(41,60,33,'弗丽露出没区'),
      '主角带斧，特殊遇敌20%，首次捕获后可从来吉卡补抽。六转还可到一层（13,33）和二层（36,10）分别抓两只双头狼。');
  }
  if (c.floor >= 8253 && c.floor <= 8255) {
    if (own.has('装满水的碗') && own.has('锋利的斧头')) return step('将水和锋利的斧头一起交给无干，换很钝的斧', wood);
    if (own.has('完好的碗')) return step('到水缸装水', at(8255,33,38,'水缸'));
    if (own.has('破掉的碗')) return step('找玉兔的同类换完好的碗', at(8255,29,51,'玉兔的同类'));
    if (own.has('锋利的斧头')) return step('带斧头找无干拿破掉的碗', wood);
    if (!own.has('中秋宠的骨头')) return step('地下二层打七逃狼拿中秋宠的骨头', at(8253,16,43,'七逃狼出没区'));
    const need = ['柔韧的绳子','黝黑的石头'].filter(n=>!own.has(n));
    if (need.length) return step('地下一层收集' + need.join('、'), at(8254,13,41,'月亮魔兽出没区'), '月亮火魔兽掉绳子，月亮克克尔掉石头。');
    return step('交骨头、绳子和石头换锋利的斧头', at(8255,28,24,'嫦娥的好朋友'));
  }
  if (own.has('神奇的月饼')) return step('双击神奇的月饼进入月之幻境', undefined, '进入后按已有斧头和碗继续，缺材料从（38,45）下楼。');
  const powder = !own.has('苦涩的调味粉');
  if (powder || !own.has('辛辣的大蒜')) return step(powder ? '打卡比特取苦涩的调味粉' : '打特洛昆取辛辣的大蒜',
    powder ? at(41,10,61,'调味粉出没区') : at(41,26,57,'大蒜出没区'),
    '三转推荐，三转100级起可抓弗丽露。梦幻的洞窟一层指定位置原地遇敌，胜利必掉，拿到即停。', 'todo');
  if (!own.has('大福')) return step('奇努伊道具店一键补购食材，用宠物料理制作大福', at(6009,27,16,'奇努伊的道具店'),
    '好吃的米、大粒的豆子、细砂糖各一份，成人仪式后必成。另备2万石币。');
  return step('带三种食材和2万石币请圆煮做月饼', cook, '如出现六转月宫菜单，选「原中秋月饼对话」。留一格背包，选「是」必得神奇的月饼。');
}

const activities: QuestDef[] = [];
function add(key: string, title: string, level: number, state: QuestDef['state']) {
  activities.push({ id: 'activity-' + key, title, level, state });
}
add('angel','精灵召唤 · 限时讨伐',100,angel);
add('hero','英雄战场 · 61至132层',140,heroic);
add('moon','中秋月饼与幻境奇兽',90,moon);
add('meat','贝丝安娜的五种肉',30,c => {
  if (!c.end(4)) return adult();
  const npc = at(1000,77,118,'贝丝安娜');
  const plan=c.meatPlan;
  if(!plan?.contract) return c.bess ? {kind:'done',reward:'已永久解锁全队肉店代加工。到村内肉店选购买，每份至少 5 块普通肉、合计回复 500、1000 石币。'} :
    step('向贝丝安娜领合约书',npc,'三转推荐，不影响转生。已有料理也能直接签约。首次完成解锁全队肉店代加工。','todo');
  const need=(id:number)=>plan.dishes.find(o=>o.id===id)?.missing ?? 0;
  const tip='主角带合约，留背包空位，原地遇敌胜利必掉，本站够数即停。';
  if(need(12889)+need(12892)) return step('普通的肉还缺 '+need(12889)+'，治疗酒醉的肉还缺 '+need(12892),at(200,188,778,'加鲁卡狩猎区'),tip+'打霍尔克和邦恩吉。');
  if(need(12890)+need(12891)) return step('带骨的肉还缺 '+(need(12890)+need(12891)),at(10001,25,19,'绿龟狩猎区'),tip+'两道菜共用带骨的肉。');
  if(need(12893)) return step('大块肉还缺 '+need(12893),at(300,205,294,'格鲁西斯狩猎区'),tip);
  return plan.dishes.length ? step('打开宠物料理，批量做剩余 '+plan.dishes.length+' 道肉菜',npc,'合约指定配方必成。'+plan.dishes.map(d=>d.name).join('、')) :
    step('带合约和五种肉交给贝丝安娜',npc,'留一格领超级补的肉，首次交付永久解锁全队肉店代加工。');
});
add('banquet','梅尔吉的宴会',1,c => {
  const host = at(1100,44,31,'梅尔吉');
  const own = c.ownItems ?? c;
  // 食材 12062 在不同表中写成“晒干的鱼”和“晒乾的鱼”，按主角背包编号和商店核对。
  const held = (id:number,name:string) => c.palaceCount ? c.palaceCount(id)>0 : own.has(name);
  if (c.kitchen && !c.banquet || c.kitchen == null && own.has('陈年葡萄酒')) return { kind:'done', reward:'陈年葡萄酒和1万石币，已永久解锁全队料理采购' };
  const need = menu.filter(o=>!held(o.id,o.name));
  if (!need.length) return step('五道菜已齐，交给梅尔吉',host,'留一格背包和1万石币的收款空间。');
  if (!c.banquet) return step('参加宴会，向梅尔吉了解菜单',host,'首通永久解锁全队料理采购。可直接到柯奥村（59,49）一键采购，已有菜品不用重做。','todo');
  const missing = need.flatMap(o=>o.ingredients).filter(id=>!held(id,foodNames[id]));
  const progress = '已备好 '+(5-need.length)+'/5 道。';
  const hunt = need.some(o=>o.id===12571) && !meats.some(m=>own.has(m));
  const fare = hunt ? '去加鲁卡取肉，往返每过一次海底收费站另备300石币。' : '';
  if (missing.length) return step('一键补购宴会食材，还缺'+missing.length+'份',at(...banquetShop),
    progress+'只补主角缺少的食材，全部 597 石币。'+fare+'空间不足时先批量做菜，再补购。');
  if (hunt)
    return step('打邦恩吉，取一份治疗酒醉的肉',at(200,188,778,'加鲁卡狩猎区'),
      progress+fare+'背包留一格，原地遇敌胜利必掉，拿到即停。也可先做其他菜。');
  return step('用宠物批量制作剩余 '+need.length+' 道料理',host,progress+need.map(o=>o.name).join('、')+'各一份，任务配方必成。');
});
add('seaweed','泪之海 · 皮尔克的碧绿海藻',80,c => {
  const npc = at(817,269,116,'皮尔克');
  const own=c.ownItems ?? c;
  const scale=own.has('鱼王的鳞片'), water=own.has('漩涡的污水');
  if (c.seaweed === 1) {
    const ready = (c.trans ?? 0) > 3 || (c.trans === 3 && c.level >= 100);
    return ready ? step('找皮尔克补领 1 级查洛奇斯',npc,'主角留一个空宠位，无需重新收集材料。')
      : step('查洛奇斯已保留，三转100级起找皮尔克补领',undefined,'不影响转生，无需重新收集材料。','locked');
  }
  if (c.seaweed === 3 && !scale && !water) return {kind:'done',reward:'已领取 1 级查洛奇斯，已开放来吉卡补抽。再次交付只换碧绿海藻。'};
  const shell = shellNeed({...c,has:own.has});
  if (shell) return scale || water ? shell : { ...shell, kind:'todo' };
  if (!scale && water) return step('找皮尔克补领鱼王的鳞片',npc,'保留污水和贝壳，背包留一格。');
  if (!scale) return step('带不可思议的贝壳找皮尔克借鱼鳞',npc,
    '三转推荐，不影响转生。三转100级起首次交付送一只 1 级查洛奇斯，提前完成或满栏可补领。先向加鲁卡老渔民（100,1018）领鱼鳃草，吃下后从（102,1021）下海。','todo');
  if (!water) return step('主角带鳞片，在海底原地遇敌打漩涡',at(817,256,122,'漩涡出没区'),
    '海底 X177～260、Y114～206，20% 遇到80级漩涡。留一格，胜利必得污水，拿到即停。');
  return step('带贝壳，交鳞片和污水换碧绿海藻',npc,c.seaweed === 3 ? '背包留一格，重复交付只换海藻。' : '背包留一格，主角留一个空宠位。三转100级起首通送 1 级查洛奇斯，可补领。');
});
add('ocean','泪之海 · 宫本蚊帐阻路战',140,c => {
  const flags=c.ocean ?? 0;
  if (!(flags&1)) return step('到海底挑战宫本蚊帐',at(817,241,264,'宫本蚊帐'),
    '下海前先向加鲁卡老渔民（100,1018）领鱼鳃草并吃下，避免缺氧扣血。四转推荐，不影响转生。挑战140级宫本文藏与120级佑佑木，首次获胜全队永久解锁海底快速通行。胜后记得走到守卫西侧。','todo');
  const points=['皮尔克附近','守卫西侧','南部练级区','洛林洞口附近'];
  const visited=points.filter((_,i)=>flags&(2<<i));
  return {kind:'done',reward:'已永久解锁全队海底快速通行。加鲁卡老渔民（100,1018），每次全队 1000 石币。已到访 '+visited.length+'/4：'+(visited.join('、') || '请先走到各航点')};
});
add('ticket','饲养森林参观券换新',1,c => {
  const n = c.count('饲养森林参观券');
  if (!n) return locked('已有参观券无法使用时再去更换');
  return step('参观券不能用时再换新，最多' + Math.min(15,n) + '张',
    at(1000,49,99,'梦工厂工程人员'),'每次等量换新1～15张，换好后即可使用，无需重复前往。背包空间不足请分批。','todo');
});
add('reception','接待中心 · 招待室离场',1,c => {
  if (c.floor !== 887) return locked('仅限身处接待中心的角色。管理员在（59,14），没有普通入场传送。');
  if (c.end(135)) return locked('管理员要求继续留在招待室，135 号完成标记生效期间无法通过此人离开。');
  return step('先解散队伍，再请管理员送回萨村',at(887,59,14,'招待室管理员'),'出口在萨姆吉尔村（89,69）。');
});
export function orderAccess(c: Ctx, floor: number, name: string) {
  if (floor < 20302 || floor > 20308 || (c.floor >= 20302 && c.floor <= 20309)) return;
  if (!c.end(4)) return adult();
  if (!c.now(40) && !c.end(40)) return step('先找真红接火精灵仪式，取得拉特拉通行资格',
    at(5106,26,15,'真红（达那村长老房间）'),'保留委托书。接到仪式后就能通过守门人，单人进山捕捉'+name+'。');
}
for (const [floor, village] of [[1009,'萨村'],[2009,'玛村'],[3009,'加加'],[4009,'卡鲁它那']] as const) {
  const offers = data.orders.filter(o => o.floor === floor);
  add('pet-' + floor,village + '宠物委托',1,c => {
    const order = offers.find(o => c.has(o.name));
    if (!order) return step('首单在本村便利店买委托书，完成后交给左侧管理员',at(floor,20,12,'委托书贩售员'),
      offers.map(o => o.name.slice(-1) + ' ' + o.targets.map(t => t.name + '×' + t.count).join('、')).join('。'),'todo');
    const progress: string[] = [];
    const missing = order.targets.filter(t => {
      const n = c.pets.filter(p => p.orderOk!==false && (p.petId === t.id || (!p.petId && p.name === t.name))).length;
      progress.push(t.name + ' ' + n + '/' + t.count);
      return n < t.count;
    });
    const label = order.name + ' · ' + progress.join('、');
    if (missing.length) {
      const zones = orderZones(missing.map(t=>t.id),c.level,c.trans??0,c.floor);
      const target = missing.find(t=>zones.get(t.id)?.fl===c.floor) ?? missing.find(t=>zones.get(t.id));
      const zone = target && zones.get(target.id);
      if (!target || !zone) return step(label,undefined,'当前等级或转数没有合适的捕捉地点，请先查看宠物图鉴。');
      return orderAccess(c,zone.fl,target.name) ?? step('捕捉'+target.name+' · '+label, at(zone.fl,zone.x,zone.y,target.name+'出没区'),
        '在出没区原地遇敌并捕捉，留出宠物栏。只交原名、未升级、未转生、未装备的休息宠，可由同行伙伴携带。');
    }
    return step(label,at(floor,18,12,'委托管理员'),
      '首单后在任一便利店打开探索奖励，原价买该村委托书。仍需回本村交宠。交付收委托书和队伍中的原名休息宠，需未升级、未转生、无装备。报酬为' + (order.gold ? order.gold + '石币' : '自选目的地的精灵羽毛一根') + '。');
  });
}
for (const [floor,x,y,who,material,reward] of [
  [100,404,466,'艾尔斯','龙骨的化石','龙骨皮甲手套'], [200,109,1020,'艾尔登','蓝色珊瑚','水蓝皮甲手套'],
] as const) add('glove-' + floor,'手部防具 · ' + reward,1,c => {
  if ((c.trans ?? 0) < 2) return locked('2转起可用五份材料和5万石币换' + reward + '。');
  const need = missing(c,['点不燃的皮',material,'强的绳','柔软的黏土','蒸馏水的水滴']);
  const kind = need.length === 5 ? 'todo' : 'doing';
  const tip = '制作' + reward + '另需5万石币。' + (floor===200?'从萨村经收费站前往另备300石币。':'') + (need.length ? '还缺' + need.join('、') + '。' : '');
  if (material === '蓝色珊瑚' && !c.has(material)) {
    const parts = missing(c,['蓝色珊瑚碎片1','蓝色珊瑚碎片2','蓝色珊瑚碎片3']);
    if (parts.length) return step('到泪之海打奇肯克奈，收集蓝色珊瑚碎片（'+(3-parts.length)+'/3）',
      at(817,24,118,'奇肯克奈出没区'),'先找加鲁卡老渔民（100,1018）领鱼鳃草吃下。奇肯克奈131～140级，建议组队带药。原地遇敌取1、2、3号碎片各一片。'+tip,parts.length===3?kind:'doing');
    if (c.gold < 1000) return step('碎片已齐，还差'+(1000-c.gold)+'石币换蓝色珊瑚',undefined,tip);
    return step('交三种碎片和1000石币，选择蓝色珊瑚',at(8011,81,14,'贝恩斯'),'沙己夫洞窟入口在泪之海（21,117）。'+tip);
  }
  if (!c.has('点不燃的皮')) return step('到吉鲁岛打格尔顿，取点不燃的皮',at(300,205,294,'格尔顿出没区'),'关闭不遇敌，留出背包空位。原地遇敌，皮较少掉落。'+tip,kind);
  if (!c.has(material)) {
    const shop = '也可从加鲁卡（497,350）进加加庄园，在（29,21）进店找（6,6）服务员，花30个人声望和10万石币买一份化石。';
    if (c.floor !== 30305 && c.level < 65) return locked('进入吉鲁岛洞窟打龙骨的化石需65级且已成人。'+shop);
    if (c.floor !== 30305 && !c.end(4)) return {kind:'locked',step:{text:'先完成成人仪式再去打龙骨的化石',requires:'e4'}};
    return step('到地下三楼打邦奇诺，取龙骨的化石',at(30305,34,34,'邦奇诺出没区'),'从吉鲁岛（247,222）进入洞窟，原地遇敌。化石较少掉落。'+shop+tip);
  }
  const buy = missing(c,['强的绳','柔软的黏土']);
  if (buy.length) return step('到萨村素材屋买'+buy.join('、'),at(1009,27,24,'素材屋(牙、皮)'),tip);
  if (!c.has('蒸馏水的水滴')) return step('到萨村素材屋买蒸馏水的水滴',at(1009,27,37,'素材屋(属性)'),tip);
  if (c.gold < 50000) return step('材料已齐，还差' + (50000-c.gold) + '石币',undefined,tip);
  return step('交五种材料和5万石币换'+reward,at(floor,x,y,who),tip);
});

function craft(c: Ctx, shop: typeof data.crafts[number]): QState {
  const recipes = shop.recipes.map(r => {
    const parts = Object.entries(r.materials);
    const need = parts.filter(([k,n]) => c.count(k) < n);
    const later = r.result === '星河战弓' && (c.trans ?? 0) < 5;
    // NPC 只收背包里的材料。穿戴同名装备时，另有足量副本仍可正常制作。
    const worn = !need.length && parts.find(([k,n]) => c.equipped?.(k) && c.count(k) === n)?.[0];
    return { name:r.result, later, worn, missing:need.length, cost:r.cost, text:r.result + (later ? '（5转）' : '') + '用' + parts.map(([k,n]) => k + '×' + n).join('、') };
  });
  const ready = recipes.filter(r => !r.later && !r.missing && !r.worn);
  const blocked = recipes.find(r => !r.later && r.worn);
  if (!ready.length && blocked) return step('先将'+blocked.worn+'卸回背包，再制作'+blocked.name,
    undefined,'工匠不收穿戴中的材料。备好'+blocked.cost+'石币，背包预留两格。');
  const text = ready.length ? (c.gold >= ready[0].cost ? '可制作' : '材料齐了，石币不足 · ') + ready.map(r=>r.name).join('、') : '备好材料去找' + shop.who;
  return step(text + '，每件' + recipes[0].cost + '石币',shop,recipes.map(r => r.text).join('。') + '。预留两格背包。','todo');
}
for (const family of ['焰红','苍绿','湛蓝','岚黄']) {
  const shops = data.crafts.filter(s => s.recipes[0].result.startsWith(family)).sort((a,b) => a.recipes[0].cost - b.recipes[0].cost);
  add('forge-' + shops[0].floor,'属性精工 · ' + family,30,c => {
    if (!c.end(4)) return adult();
    const stage = shops[1].recipes.some(r => c.has(r.result)) ? 2 : shops[0].recipes.some(r => c.has(r.result)) ? 1 : 0;
    const need = stage + 4;
    if ((c.trans ?? 0) < need) return locked(need + ' 转可制作' + family + '第' + (stage+1) + '阶，先备好上一阶装备和材料。');
    // genout/wpm_21003_34_10 只让持羽毛、进行中或已交地精灵仪式的角色通过。
    if (shops[stage].floor === 21005 && !(c.floor >= 21004 && c.floor <= 21015) &&
        !c.now(39) && !c.end(39) && !c.has('大地之羽[地]') && !c.has('大地之羽 [地]'))
      return step('第3阶 · 先找拉鲁接地精灵仪式，通过琉璃三楼的审判',
        at(3413,16,18,'拉鲁（森林的独栋房屋）'),'接到即可继续精工。带着大地之羽也能直接通过。');
    // 水苍入口需完成水精灵并随身带贝。从碧青十五楼进水苍则不需要。
    if (shops[stage].floor === 21303 && c.floor !== 21215 && !(c.floor >= 21301 && c.floor <= 21315) &&
        !(c.end(46) && (c.has('水苍之贝 [水]') || c.has('水苍之贝[水]'))))
      return step('第3阶 · 先打赢碧青十四楼的水的守护兽',
        at(21214,30,40,'水的守护兽（碧青的洞窟地下 14 楼）'),'到十五楼后再前往水苍三楼找莫非。完成水精灵仪式并带水苍之贝可走近路。');
    const result = craft(c,shops[stage]);
    result.step!.text = '第' + (stage + 1) + '阶 · ' + result.step!.text;
    result.step!.tip += ' 按携带的最高阶成品带路，重做低阶请先寄存成品。六转做过两系三阶后，可在村内用1万石币换同部位的另一系。';
    return result;
  });
}
add('guild','公会 · 凯莉制作职业装备',80,c => {
  if (!c.end(4) || !c.prof) return locked('成人仪式后就职，再到本职业公会找凯莉。');
  if ((c.trans ?? 0) < 4) return locked('公会装备从4转开始制作，星河战弓需5转。');
  const shop = data.crafts.find(s => s.floor === [0,8216,8218,8217][c.prof!]);
  return shop ? craft(c,shop) : locked('需要白狼勇士、暗灵法师或追猎者职业。');
});
export const ACTIVITY_QUESTS = activities;
