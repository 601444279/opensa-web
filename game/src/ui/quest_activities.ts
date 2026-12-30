import data from '../data/quest_activities.json' with { type: 'json' };
import { shellNeed } from './quest_item_need.ts';
import type { Ctx, QuestDef, QState, Where } from './quest.ts';

const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });
const step = (text: string, where?: Where, tip?: string, kind: QState['kind'] = 'doing'): QState =>
  ({ kind, step: { text, where, tip } });
const locked = (text: string) => step(text, undefined, undefined, 'locked');
const adult = () => locked('先完成成人仪式（4 号）');
const missing = (c: Ctx, names: string[]) => names.filter(name => !c.has(name));
const gather = (c: Ctx, names: string[], where: Where, reward: string) => {
  const need = missing(c, names);
  return step(need.length ? '还缺' + need.join('、') : '材料齐了，交给' + where.who,
    where, names.join('、') + '各一份。' + reward, need.length === names.length ? 'todo' : 'doing');
};

const traveler = at(1000, 73, 72, '流浪旅人');
const branches = [
  { name: '帖尼布', set: '柳牙', flags: [102], start: at(7130,14,6,'古瓜'), finish: at(7129,35,21,'卡尔夫'),
    entrance: at(708,272,178,'龙蜥洞窟入口'), guide: at(150,10,6,'古斯特'), boss: at(158,7,6,'帖尼布头目') },
  { name: '帖尼贝', set: '雪泪', flags: [88,89], start: at(7200,104,27,'近卫长邬莉叶'), finish: at(7200,104,27,'近卫长邬莉叶'),
    entrance: at(702,213,25,'克拉肯'), guide: at(151,12,11,'古斯特'), boss: at(160,15,13,'帖尼贝头目') },
  { name: '帖尼恩', set: '阳炽', flags: [110,111], start: at(7300,71,70,'赫肯豪'), finish: at(7300,71,70,'赫肯豪'),
    entrance: at(707,308,281,'龙蜥洞窟入口'), guide: at(152,30,6,'古斯特'), boss: at(162,6,5,'帖尼恩头目') },
  { name: '帖尼斯', set: '疾翎', flags: [112,113,114,115], start: at(7411,24,8,'福列克斯'), finish: at(7411,24,8,'福列克斯'),
    entrance: at(703,238,96,'龙蜥洞窟入口'), guide: at(153,26,24,'古斯特'), boss: at(164,13,12,'帖尼斯头目') },
];

function angel(c: Ctx): QState {
  const [id, state] = c.angel ?? [];
  const b = branches[id - 1];
  if (!b) {
    if (c.has('精灵勇者信物')) return step('双击精灵勇者信物核对分支和时限', undefined, '等待召唤进度同步。');
    if (c.level < 100 || !c.end(4) || !c.end(81) || !branches.some(a => a.flags.every(n => c.end(n))))
      return locked('需100级、成人仪式、伊甸寻根及任一分支前置（地102、水88和89、火110和111、风112至115）');
    return step('当队长带30级以上伙伴，点右上角「精灵召唤」', undefined,
      '伙伴和自己各留两格背包。系统从已解锁路线选一条，伙伴自动交信物。双击勇者信物查时限。', 'todo');
  }
  if (state === 4) return step('召唤已超时，找流浪旅人确认', traveler);
  if (state === 3) return step('回萨村找流浪旅人，分别交两枚信物', traveler,
    '让使者伙伴留在队中，队长带两枚信物。勇者随机领' + b.set + '装备一件，再对话领使者奖励。');
  if (state !== 2 || !c.has('精灵勇者信物')) return step('等使者伙伴交来信物，两人都要留背包空位');
  const name = '魔兽' + b.name;
  if (c.has(name + '头目的牙')) return step('把' + name + '头目的牙交给' + b.finish.who, b.finish);
  if (!c.now(224) && !c.end(224)) return step('找' + b.start.who + '接讨伐' + name + '的委托', b.start, '全程带精灵勇者信物，双击看剩余时间。');
  if (id === 1) {
    if (!c.end(224)) return step('向卡尔夫打听情况', b.finish);
    if (!c.end(225)) return c.now(225) ? gather(c, ['镜年糕','大饭团','豪华游乐套餐','特制沙拉','草莓大福'], b.start, '交齐后去找卡尔夫。')
      : step('回餐厅找古瓜接料理委托', b.start);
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
    if (c.floor === 7200) return step('带贝壳找卡麦叶传送，深入水怪洞窟', at(7200,97,26,'近卫队员卡麦叶'));
    return step(c.end(224) ? '交姆伊、克邦凯斯、萨美洛斯各一只' : '带贝壳与水怪克拉肯交谈，再交三只宠物',
      at(60213,18,11,'水怪克拉肯'), '会收走三只宠物，请先寄存要保留的同种宠物。');
  }
  if (c.floor === b.boss.floor) return step('打败' + b.boss.who + '，取得头目的牙', b.boss);
  const n = c.count(name + '的牙');
  if (n >= 5) return step('带五颗牙和贝壳找古斯特，传到头目面前', b.guide);
  return step('在龙蜥洞窟打' + name + '的牙（' + n + '/5）', c.floor === b.guide.floor ? b.guide : b.entrance,
    '进洞走动遇敌，凑齐再找古斯特。不要装备会抑制遇敌的使者信物。');
}

function heroic(c: Ctx): QState {
  if (c.end(154)) return step('留一格背包，找路普勒斯领流星手套', at(8213,18,150,'路普勒斯'), '领取后传回入口并清除本轮标记。');
  const start = c.now(154) ? 121 : c.end(153) ? 101 : c.now(153) ? 81 : c.end(152) ? 61 : 0;
  if (!start) return c.has('流星手套') ? { kind: 'done', reward: '流星手套' } : locked('先完成英雄战场前两段，击败第60层斯洛伐特');
  const last = start === 121 ? 132 : start + 19;
  const rooms = data.guards.filter(r => r.number >= start && r.number <= last && r.place.floor === c.floor);
  const dist = (r: typeof rooms[number]) => Math.min(Math.hypot(c.x - r.entryX, c.y - r.entryY), Math.hypot(c.x - r.place.x, c.y - r.place.y));
  const room = rooms.sort((a,b) => dist(a) - dist(b))[0] ?? data.guards[start - 61];
  return step('第' + room.number + '层，击败' + room.place.who + '后继续', room.place,
    '按当前分段和所在房间定位。80层柯尔特、100层艾斯克巴、120层马塔洛夫、132层路普勒斯。最后再对话领奖。');
}

function moon(c: Ctx): QState {
  if (!c.end(4)) return adult();
  const cook = at(6004,19,15,'圆煮'), wood = at(8255,9,22,'无干');
  if (c.has('很钝的斧')) return step('带着很钝的斧到梦幻的洞窟遇奇兽', at(41,11,8,'梦幻的洞窟入口'), '保留斧头，走动遇敌。也可回奇努伊肉店向圆煮打听。');
  if (c.floor >= 8253 && c.floor <= 8255) {
  if (c.has('装满水的碗') && c.has('锋利的斧头')) return step('将水和锋利的斧头一起交给无干，换很钝的斧', wood);
  if (c.has('完好的碗')) return step('到水缸装水', at(8255,33,38,'水缸'));
  if (c.has('破掉的碗')) return step('找玉兔的同类换完好的碗', at(8255,29,51,'玉兔的同类'));
  if (c.has('锋利的斧头')) return step('带斧头找无干拿破掉的碗', wood);
    if (!c.has('中秋宠的骨头')) return step('地下二层打七逃狼拿中秋宠的骨头', at(8253,16,43,'七逃狼出没区'));
    const need = missing(c,['柔韧的绳子','黝黑的石头']);
    if (need.length) return step('地下一层收集' + need.join('、'), at(8254,13,41,'月亮魔兽出没区'), '月亮火魔兽掉绳子，月亮克克尔掉石头。');
    return step('交骨头、绳子和石头换锋利的斧头', at(8255,28,24,'嫦娥的好朋友'));
  }
  if (c.has('神奇的月饼')) return step('双击神奇的月饼进入月之幻境', undefined, '回到幻境后按已有斧头和碗继续，缺材料从（38,45）下楼。');
  const need = missing(c,['苦涩的调味粉','辛辣的大蒜','大福']);
  if (need.length && need[0] !== '大福') return step('到梦幻的洞窟收集' + need.join('、'), need[0] === '苦涩的调味粉' ? at(41,10,61,'调味粉出没区') : at(41,10,44,'大蒜出没区'),
    '梦幻的洞窟一层打粉和蒜，另备料理大福和2万石币。交到奇努伊肉店（19,15）。', 'todo');
  return step(need.length ? '还缺料理大福，备好再去找圆煮' : '带三种食材和2万石币请圆煮做月饼', cook, '随机八种结果之一，只有神奇的月饼能传送。');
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
  if (c.has('超级补的肉')) return { kind:'done', reward:'超级补的肉' };
  if (!c.has('合约书')) return step('先领合约书，再收集五种肉',npc,'先领合约书。五种肉全带齐却没合约时，先寄存一种再来。','todo');
  return gather(c,['一口肉','小的肉','丸丸肉','大块的肉','满腹肉'], npc,'带合约书换超级补的肉。');
});
add('banquet','梅尔吉的宴会',1,c => c.has('陈年葡萄酒') ? { kind:'done', reward:'陈年葡萄酒和1万石币' }
  : gather(c,['清脆沙拉','豪迈的炒青菜','豪华肉拼盘','照烧煮鱼','美食汤'],at(1100,44,31,'梅尔吉'),'留一格背包和1万石币的收款空间，换陈年葡萄酒及1万石币。'));
add('seaweed','泪之海 · 皮尔克的碧绿海藻',80,c => {
  const npc = at(817,269,116,'皮尔克');
  if (c.has('碧绿海藻')) return { kind:'done', reward:'碧绿海藻' };
  const shell = shellNeed(c);
  if (shell) return shell;
  if (!c.has('鱼王的鳞片')) return step('带不可思议的贝壳找皮尔克借鱼鳞',npc,'从加鲁卡南岸（102,1021）下海。','todo');
  if (!c.has('漩涡的污水')) return step('保留鱼鳞，在海底打漩涡收集污水',at(817,216,161,'漩涡出没区'),'海底 X177～260、Y114～206 走动遇敌，目标80级。');
  return step('带贝壳，交鳞片和污水换碧绿海藻',npc);
});
add('ocean','泪之海 · 宫本蚊帐阻路战',140,() => step('到海底挑战宫本蚊帐',at(817,241,264,'宫本蚊帐'),
  '对手是140级宫本文藏和120级佑佑木。胜后趁守卫离开通过，无单独领奖或完成标记。','todo'));
add('ticket','饲养森林参观券换新',1,c => {
  const n = c.count('饲养森林参观券');
  return step(n ? '带旧券换同量新券，本次最多' + Math.min(15,n) + '张' : '已有参观券无法使用时再去更换',
    at(1000,49,99,'梦工厂工程人员'),'每次可换1～15张，不发额外门票，背包空间不足请分批。','todo');
});
add('reception','接待中心 · 招待室离场',1,c => {
  if (c.floor !== 887) return locked('仅限身处接待中心的角色。管理员在（59,14），没有普通入场传送。');
  if (c.end(135)) return locked('管理员要求继续留在招待室，135 号完成标记生效期间无法通过此人离开。');
  return step('先解散队伍，再请管理员送回萨村',at(887,59,14,'招待室管理员'),'出口在萨姆吉尔村（89,69）。');
});
for (const [floor, village] of [[1009,'萨村'],[2009,'玛村'],[3009,'加加'],[4009,'卡鲁它那']] as const) {
  const offers = data.orders.filter(o => o.floor === floor);
  add('pet-' + floor,village + '宠物委托',1,c => {
    const order = offers.find(o => c.has(o.name));
    if (!order) return step('在便利商店买本村委托书，完成后交给左侧管理员',at(floor,20,12,'委托书贩售员'),
      offers.map(o => o.name.slice(-1) + ' ' + o.targets.map(t => t.name + '×' + t.count).join('、')).join('。'),'todo');
    const list = order.targets.map(t => {
      const n = (c.ownPets ?? c.pets).filter(p => p.petId === t.id || (!p.petId && p.name === t.name)).length;
      return t.name + ' ' + n + '/' + t.count;
    });
    return step(order.name + ' · ' + list.join('、'),at(floor,18,12,'委托管理员'),
      '按本人携带数量显示，在图鉴查捕捉点。交付会收走委托书和指定宠物，先寄存需保留的同种宠。报酬为' + (order.gold ? order.gold + '石币' : '随机精灵的羽毛') + '。');
  });
}
for (const [floor,x,y,who,material,reward] of [
  [100,404,466,'艾尔斯','龙骨的化石','龙骨皮甲手套'], [200,109,1020,'艾尔登','蓝色珊瑚','水蓝皮甲手套'],
] as const) add('glove-' + floor,'手部防具 · ' + reward,1,c => {
  const res = gather(c,['点不燃的皮',material,'强的绳','蒸馏水的水滴','柔软的黏土'],at(floor,x,y,who),'另付5万石币，换' + reward + '。');
  if (c.gold < 50000) res.step!.text += '，还差' + (50000 - c.gold) + '石币';
  return res;
});

function craft(c: Ctx, shop: typeof data.crafts[number]): QState {
  const recipes = shop.recipes.map(r => {
    const parts = Object.entries(r.materials);
    const need = parts.filter(([k,n]) => c.count(k) < n);
    return { name:r.result, missing:need.length, cost:r.cost, text:r.result + '用' + parts.map(([k,n]) => k + '×' + n).join('、') };
  });
  const ready = recipes.find(r => !r.missing);
  const text = ready ? (c.gold >= ready.cost ? '可制作' : '材料齐了，石币不足 · ') + ready.name : '备好材料去找' + shop.who;
  return step(text + '，每件' + recipes[0].cost + '石币',shop,recipes.map(r => r.text).join('。') + '。预留两格背包。','todo');
}
for (const family of ['焰红','苍绿','湛蓝','岚黄']) {
  const shops = data.crafts.filter(s => s.recipes[0].result.startsWith(family)).sort((a,b) => a.recipes[0].cost - b.recipes[0].cost);
  add('forge-' + shops[0].floor,'属性精工 · ' + family,30,c => {
    if (!c.end(4)) return adult();
    const stage = shops[1].recipes.some(r => c.has(r.result)) ? 2 : shops[0].recipes.some(r => c.has(r.result)) ? 1 : 0;
    const result = craft(c,shops[stage]);
    result.step!.text = '第' + (stage + 1) + '阶 · ' + result.step!.text;
    result.step!.tip += ' 按携带的最高阶成品带路，重做低阶请先寄存成品。';
    return result;
  });
}
add('guild','公会 · 凯莉制作职业装备',80,c => {
  if (!c.end(4) || !c.prof) return locked('成人仪式后就职，再到本职业公会找凯莉。');
  const shop = data.crafts.find(s => s.floor === [0,8216,8218,8217][c.prof!]);
  return shop ? craft(c,shop) : locked('需要白狼勇士、暗灵法师或追猎者职业。');
});
export const ACTIVITY_QUESTS = activities;
