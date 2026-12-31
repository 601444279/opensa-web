import { craftBaseGear, itemNeed, shellNeed, unequipForDelivery } from './quest_item_need.ts';
// 任务面板：第一个岛（萨伊那斯）、第二个岛（加鲁卡）上 50 级以后能做的事件和支线。
// 内容照 后期事件攻略-第一二岛.md 整理，数据全部出自服务端 upstream/_run/gmsv/data/npc（GBK）：
// 事件脚本（changeevent）的条件、给收的道具、坐标是 .create 里 NPC 的真实站格（borncenter）。
// 类型和 at() 跟 quest.ts 同形（quest.ts 没导出，这里抄一份）；接线由 quest.ts 那边把 LATE_ISLAND_QUESTS 并进 QUESTS。

interface Where { floor: number; x: number; y: number; who: string }
interface Step { weapons?: string[]; alternate?: Where; text: string; where?: Where; tip?: string; /** 练级点的短名（“先在村外练到 10 级”） */ place?: string }
type Kind = 'doing' | 'todo' | 'done' | 'locked';
interface QState { kind: Kind; step?: Step; reward?: string }
interface Ctx { pure80?: boolean; gearLookup?: boolean; wreckDone?: boolean; equipped?:(name:string)=>boolean; sidequest?: number; wreckBoxes?: number[]; hunter?: number; trans?: number; ownItems?: { has(name:string):boolean; count?(name:string):number }; coral?: boolean; inParty?: boolean; end: (n: number) => boolean; now: (n: number) => boolean; has: (name: string) => boolean; count: (name: string) => number; carriedPets?: { petId?: number; name: string; shown: string; level: number }[]; pets: { petId?: number; name: string; shown: string; level: number }[]; memo: (name: string) => string[]; level: number; floor: number; x: number; y: number; hp: number; maxHp: number; learnride: number; gold: number; name: string; companion: { name: string; joined: boolean; floor: number; x: number; y: number } | null; seen: (who: string) => boolean; /** 哪个伙伴身上有这件道具（名字），都没有给 '' */ compHas: (name: string) => string }
interface QuestDef { id: string; title: string; level: number; state: (c: Ctx) => QState }

const at = (floor: number, x: number, y: number, who: string): Where => ({ floor, x, y, who });
/** 道具表里有些名字两栏写法不一样（“大地之羽[地]” / “大地之羽 [地]”），两种都认 */
const hasAny = (c: Ctx, ...names: string[]) => names.some((n) => c.has(n));
/** 人在不在这几张图里（迷宫按楼层编号连号的，给起止） */
const inFloors = (c: Ctx, lo: number, hi: number) => c.floor >= lo && c.floor <= hi;

const G = '【加鲁卡】';

// quiz.create 中的关主各有姓名。前往只会向目标格的同名人物发起对话。
const judges = [
  ['邦拉吉','查克','拉伊奇','伊欧力','布拉姆','吉朴','派克拉','札克罗','斯尔吉','特鲁克'],
  ['克里斯吉','邦恩多克','拉伊奇','福尔斯','布拉姆','索吉拉','朴力','札克罗','吉尔','伊拉吉'],
  ['鲁欧力','斯拉克','拉伊奇','帖拉','布拉姆','多恩','尔斯吉','札克罗','帖鲁力','福尔'],
];
export function towerRoute(c: Pick<Ctx,'floor'|'y'|'level'|'has'|'ownItems'>): QState | undefined {
  const f=c.floor, stage=(f-800)%20;
  if (f===810 || f===850 || f===812) return;
  if (f>=800 && f<=849 && stage<10) {
    const x=stage%2 ? 18 : 29;
    if(c.y<=16) {
      const next=f===829 ? 810 : f+1;
      const ticket=(c.ownItems??c).has('道具交换卷');
      return {kind:'doing',step:{text:ticket?'走北侧楼梯上楼，交换卷下线消失':'本关已通过，走北侧楼梯上楼',
        where:at(next,stage===9?28:stage%2?14:32,stage===9?27:26,'上楼'),
        tip:ticket?'保留道具交换卷，到 12 楼找兹奇（27,16）换随机奖品。没有交换卷也能领金布伊。':undefined}};
    }
    const hand=[2,4,7].includes(stage);
    const ticket=c.has('猜拳的参加券') || c.has('猜谜的参加票');
    const who=judges[Math.floor((f-800)/20)][stage]+(hand?'（猜拳关主）':'（猜谜关主）');
    return {kind:'doing',step:{
      text:ticket?'第'+(stage+1)+'关，找'+who:'在本层打弟子拿一张参加券',
      where:at(f,x,ticket?19:22,ticket?who:'本层弟子'),
      tip:!ticket?'原地遇敌，猜拳券和猜谜票通用。':hand?'出拳才扣一张券。':'答一道原题或选快速通过。答错、取消不扣券。'}};
  }
  if(c.level<30) return {kind:'locked',step:{text:'30 级可到玛丽娜丝道场买入场卷 A'}};
  const high=c.level>=70, ticket=high?'C':c.level>=50?'B':'A',rate=ticket==='A'?20:40;
  if(c.has('入场卷 '+ticket)) return {kind:'doing',step:{text:'去 1 楼受理处交入场卷 '+ticket,
    where:high?at(851,29,20,'受理A'):at(811,ticket==='A'?30:28,20,'受理'+ticket)}};
  return {kind:'todo',step:{text:'去'+(high?'卡鲁它那':'玛丽娜丝')+'道场柜台买入场卷 '+ticket,
    where:at(high?4020:2020,18,11,'入场卷贩售人'),tip:'入场卷要 '+(c.level*rate)+' 石币（等级×'+rate+'）。下楼保留参加券和交换卷，再进需另买入场卷。'}};
}

export function medicineRoute(c: Pick<Ctx,'has'|'end'> & {habitats?:number}): QState {
  const dick=at(1400,94,73,'迪克（卡坦村）');
  if (!c.end(4)) return {kind:'locked',step:{text:'先做完成人仪式'}};
  if (c.has('特效药')) return {kind:'doing',step:{text:'特效药交给迪克',where:dick}};
  if (c.has('治愈之水')) {
    const miss=['格尔顿的肉','奇宝的肉'].filter(n=>!c.has(n));
    if (miss.length) return {kind:'doing',step:{
      text:'带治愈之水狩猎，还差'+miss.join('、'),
      where:miss.includes('奇宝的肉')?at(100,600,182,'萨伊那斯北部奇宝'):at(300,200,300,'吉鲁岛南部格尔顿'),
      tip:'由队长带水，打11～15级奇宝和40～43级格尔顿，胜利必掉，够一份停。'}};
    return {kind:'doing',step:{text:'带治愈之水和两种肉打赢尊尼',where:at(6000,62,53,'尊尼（奇努伊村）'),tip:'80 级单挑'}};
  }
  if(c.has('疯狂药草') || ((c.habitats??0)&16)) return {kind:'done',reward:'疯狂药草，二转起可补抓佛克斯。再找迪克可重做。'};
  return {kind:'todo',step:{text:'找迪克领取治愈之水',where:dick,tip:'二转推荐。保留已有任务肉，缺哪种打哪种。'}};
}

export const LATE_ISLAND_QUESTS: QuestDef[] = [
  // ───────────── 第一个岛（萨伊那斯） ─────────────
  {
    // 37/38 号（extra/event/marju*）：马祖 1300(70,51) 50 级以上给邮寄物 → 水田家旁的迷宫送到卡伊特 119(97,88)，换切绳石（EndSetFlg 37）
    // → 回马祖领随机一把马祖的斧头/矛/棍棒（ACCEPT 38）。迷宫入口 100(549,638) 进 120，守卫 120(19,15) 要 50 级，可由队长带队进入
    id: 'l37', title: '马祖的邮寄物（37、38 号）', level: 50,
    state: (c) => {
      const mazu = at(1300, 70, 51, '马祖');
      if (c.end(38)) return { kind: 'done', reward: '马祖的斧头 / 马祖的矛 / 马祖的棍棒（随机一把）' };
      if (c.end(37)) return { kind: 'doing', step: { text: '回霍特尔村找马祖领谢礼', where: mazu, tip: '切绳石留着：迷宫里的宝袋用它能开出武器，丢了找卡伊特再要' } };
      if (c.now(37) && c.has('邮寄物') && c.has('切绳石')) return { kind: 'doing', step: { text: '先寄放已有的切绳石，卡伊特才会收邮寄物' } };
      if (c.now(37) && c.has('邮寄物')) return [118,119,122].includes(c.floor)
        ? { kind: 'doing', step: { text: '穿过迷宫把邮寄物交给卡伊特', where: at(119, 97, 88, '卡伊特'), tip: '路线：122 迷宫 → 118 → 119；迷宫怪 30~50 级' } }
        : { kind: 'doing', step: { text: '去水田家旁的迷宫送邮寄物', where: at(120, 19, 15, '房子主人'), tip: '50 级起找房子主人，组队时由队长对话，全队一起进入' } };
      if (c.level < 50) return { kind: 'locked', step: { text: '50 级以后找霍特尔村的马祖' } };
      return { kind: 'todo', step: { text: '找霍特尔村的马祖帮忙送信', where: mazu } };
    },
  },
  {
    // 41/42 号（sainasu/event/genou_*、event12）：玄黄入口 100(278,325) 要 70 级、做完成人仪式、不能组队 → 11201。
    // 最底层 11215 威尔(10,10) 接 41 → 姆哈萨 100(346,356) 接 42 → 盗贼基地最底层梦德族长 11107(24,6) 给风的竖琴（结 41）
    // → 回威尔给风的锁（结 42）。玄黄里怪 54~66 级
    id: 'l41', title: '玄黄的风之竖琴（41、42 号）', level: 70,
    state: (c) => {
      const will = at(11215, 10, 10, '威尔');
      const gate = at(100, 278, 325, '玄黄入口守卫');
      if (c.end(42)) return { kind: 'done', reward: '风的竖琴 [风]（滋润的精灵 Lv2）、风的锁 [风]（魅 +3），魅力共 +2' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (c.end(41)) return c.has('风的竖琴 [风]')
        ? { kind: 'doing', step: { text: '带风的竖琴回玄黄最底层找威尔', where: inFloors(c, 11201, 11215) ? will : gate } }
        : { kind: 'doing', step: { text: '回盗贼基地最底层找梦德族长补领风的竖琴', where: at(11107, 24, 6, '梦德族长'), tip: '基地入口在 100(443,127)，对盗贼说“在卡坦有梦德”' } };
      if (c.now(42)) return { kind: 'doing', step: { text: '去盗贼基地最底层找梦德族长', where: at(11107, 24, 6, '梦德族长'), tip: '基地入口在 100(443,127)，对盗贼说“在卡坦有梦德”' } };
      if (c.now(41)) return { kind: 'doing', step: { text: '出玄黄找姆哈萨问竖琴的事', where: at(100, 346, 356, '姆哈萨') } };
      if (c.level < 70) return { kind: 'locked', step: { text: '70 级以后进玄黄找威尔' } };
      if (c.floor === 11215 && c.inParty) return { kind: 'todo', step: { text: '先离队，再单独找威尔接风的竖琴任务', where: at(11215, 10, 10, '威尔'), tip: '收起伙伴后对话即可，布鲁顿可留在身上。' } };
      return { kind: 'todo', step: { text: '进玄黄一路走到最底层找威尔', where: inFloors(c, 11201, 11215) ? will : gate, tip: '入口守卫要 70 级、一个人进；可以带着布鲁顿接任务；6 楼看守人 11206(5,36) 另给风的手镯，可换风的使者的武器' } };
    },
  },
  {
    // genout/quiz.create：A、B 栋均通往 810，C 栋通往 850。30、50、70 级分别买 A、B、C 卷。
    id: 'l44', title: '猜谜三兄弟的家（44 号）', level: 50,
    state: (c) => {
      if (c.end(44)) {
        const reward='宠物金布伊，带着它再找伊那多办理大师认定';
        if ((c.floor===810 || c.floor===850) && (c.ownItems??c).has('道具交换卷'))
          return {kind:'done',reward,step:{text:'可选：离开前找兹奇换随机奖品，交换卷下线消失',where:at(c.floor,27,16,'兹奇')}};
        return {kind:'done',reward};
      }
      const route=towerRoute(c);
      if(route) return route;
      if (c.has('猜谜专家的会员证') && c.now(44)) return {kind:'doing',step:{text:'会员证交给伊那多',where:at(c.floor,28,16,'伊那多')}};
      return {kind:'doing',step:{text:'找魁司领会员证',where:at(c.floor,29,16,'魁司'),tip:'背包和宠物栏各留一格。'}};
    },
  },
  {
    // 47 号（quiz/equiz_02、wpm_810/830/850_28_13、quz_812_28_14、equiz_04）：做完 44 号后，带金布伊找伊那多再拿会员证（接 47）
    // → 12 楼男孩子(28,13) 放进猜谜大师认定场 812 → 猜谜大师(28,14) 答题给谜之箱子 → 大师的弟子 812(32,24) 给宠物左迪洛斯（结 47）
    id: 'l47', title: '猜谜大师认定（47 号）', level: 30,
    state: (c) => {
      const top = c.floor===850 || c.floor===810 ? c.floor : c.level>=70 ? 850 : 810;
      if (c.end(47)) return { kind: 'done', reward: '宠物左迪洛斯' };
      if (!c.end(44)) return { kind: 'locked', step: { text: '先做猜谜三兄弟的家（44 号）' } };
      if (c.now(47) || c.has('猜谜专家的会员证') || c.has('谜之箱子') || c.pets.some(p=>p.petId===12 || p.name==='金布伊')) {
        const route=towerRoute(c);
        if(route) return route;
      }
      if (c.has('谜之箱子') && c.floor!==812) return {kind:'doing',step:{text:'带谜之箱子找男孩子返回认定场',where:at(top,28,13,'男孩子')}};
      if (c.has('谜之箱子')) return { kind: 'doing', step: { text: '谜之箱子交给大师的弟子', where: at(812, 32, 24, '大师的弟子') } };
      // 伊那多给会员证那段是 MESSAGE 类型带 EventNo 47（equiz_02 第 3 段），npc_exchangeman.c 会顺手记上 47 号进行中；拿着会员证也当接了，保险
      if (c.now(47) && c.floor !== 812 && !c.has('猜谜专家的会员证')) return itemNeed(c, '猜谜专家的会员证', c.pets.some(p => p.petId ? p.petId === 12 : p.name === '金布伊') ? at(top, 28, 16, '伊那多') : undefined, '带金布伊找伊那多可再领会员证')!;
      if (c.now(47) || c.has('猜谜专家的会员证')) return c.floor === 812
        ? { kind: 'doing', step: { text: '答一道原题或快速通过，拿谜之箱子', where: at(812, 28, 14, '猜谜大师') } }
        : { kind: 'doing', step: { text: '找 12 楼的男孩子进猜谜大师认定场', where: at(top, 28, 13, '男孩子'), tip: '要带着会员证；重新进三兄弟的家还得买入场卷' } };
      const kim = c.pets.find(p => p.petId ? p.petId === 12 : p.name === '金布伊');
      if (!kim) return { kind: 'locked', step: { text: '带上 44 号给的金布伊' } };
      return { kind: 'todo', step: { text: '带金布伊找伊那多', where: at(top, 28, 16, '伊那多'), tip: '刚领到金布伊就再对话一次。已离开才需要重新买票上楼。' } };
    },
  },
  {
    id: 'lfeast', title: G + '赛尔的委托：白熊的牙（能反复做）', level: 60,
    state: (c) => {
      const sai = at(4000, 96, 62, '赛尔');
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (c.has('赛家的气力药')) return {kind:'done',reward:'已拿到赛家的气力药，再接委托前请先用掉或寄存。'};
      if (!c.has('赛尔的委托书')) return {kind:'todo',step:{text:'先找卡鲁它那村的赛尔领委托书',where:sai}};
      if (c.has('白熊的牙')) return {kind:'doing',step:{text:'把白熊的牙和委托书交给赛尔',where:sai,tip:'预留三格背包。'},reward:'赛家的气力药三瓶，全队人物回满气力，二转起普通野外捕捉率提高5个百分点'};
      return shellNeed(c) ?? {kind:'doing',step:{text:'带委托书和贝壳去加鲁卡找白熊卡莉',where:at(200,60,443,'卡莉'),tip:'主角带上贝壳才能听懂卡莉说话。'}};
    },
  },
  {
    // sa70/evening：哈尔利 3000(112,65) 给委托信 → 萨姆吉尔的医生 1005(11,13) 给爱困草（genout/msg_1005_11_13）
    // → 咍罗山的医生 20105(16,20) 磨成药粉 → 回哈尔利换安眠药
    id: 'levening', title: G + '哈尔利的安眠药（能反复做）', level: 50,
    state: (c) => {
      const har = at(3000, 112, 65, '哈尔利');
      if (c.has('研磨好的药粉')) return itemNeed(c, '哈尔利的委托信', har, '哈尔利可再给委托信') || { kind: 'doing', step: { text: '药粉交给加加村的哈尔利换三份安眠药', where: har, tip: '药粉和哈尔利的委托信都带着' } };
      if (c.has('爱困草')) return { kind: 'doing', step: { text: '找咍罗山的医生磨药', where: at(20105, 16, 20, '咍罗山的医生') } };
      if (c.has('哈尔利的委托信')) return { kind: 'doing', step: { text: '去萨姆吉尔找医生要爱困草', where: at(1005, 11, 13, '萨姆吉尔的医生') } };
      if (c.has('安眠药')) return { kind: 'done', reward: '安眠药 ×3（让敌人睡 10 回合左右）' };
      return { kind: 'todo', step: { text: '找加加村的哈尔利', where: har } };
    },
  },
  {
    // sa70/coin：皮洛 3300(65,68)（做完成人仪式）给断掉的钥匙 → 造斧专家哈恩 20508(12,11) 修好 → 回皮洛换回魂之玉
    id: 'lcoin', title: G + '皮洛的钥匙（能反复做）', level: 50,
    state: (c) => {
      const piro = at(3300, 65, 68, '皮洛');
      if (c.has('修好的钥匙')) return { kind: 'doing', step: { text: '还钥匙给皮洛换两颗回魂之玉', where: piro } };
      if (c.has('断掉的钥匙')) return { kind: 'doing', step: { text: '找造斧专家哈恩修钥匙', where: at(20508, 12, 11, '造斧专家哈恩') } };
      if (c.has('回魂之玉')) return { kind: 'done', reward: '回魂之玉 ×2（气绝时回 600 耐久）' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      return { kind: 'todo', step: { text: '找乌鲁力村的皮洛', where: piro } };
    },
  },
  {
    // sa70/beers：阿喇吉 1000(117,101) 给酸坏的水果酒 → 塔姆塔姆的布鲁斯 3100(55,89) 给花卉用小铲子 → 带铲子在吉鲁岛 300(55~190,197~328)
    // 打 80 级的酿酒花掉香味扑鼻的花（遇敌组要带铲子才出）→ 布鲁斯换高级烧酒 → 阿喇吉换酩酊草。
    // 走香普尔山山洞哥达分支时，用发酵完成的水果换普通魅力橘子。
    id: 'lbeers', title: G + '阿喇吉的酒（能反复做）', level: 80,
    state: (c) => {
      const ara = at(1000, 117, 101, '阿喇吉'), bru = at(3100, 55, 89, '布鲁斯');
      const target = ((c.sidequest ?? 0) >>> 14) & 7;
      if (target) {
        const count = c.count('香味扑鼻的花');
        if (!c.has('花卉用小铲子')) return { kind:'doing', step:{ text:'回阿喇吉处取回小铲子', where:ara } };
        return { kind:'doing', step: count >= target
          ? { text:`交${target}朵花，换${target * 3}份酩酊草`, where:ara, tip:'铲子会收回，多余的花留在背包。' }
          : { text:`击败酿酒花，收集香味扑鼻的花（${count}/${target}），采够即停`, where:at(300,156,296,'吉鲁岛酿酒花出没处'), alternate:ara, tip:'每朵换3份酩酊草。回阿喇吉处可退铲子，保留已采的花。' } };
      }
      if (c.has('发酵完成的水果')) return { kind: 'doing', step: { text: '把发酵完成的水果交给阿喇吉，换三颗魅力橘子', where: ara } };
      if (c.has('高级烧酒')) return { kind: 'doing', step: { text: '交高级烧酒换三份酩酊草', where: ara } };
      const guard=at(8231,41,7,'走哥达路线');
      if (c.has('酸坏的水果酒') && (c.floor===8231||c.floor===8232))
        return {kind:'doing',step:{text:'带酸酒通过警卫，单挑哥达拿水果',where:c.floor===8231?guard:at(8232,25,24,'哥达')}};
      if (c.has('酸坏的水果酒') && c.has('花卉用小铲子')) return c.has('香味扑鼻的花')
        ? { kind: 'doing', step: { text: '花和酒交给布鲁斯', where: bru } }
        : { kind: 'doing', step: { text: '去吉鲁岛打酿酒花拿香味扑鼻的花', where: at(300, 156, 296, '吉鲁岛酿酒花出没处'), tip: '带酒和铲子击败80级酿酒花必得，收齐即停。' } };
      if (c.has('酸坏的水果酒')) return { kind: 'doing', step: { text: '布鲁斯酿酒换酩酊草，或挑战哥达换魅力橘子', where: bru, alternate: guard } };
      if (c.has('酩酊草')) return { kind: 'done', reward: '酩酊草 ×' + c.count('酩酊草') + '（合成素材）' };
      return { kind: 'todo', step: { text: '找萨姆吉尔的阿喇吉', where: ara } };
    },
  },
  {
    // sa70/holy：克雷 3100(56,34)；咍罗山 20105(25,20) 的光之圣石是 100 级的战斗（holypk.arg，enemy 2254），打赢掉碎片 → 克雷换光之石
    id: 'lholy', title: G + '克雷的光之石（能反复做）', level: 100,
    state: (c) => {
      const kre = at(3100, 56, 34, '克雷');
      const pieces = c.count('光之圣石的碎片');
      if (pieces) return { kind:'doing', step:{ text:`带回${pieces}块碎片，最多换${pieces * 3}颗光之石`, where:kre, alternate:at(20105,25,20,'继续挑战光之圣石'), tip:'可连打，每胜一块。每颗光之石占一格，背包装不下的部分保留碎片。' } };
      if (c.has('光之石')) return { kind: 'done', reward: '光之石 ×' + c.count('光之石') + '（单体每回合回 50 气力，3 回合）' };
      return { kind: 'todo', step: { text: '去咍罗山打光之圣石拿碎片', where: at(20105, 25, 20, '光之圣石'), tip: '光之圣石100级。可连续挑战，每胜一块碎片，回克雷处每块换三颗光之石。' } };
    },
  },
  {
    // sa70/collect：史比 2000(67,93) 和哈尔利 3400(63,43) 同一份脚本。
    // 近藏的棍棒 + 合成弓箭8/合成投掷斧头8/合成回旋标8/合成石8 → 乱射弓；愿藏的斧头 + 合成斧头8/合成枪8/合成棍棒8/合成爪8 → 双尖枪
    id: 'lcollect', title: '史比的武器收集（能反复做）', level: 50,
    state: c => {
      const spi=c.floor===3400?at(3400,63,43,'哈尔利'):at(2000,67,93,'史比');
      const bow=['近藏的棍棒','合成弓箭 8','合成投掷斧头 8','合成回旋标 8','合成石 8'];
      const spear=['愿藏的斧头','合成斧头 8','合成枪 8','合成棍棒 8','合成爪 8'];
      const flags=c.sidequest??0;
      const has=(n:string)=>c.has(n) && (!c.equipped?.(n) || c.count(n)>1);
      const route=(flags&64)?spear:(flags&32)?bow:spear.every(has)?spear:bow.every(has)?bow:null;
      if(!route) {
        if((flags&384)===384) return {kind:'done',reward:'乱射弓、双尖枪均已兑换，可重新交付。'};
        return {kind:'todo',step:{text:flags&128?'找工匠追踪双尖枪':flags&256?'找工匠追踪乱射弓':'找史比选择收集远程或近战武器',where:spi,tip:'3转换双尖枪，6转换乱射弓。分别附混迷和毒雾精灵，均为4级。每套交五件背包未穿戴的基础版，带精灵变体不能交。'}};
      }
      const worn=route.find(n=>c.equipped?.(n)&&c.count(n)===1);
      if(worn) return {kind:'doing',step:{text:'还差：'+worn+'，请从装备栏卸到背包',tip:'已装备的武器不能交，不用再打或加工。'}};
      const stored=route.find(n=>!c.has(n)&&c.compHas?.(n));
      if(stored) return itemNeed(c,stored)!;
      if(!has(route[0])) return {kind:'doing',step:{text:'打败'+route[0].slice(0,2)+'取得'+route[0],where:route===bow?at(200,479,507,'想成为山贼的近藏'):at(100,472,297,'坏心眼的愿藏'),tip:'追踪后战胜必掉。'}};
      const missing=route.filter(n=>!has(n));
      if(missing.length) return craftBaseGear(c,missing,5);
      const need=route===bow?6:3;
      if((c.trans??0)<need) return {kind:'locked',step:{text:'材料齐了，'+need+'转可换'+(route===bow?'乱射弓':'双尖枪'),tip:'保留这五件武器，或找史比改追踪另一套。'}};
      return {kind:'doing',step:{text:'交五件背包武器换'+(route===bow?'乱射弓':'双尖枪'),where:spi,tip:'只收背包未穿戴的基础版，带精灵变体不能交。'}};
    },
  },
  {
    // 凯丽只核对服务端获得记录，不移除宠物。
    id: 'lcrisis', title: '凯丽的邦洛洛克斯（能反复做）', level: 50,
    state: c => {
      const flags=c.sidequest??0, kelly=at(2000,64,77,'凯丽');
      if ((flags&16) || c.ownItems?.has('铁壁之石')) return {kind:'done',reward:'铁壁之石（复活己方单体并回复500耐久），凯丽处每颗3000石币补购。'};
      if ((flags&512) || c.carriedPets?.some(p=>p.petId===331)) return {kind:'doing',step:{text:'凭邦洛洛克斯图鉴找凯丽领铁壁之石',where:kelly,tip:'不需要带宠物，也不会收走。'}};
      if (!c.has('龙的魅力之笛')) return {kind:'todo',step:{text:'找守护者领取龙的魅力之笛',where:at(20801,13,63,'守护者'),tip:'捕获邦洛洛克斯后，找凯丽领铁壁之石，不收宠。'}};
      return {kind:'doing',step:{text:'带笛子去龙的巢穴六楼捕获邦洛洛克斯',where:at(20806,25,21,'邦洛洛克斯出没处'),tip:'请为主角留一个宠位。'}};
    },
  },
  {
    // sa70/dance：莉儿 1000(63,43) 收贝鲁卡的皮毛、贝鲁伊卡的皮毛（加鲁卡南边 200(150~237,791~964) 的贝鲁卡 14~20 级掉）
    // 和格鲁西斯的皮毛（吉鲁岛 300 的格鲁西斯 40~43 级掉），换莉儿的爱心糖果
    id: 'ldance', title: '莉儿的爱心糖果（能反复做）', level: 45,
    state: c => {
      const lil=at(1000,63,43,'莉儿');
      const need=['贝鲁卡的皮毛','贝鲁伊卡的皮毛','格鲁西斯的皮毛'].filter(n=>!c.has(n));
      if(!need.length) return {kind:'doing',step:{text:'三张皮毛交给莉儿，背包留三格',where:lil}};
      if(!((c.sidequest??0)&8)) {
        if(c.has('莉儿的爱心糖果')) return {kind:'done',reward:'爱心糖果三份，解除异常。再找莉儿可重做。'};
        return {kind:'todo',step:{text:'找莉儿接舞衣委托，换三份爱心糖果',where:lil}};
      }
      const where=need[0]==='格鲁西斯的皮毛'?at(300,200,300,'吉鲁岛格鲁西斯'):at(200,198,840,'加鲁卡南部虎群');
      return {kind:'doing',step:{text:'还差'+need.join('、'),where,tip:'击败对应怪物必得皮毛，本区打够自动停止。'}};
    },
  },
  {
    // sa70/romance：契雷多 1300(62,44) 收合成爪 7 给挖珊瑚用的爪 → 泪之海海底 817(142~163,69~83) 带着爪会遇 50 级珊瑚奇格拉，掉鲜艳的红珊瑚 → 换家传的烤香菇。
    // 泪之海海底从加鲁卡南岸 200(100~104,1021) 下去
    id: 'lromance', title: '契雷多的红珊瑚（能反复做）', level: 55,
    state: (c) => {
      const chi = at(1300, 62, 44, '契雷多');
      // romance1 首先检查本人携带的烤香菇，会盖过换爪和交珊瑚的对白。
      if ((c.ownItems ?? c).has('家传的烤香菇')) {
        const active=c.has('鲜艳的红珊瑚')||c.has('挖珊瑚用的爪')||c.has('合成爪 7');
        if (active || c.coral===false) return {kind:active?'doing':'todo',step:{text:'先寄存主角背包里的家传的烤香菇',tip:'携带烤香菇时契雷多只会闲聊，不能换爪或交珊瑚。'}};
        if (!c.coral) return {kind:'done',reward:'家传的烤香菇（回 1000 耐久左右）'};
      }
      if (c.has('鲜艳的红珊瑚')) {
        const claw = itemNeed(c, '挖珊瑚用的爪', undefined, '先检查伙伴和仓库。原爪遗失时先寄存珊瑚，再用合成爪 7 换爪，取回珊瑚后一起交付。'); if (claw) return claw;
        return { kind: 'doing', step: { text: '红珊瑚交给契雷多', where: chi, tip: '鲜艳的红珊瑚和挖珊瑚用的爪都带着' } };
      }
      if (c.has('挖珊瑚用的爪')) return { kind: 'doing', step: { text: '去泪之海海底打珊瑚奇格拉', where: at(817, 152, 76, '泪之海海底珊瑚区'), tip: '从加鲁卡南岸 (102,1021) 下海。主角带挖珊瑚用的爪，背包留一格。在珊瑚区开启原地遇敌，打赢必得一份，拿到自动停止。' } };
      if (c.coral && !c.has('合成爪 7')) return { kind:'done', reward:'家传的烤香菇，已永久解锁全队加工采购和配方收藏' };
      if (c.equipped?.('合成爪 7') && c.count('合成爪 7')===1) return { kind:'doing', step:{ text:'先把合成爪 7 从装备栏卸到背包，再找契雷多' } };
      if (c.has('合成爪 7')) return { kind:'doing', step:{ text:'带合成爪 7 找契雷多换挖珊瑚用的爪', where:chi, tip:'只收背包里无附加精灵的基础版合成爪 7，带精灵变体不能交。' } };
      if (c.compHas('合成爪 7')) return itemNeed(c, '合成爪 7')!;
      if (c.pure80 && (c.trans??0)<2) return {kind:'locked',step:{text:'自行加工合成爪 7 需 2 转，已有基础版可直接交',tip:'也可向伙伴取回无附加精灵的合成爪 7，放主角背包后交给契雷多。'}};
      const ingredients = ['猛兽的牙','硬的壳'];
      const missing = ingredients.filter(name => !c.has(name) && !c.compHas(name));
      const tip = '首通永久解锁全队加工采购和配方收藏。猛兽的牙、硬的壳各一份放主角背包，用宠物加工无附加精灵的基础版「合成爪 7」（带精灵变体不能交），必定成功。';
      if (missing.length) return { kind:'todo', step:{ text:'到霍特尔村买' + missing.join('、'), where:at(1300,56,55,'特产品贩卖员'), tip } };
      const held = ingredients.filter(name => !(c.ownItems??c).has(name));
      if (held.length) return {kind:'doing',step:{text:'先从伙伴取回'+held.join('、')+'，再加工合成爪 7',tip}};
      return { kind:'doing', step:{ text:'用宠物加工合成爪 7，再交给契雷多', tip } };
    },
  },
  {
    // sa70/sleep：猎宠者 1200(50,31) 给海主人爱吃的草 → 带着草去奇努伊的海底通路 31401，会遇到 80 级百年海主人，掉百年海主人的肉 → 换毒蛇的肉
    id: 'lsleep', title: '猎宠者的毒蛇肉（能反复做）', level: 80,
    state: (c) => {
      const hun = at(1200, 50, 31, '猎宠者');
      const own = c.ownItems ?? c;
      const eligible = (c.trans ?? 0)>2 || (c.trans===2 && c.level>=80);
      if (c.hunter===1 && eligible) return { kind:'doing', step:{ text:'找猎宠者补领 1 级伊古雷', where:hun, tip:'给主角留一个空宠位，无需重打。' } };
      if (own.has('百年海主人的肉')) return { kind:'doing', step:{ text:'带肉和诱饵交给柯尔克村的猎宠者', where:hun, tip:'肉和海主人爱吃的草会一起交出，给主角留一个空宠位。' } };
      if (own.has('海主人爱吃的草')) return { kind:'doing', step:{ text:'去奇努伊的海底通路打百年海主人', where:at(31401,61,19,'奇努伊的海底通路'), tip:'从萨伊那斯（666,235）进入海底通路。主角带草并留一格，在此原地遇敌，20% 出现，胜利必得一份后停止。' } };
      if (c.hunter===1) return {kind:'doing',step:{text:'伊古雷已保留，二转80级起找猎宠者补领',where:hun,tip:'不影响转生，之后无需重新狩猎。'}};
      if (c.hunter===3) return {kind:'done',reward:'毒蛇的肉和 1 级伊古雷，已开放来吉卡补抽。重复狩猎只换毒蛇的肉。'};
      return { kind:'todo', step:{ text:'找柯尔克村的猎宠者领取诱饵',where:hun,tip:'二转推荐，自愿参加。首次完成奖励一只 1 级伊古雷，二转80级起领取，提前完成可补领。' } };
    },
  },
  {
    // sa70/treasure：凯拉斯 1000(31,69) 收泪之海海底 5 个宝箱里的东西（黄金图腾像、古老的勾玉、传说的竖琴、金砂、透明的水晶）换随机首饰。
    // 宝箱要宝箱钥匙开（817 的多尔克/史比特 40~50 级等掉），开过的宝箱会挪到别处（treasure2~6.arg 的 NPCPOINT）
    id: 'ltreasure', title: '凯拉斯的沉船宝藏（能反复做）', level: 65,
    state: (c) => {
      const kai = at(1000, 31, 69, '凯拉斯');
      const box: [string, Where][] = [
        ['黄金图腾像', at(817, 148, 26, '宝箱')], ['古老的勾玉', at(817, 148, 35, '宝箱')], ['传说的竖琴', at(817, 153, 44, '宝箱')],
        ['金砂', at(817, 242, 72, '宝箱')], ['透明的水晶', at(817, 237, 98, '宝箱')],
      ];
      const own = c.ownItems ?? c, flags = c.sidequest ?? 0;
      const turn = c.trans ?? 0, modern = turn >= 3;
      const miss = box.filter(([n]) => !own.has(n));
      const done = c.wreckDone || (flags & 2);
      if (done && !(flags & 1) && miss.length) return {kind:'done',reward:modern
        ?'全队装备查询、职业筛选和转生提醒已永久开启。可再次寻宝，随机换一件饰品。'
        :'已完成。三转后自动开启全队装备查询、职业筛选和转生提醒。'};
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (!miss.length && turn<2) return {kind:'locked',step:{text:'五宝已齐，二转后再交给凯拉斯',tip:'请保留五件宝物。二转可换静心手环。'}};
      const gift = modern ? '和弦的首饰、力击之戒、静心手环中随机一件。' : '二转只会获得静心手环。';
      const unlock = modern && (done || c.gearLookup) ? '全队装备查询已开启。' : (modern?'首次完成后':'完成并达到三转后')+'永久解锁全队装备查询、职业筛选和转生提醒。';
      // 打钥匙、开箱仍按本人缺口。五宝已凑齐时，前往先从同行伙伴取回缺件，再由本人确认交付。
      if (miss.length && turn>=2 && miss.every(([name])=>c.has(name))) {
        return unequipForDelivery(c, ['传说的竖琴']) || {kind:'doing',step:{
          text:'取回伙伴身上的宝物，交五宝（本人已有 '+(box.length-miss.length)+'/5）',where:kai,
          tip:'前往时取回'+miss.map(([name])=>name).join('、')+'。若伙伴已装备，请先卸下。'+gift+unlock}};
      }
      if (!miss.length) return unequipForDelivery(c, ['传说的竖琴']) || {kind:'doing',step:{text:modern?'交五宝，随机换一件饰品':'交五宝换静心手环',where:kai,tip:gift+unlock}};
      if (modern && !(flags & 1))
        return {kind:'todo',step:{text:'找凯拉斯开始沉船寻宝',where:kai,tip:'三转推荐，自愿。'+gift+unlock}};
      const keys = own.count?.('宝箱钥匙') ?? c.count('宝箱钥匙');
      if (keys < (modern ? miss.length : 1)) return {kind:modern || miss.length<5?'doing':'todo',step:{
        text:'在海底打宝箱钥匙（'+keys+'/'+miss.length+'）',where:at(817,152,76,'泪之海海底'),
        tip:'加鲁卡南岸（102,1021）入海。打多尔克、史比特等，'+(modern?'每胜一把，够用即停。':'二转起可交五宝，三转起接委托可必掉钥匙。')}};
      const points = c.wreckBoxes ?? [];
      const boxes = miss.map(([name,w]) => {
        const i = box.findIndex(([n]) => n===name)*2;
        return {name,where:points[i] && points[i+1] ? at(817,points[i],points[i+1],'宝箱') : w};
      });
      const dist = (w:Where) => Math.hypot(w.x-c.x,w.y-c.y);
      if (c.floor===817) boxes.sort((a,b)=>dist(a.where)-dist(b.where));
      const {name,where} = boxes[0];
      return {kind:'doing',step:{text:'开宝箱拿'+name+'（还差 '+miss.length+' 样）',where,tip:'每箱一把钥匙，重复开不扣。深处怪物较强，出发前检查队伍状态。'}};
    },
  },
  {
    // sa70/true：迪克 1400(94,73)（做完成人仪式）提供治愈之水，狩猎两种肉
    // 去奇努伊 6000(62,53) 打 80 级尊尼（true2.arg，打赢收三种材料给特效药）→ 迪克换疯狂药草
    id: 'ltrue', title: '迪克的特效药（能反复做）', level: 80,
    state: medicineRoute,
  },

  // ───────────── 第二个岛（加鲁卡） ─────────────
  {
    // 39 号（jaruga/event/ruri*）：拉鲁 3413(16,18)（做完成人仪式）接 39 给拉鲁的项链 → 伊布 200(158,1005) 给雅哈奴的日记
    // → 琉璃洞窟入口 200(359,671) 要 65 级、不能组队 → 3 楼大地的审判 21003(34,10) 认 39 号进行中放行 → 最底层女神蒂亚特 21015(10,8)
    // 收日记和项链给大地的羁绊（结 39）。洞里怪 53~66 级
    id: 'l39', title: G + '琉璃洞窟的女神（39 号）', level: 65,
    state: (c) => {
      const gate = at(200, 359, 671, '琉璃洞窟入口守卫');
      if (c.end(39)) return { kind: 'done', reward: '大地的羁绊 [地]（防 +5 魅 +3），魅力 +1' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (c.now(39)) {
        if (!c.has('拉鲁的项链')) return { kind: 'doing', step: { text: '项链丢了，回拉鲁那再要一条', where: at(3413, 16, 18, '拉鲁') } };
        if (!c.has('雅哈奴的日记')) return { kind: 'doing', step: { text: '找伊布拿雅哈奴的日记', where: at(200, 158, 1005, '伊布') } };
        if (c.level < 65) return { kind: 'doing', step: { text: '练到 65 级再进琉璃洞窟', place: '加鲁卡' } };
        return { kind: 'doing', step: { text: '进琉璃洞窟，到最底层找女神蒂亚特', where: inFloors(c, 21001, 21015) ? at(21015, 10, 8, '女神蒂亚特') : gate, tip: '一个人进（不能组队）；带着大地之羽能在最底层开大袋子或小袋子拿武器' } };
      }
      return { kind: 'todo', step: { text: '找拉鲁听雅哈奴的故事', where: at(3413, 16, 18, '拉鲁'), tip: '拉鲁的家从加鲁卡 200(229,988) 进' } };
    },
  },
  {
    // 46 号（jaruga/event/hekisei*）：水的使者 3400(63,72) 65 级以上、做完 39/40/42 其中一个才接。
    // 要三样：深蓝色石头（吉鲁岛地下3楼 30305 的 80 级怪掉）、群青的水（吉鲁的海底通道 31302(27,31) 菲伊给）、
    // 两样带到碧青 15 楼 → 过水苍 15 楼一路往上到水苍 8 楼 21308，过门见贤者(20,3) 换碧青水晶 → 回碧青 15 楼女神艾妮基 21215(25,30) 换水的戒指（结 46）。
    // 碧青入口 200(73,696) 要 65 级、做完成人仪式。碧青、水苍里怪 55~65 级
    id: 'l46', title: G + '碧青与水苍的水晶（46 号）', level: 80,
    state: (c) => {
      const gate = at(200, 73, 696, '碧青入口守卫');
      const inside = inFloors(c, 21201, 21215) || inFloors(c, 21301, 21315);
      if (c.end(46)) return { kind: 'done', reward: '水的戒指 [水]（魅 +3），魅力 +1' };
      if (c.has('碧青水晶')) return { kind: 'doing', step: { text: '碧青水晶交给碧青 15 楼的女神艾妮基', where: inside ? at(21215, 25, 30, '女神艾妮基') : gate } };
      if (c.now(46)) {
        const need = ['深蓝色石头', '群青的水'].filter((n) => !c.has(n));
        if (need[0] === '深蓝色石头') return { kind: 'doing', step: { text: '去吉鲁岛地下 3 楼打怪拿深蓝色石头', where: at(30305, 30, 30, '地下3楼'), tip: '那边怪 80 级以上；吉鲁岛带路可能找不到，自己过去' } };
        if (need[0] === '群青的水') return { kind: 'doing', step: { text: '去吉鲁的海底通道找菲伊要群青的水', where: at(31302, 27, 31, '菲伊') } };
        return { kind: 'doing', step: { text: '进碧青到 15 楼，转进水苍一路往上找贤者', where: inside ? at(21308, 20, 3, '贤者') : gate, tip: '碧青 15 楼和水苍 15 楼相通，水苍 8 楼的门要带着两样东西才让过' } };
      }
      if (!c.end(39) && !c.end(40) && !c.end(42)) return { kind: 'locked', step: { text: '先做完琉璃洞窟（39 号）或玄黄（41、42 号）' } };
      if (c.level < 65) return { kind: 'locked', step: { text: '65 级以后找奇喀喀村的水的使者' } };
      return { kind: 'todo', step: { text: '找奇喀喀村的水的使者', where: at(3400, 63, 72, '水的使者') } };
    },
  },
  {
    // 136 号（sa60/tear）：夕姬 200(106,1011) 只在晚上（TIME=0）、80 级以上、做完成人仪式才理人。
    // 夕姬给白星女戒 → 泪之海海底 817(189,513) 的入口进海底洞窟 8027，洛林换克斯林首饰 → 回夕姬换洛林的信
    // → 同一个入口进 8028 洛林，被传到 8029，带着不可思议的贝壳跟 140 级杰夫打（tear2.arg）→ 打赢进 8015 破帽子拿白星男戒
    // → 晚上交夕姬，换 5 颗泪之石（结 136）。817 去 (189,513) 要穿过 120~140 级的海域
    id: 'l136', title: G + '夕姬的眼泪（136 号）', level: 130,
    state: (c) => {
      const yuki = at(200, 106, 1011, '夕姬');
      const air = c.floor===200 && !c.has('鱼鳃草') ? at(200,100,1018,'老渔民（领鱼鳃草）') : undefined;
      const night = '本转完成成人仪式且达到80级，右上角日月钟显示月亮时重新与石像交谈，可点日月钟切换夜晚';
      if (c.end(136)) return { kind: 'done', reward: '泪之石 ×5（用了能提升基本能力）' };
      if (!c.end(4)) return { kind: 'locked', step: { text: '先做完成人仪式' } };
      if (c.has('白星．男戒') && c.has('洛林的信')) return unequipForDelivery(c, ['白星．男戒']) || { kind: 'doing', step: { text: '晚上把男戒和信交给夕姬', where: yuki, tip: night } };
      if (c.has('洛林的信')) {
        if (c.floor !== 8015) { const need = shellNeed(c); if (need) return need; }
        if (c.floor === 8029) return { kind: 'doing', step: { text: '跟杰夫打一场', where: at(8029, 5, 11, '杰夫'), tip: '硬仗：杰夫 140 级、成长 6；先满级并准备转生强宠；要带着不可思议的贝壳才肯打' } };
        if (c.floor === 8015) return { kind: 'doing', step: { text: '翻破帽子', where: at(8015, 10, 7, '破帽子') } };
        return { kind: 'doing', step: { text: '带着信回海底洞窟找洛林', where: at(8028, 10, 7, '洛林'), alternate:air, tip: '海底入口（189,513），带不可思议的贝壳。鱼鳃草效果已过要重新吃。' } };
      }
      if (c.has('克斯林首饰')) return unequipForDelivery(c, ['克斯林首饰']) || { kind: 'doing', step: { text: '晚上把首饰拿给夕姬看', where: yuki, tip: night } };
      if (c.has('白星．女戒')) return unequipForDelivery(c, ['白星．女戒']) || { kind: 'doing', step: { text: '去泪之海海底的洞窟找洛林', where: at(8027, 10, 7, '洛林'), alternate:air, tip: '先向加鲁卡老渔民（100,1018）领鱼鳃草吃下，再从（102,1021）下海。洞口（189,513），沿途有120～140级的怪。' } };
      if (c.level < 80) return { kind: 'locked', step: { text: '80 级以后晚上找夕姬' } };
      return { kind: 'todo', step: { text: '晚上与加鲁卡南岸的夕姬石像交谈', where: yuki, tip: night + '；后面要打 140 级的杰夫，先满级并准备转生强宠再做' } };
    },
  },
];
