import type { Ctx } from './quest.ts';

// 同一条委托可能跨多个事件。只在接到对应阶段时提醒，登录同步不重放。
export const prepStarts: Record<number, string> = {
  3:'e3', 4:'e4', 6:'g6', 9:'e9', 13:'e13', 15:'e15', 16:'e16', 17:'g17', 18:'g18', 20:'g20', 27:'lj27', 28:'lj28', 32:'ls32', 35:'m35', 39:'tearth', 40:'tfire', 41:'twind', 44:'l44', 45:'ls45',
  46:'twater', 63:'lb63', 64:'lb64', 69:'tmaley', 72:'tpet2', 82:'ld82', 88:'ld88', 92:'ld92', 98:'ld98', 110:'lf110', 113:'lf113', 124:'lf116',
  125:'ly125', 126:'lh126', 133:'m133', 145:'tjob', 146:'tjob', 147:'tjob', 170:'m170',
  165:'lj165', 171:'lf171', 175:'t175', 177:'tpet2', 187:'lr187', 188:'lr188', 189:'lr189', 190:'lr190',
};

// 清单只读全队可用物品和宠物，不参与前往、取物或交付判定。
export function preparation(id: string, c: Ctx): string {
  const item = (name: string, qty = 1) => name + ' ' + Math.min(c.count(name), qty) + '/' + qty;
  const items = (...names: string[]) => names.map(n => item(n)).join('、');
  const pet = (name: string, template?: number) => {
    const found = c.pets.find(p => template && p.petId ? p.petId === template :
      p.name === name || (name === '克克洛斯' && p.name === '材料克克洛斯'));
    return name + (found ? ' 1/1' : ' 0/1');
  };
  const pets = (...names: string[]) => names.map(n => pet(n)).join('、');
  const shell = '不可思议的贝壳';
  switch (id) {
    case 'e15': return '两次委托　' + pet('鲁尼帖斯', 74) + ' → ' + pet('贝鲁卡', 191) +
      '\n萨伊那斯北部、加鲁卡南部各抓一只。人物满16级可连续和博士对话，分两次交。';
    case 'e16': return '第二次委托　' + pet('贝鲁卡', 191) + '（加鲁卡南部）';
    case 'm35': case 'm35repeat': {
      const repeat = id === 'm35repeat';
      const first = repeat ? pets('火鸡', '奇宝') : pets('加格', '邦恩吉');
      const last = repeat ? pets('霍尔克', '克克洛斯') : pets('克邦凯斯', '加克拉');
      return (c.has('火难的戒指') || c.equipped('火难的戒指') || c.compHas('火难的戒指')
        ? '首批已交　带火难的戒指再交' : '先交　' + first + '\n拿到戒指后再交　') + last;
    }
    case 'm170': {
      const order = c.memo('老乌力神委托书').map(s => s.replace(/\s/g, '').match(/^寻找(?:(\d)只|([\d、]+)级)(乌力斯坦|乌力)$/)).find(Boolean);
      if (!order) return (c.now(170) ? '' : item('乌力手环') + '。') + '每轮看新委托书选乌力或乌力斯坦，等级不限。';
      const n = order[1] ? Number(order[1]) : order[2].split('、').length;
      return n === 4 ? '' : order[3] + ' ' + Math.min(n, c.pets.filter(p => p.name === order[3]).length) + '/' + n;
    }
    case 'gmaren': return '先领加特利奴喜爱的食物，再去花田抓' + pet('卡特利奴', 524);
    case 'lsgai': return '先领富商的货物，再抓' + pet('巨大玛恩摩', 8);
    case 'lcrisis': return '带上　' + pet('邦洛洛克斯', 331);
    case 'e3': return '斧头交马提后再对话拿信，带信回亚姆亚姆处。';
    case 'g20': return '凯伊给花，吉德的儿子给母亲的发饰。交发饰后找沙拉拿给双亲的信。';
    case 'lj27': return '先领巴巴洛的许可证，再打阿斯玛鲁矿石换参加许可证。胜出后带回采掘权利书。';
    case 'lj28': return c.end(28) ? '' : '前五层各取一张答案，交给奇洛斯换智慧的结晶。留好结晶，领奖要用。';
    case 'lj165': return '蛇王给三颗蛇牙，换' + item('协议书', 3) + '。想拿火封印石另带' + item('女神之泪') + '。';
    case 'ls32': return '三轮都要先见之光，按顺序向村中老人领取，每轮交一份。';
    case 'tearth': return '进洞前带齐　' + items('拉鲁的项链', '雅哈奴的日记');
    case 'tfire': return c.now(40) ? item('不死鸟的羽毛[火]') : '先接仪式，再向山顶的不死鸟领取不死鸟的羽毛。';
    case 'twind': return c.now(42) ? item('风的竖琴 [风]') : '先接威尔和姆哈萨的委托，再到盗贼基地找梦德领风的竖琴。';
    case 'lb63': return '带上' + item(shell) + '。想领齐五份祝福，见龙王前先拿齐五种萨姆吉尔的勾玉。';
    case 'l136': return '提前带' + item(shell) + '。途中领女戒、首饰和洛林的信，最后带信和男戒见夕姬。';
    case 'm53': return '带齐四件信物　' + items('大地的羁绊[地]', '火的羽毛饰品[火]', c.has('风的锁[风]') ? '风的锁[风]' : '风的锁 [风]', '水的戒指[水]');
    case 'e4': return '仪式洞窟收集　' + item('仪的玉', 15);
    case 'e9': return c.end(11) ? '' : '先接齐霍特尔和卡坦的委托，再进盗贼基地取保护石。先交卡坦，再交霍特尔。';
    case 'e13': return '三件一起交　' + items('萨顿家的衣服', '萨顿家的斧头', '萨顿家的头盔');
    case 'g6':
      if (!c.end(6)) return item(shell, 2) + '。带两个交一个得特洛昆，只有一个交掉得呼拔拔。';
      if (!c.has(shell) || c.end(7) || c.has('乌力美的信')) return '';
      return '带着贝壳送信，途中取月光花，再带回乌力美的信。';
    case 'g17': return '先领龙的魅力之笛，再集齐　' + items('疾速的龙的玉', '刚气的龙的玉', '钢格的龙的玉');
    case 'g18': return '依次领取　斧头制作依赖书 → 哈恩的壶（装满水）→ 哈恩的斧头。不用提前买。';
    case 'gpara': return c.has('麻痹解药') ? '' : '先领克萨拉奇的竖琴，再收集' + item('逃走呼拔拔的骨', 3);
    case 'ljpil': return '一起交　' + items('邦奇诺的脚爪', '扬奇洛斯的手爪', '布鲁顿的牙');
    case 'ldance': return '一起交　' + items('贝鲁卡的皮毛', '贝鲁伊卡的皮毛', '格鲁西斯的皮毛');
    case 'lsyao': return c.has('特效药') ? '' : '迪克提供　' + items('治愈之水', '格尔顿的肉', '奇宝的肉');
    case 'l44': return '入场后打弟子拿参加券。会员证交伊那多领金布伊，原地再对话领认定用的会员证。';
    case 'l47': return c.has('猜谜专家的会员证') || c.has('谜之箱子') || c.floor === 812 ? '' :
      '向伊那多出示' + pet('金布伊', 12) + '，不收宠。';
    case 'ls45': return '先领结晶石，带着它收齐　' + items('地的宝珠', '水的宝珠', '火的宝珠', '风的宝玉');
    case 'lcollect': return '任选一套\n换弓　' + items('近藏的棍棒', '合成弓箭 8', '合成投掷斧头 8', '合成回旋标 8', '合成石 8') +
      '\n换枪　' + items('愿藏的斧头', '合成斧头 8', '合成枪 8', '合成棍棒 8', '合成爪 8');
    case 'ltreasure': {
      const treasures = ['黄金图腾像', '古老的勾玉', '传说的竖琴', '金砂', '透明的水晶'];
      const left = treasures.filter(n => !c.has(n)).length;
      return (left ? '先备' + item('宝箱钥匙', left) + '。' : '') + items(...treasures);
    }
    case 'lb64': return '收齐　' + items('岳之圣石', '涛之圣石', '岚之圣石', '炎之圣石') +
      '\n前三队发鲁乌、迪欧、加美，领了就交各自队长。炎之圣石用龙王的守护换。';
    case 'ly125': return c.end(125) ? '保留' + item(shell) + '，交宠换号角会收走布洛多多。' : '带上　' + item(shell) + '。沿途领签名板、巧克力、钥匙和飞龙蛋。阿谷拔给的布洛多多可直接交库沙达换号角。';
    case 'lh126': return c.floor === 60035 || c.floor === 60079 ? '' : [!c.has('调和的勾玉') && items('合成服 8', '合成爪 8', '合成防具 8'),
      !c.has('自然的勾玉') && pet('砂鲨', 785)].filter(Boolean).join('、');
    case 'm133': return c.has('海贼王之钥') || c.end(133) ? '' :
      '带上　' + item(shell) + '、' + pets('利则诺顿', '邦奇诺', '扬奇洛斯') + '\n另备一瓶伏特加或30万石币。';
    case 'ld82': return '雷尔胖用专用饲料，波波顿用肉食性饲料二号。动物园养的拉斯基由席格发放。';
    case 'ld88': return '带上' + item(shell) + '，打赢副园长巴克领小水怪，再去地下水路。';
    case 'ld92': return c.has('花贝项链') || c.has('真心项链') || c.now(91) || c.end(91) ? '' :
      !c.has('花贝项链制作元件表') ? '莉娜提供千年花、草的蔓、柔软的黏土、圣兽之鳞，留五格背包。' :
      '项链材料　' + items('千年花', '草的蔓', '柔软的黏土', '圣兽之鳞');
    case 'ld98': return (!c.end(98) ? '餐厅收　' + items('香味浓厚的香草', '新米', '毛蟹', '深海鱼', '新鲜的贝') + '\n' : '') +
      (c.end(100) ? '' : '古瓜由汉斯和姆罗伊分段发放，另备10万石币买尼斯特产。');
    case 'lf110': return '带圣火火把，逐层收齐　' + items('火山拉斯基的肉', '火山瑞德宝的肉', '火山耶普鲁的肉', '火山贝洛波波的肉');
    case 'lf113': return c.end(121) ? '交回　' + pet('莱比', 966) : '带上　' + item(shell) + '。找莱多领莱比，直接交欧弟。';
    case 'lf116': return c.end(124) ? '交回　' + pet('伊蕾丝', 946) : '中途找多莉领公主伊蕾丝，直接带给吉德。';
    case 'lf171': return c.end(171) ? '' : '运盐需　' + pet('玛恩摩洛斯', 264);
    case 'twater': return c.has('碧青水晶') ? '' : '进洞前备齐　' + items('深蓝色石头', '群青的水');
    case 'ttrans': {
      const turn = c.trans ?? 0;
      if (turn === 5) return '带二转出生宠和' + item('魔界之门的碎片', 15);
      if (turn >= 6) return '';
      const names = ['大地守护兽', '水的守护兽', '火的守护兽', '风的守护兽'];
      return '漆黑洞窟抓　' + (turn === 4 ? pets(...names) : pet(names[turn], 693 + turn));
    }
    case 'tmaley': return '沿途领取库伊的闪亮护身符、黑蛙王的金珠，再换黑玉交新藏。留一个宠物位。';
    case 'tpet2': {
      if (c.end(180)) return '';
      if (c.now(178) || c.end(178)) return '带火的守护和绿珀石，再集齐绿、蓝、红、黄四色水晶石。';
      const early = !c.end(72) ? '途中收集地水火风四种原石、宝石和魔法戒指。' : '';
      return early + (!c.now(177) && !c.end(177) ? '另备雪蒟花或玛蕾菲雅喜欢的花。' : '') +
        (c.end(177) ? '留好指引地图。' : '提前备' + item('麻痹解药') + '。') +
        (c.has('火的守护') ? '' : '带' + item('巴那姆的水壶') + '换火的守护。');
    }
    case 't175': return c.now(176) ? '打四位黑暗使者，地、水、火、风的骨头各一份。' :
      '先收集　' + items('地精灵的力量', '水精灵的力量', '火精灵的力量', '风精灵的力量') + '。入狱后再取四种骨头。';
    case 'tjob':
      if (c.now(145)) return [!c.has('白狼信物一') && item('人龙的肉', 3), !c.has('白狼信物二') && item('暴龙的牙', 3),
        !c.has('匕首') && items('熊皮', '熊骨', '钢铁'), '留好拉斐尔给的拉奇鲁哥和四件信物'].filter(Boolean).join('、');
      if (c.now(146) && !c.has('闇灵信物二') && !c.has('闇灵信物叁')) return '试炼途中收齐　' + items('药草1', '药草2', '药草3', '药草4', '药草5');
      if (c.now(147) && !c.has('猎人信物叁')) return '森林乌力由试炼者发放。另收集　' + items('羊的肉', '羊齿草', '鸟的肉', '鸟尾草', '猴子的肉', '猴头草');
      return '';
    case 'lr187': return '艾弥婆婆给洁素冰晶，带冰晶打迷之谷物换花盆。大妈给的塔蜜提雅和项链留给封印任务。';
    case 'lr188': return '先领慰灵香火，再收集十三种精灵印，各一枚。';
    case 'lr189': return (c.has('醒龙奥义的研究报告') ? '带研究报告和' : '先用翻译和五种片段换研究报告，另备') + pets('利则诺顿', '扬奇洛斯', '邦浦洛斯', '邦奇诺', '布鲁顿');
    case 'lr190': return ['贝洛宝利', '加比奥', '朵洛将恩', '格尔希洛', '布林帖斯'].map((name, i) => {
      const color = '红黄黑白蓝'[i];
      return color + '色' + (c.has(color + '色颜料') ? ' ✓' : '用' + pet(name));
    }).join('、');
    default: return '';
  }
}
