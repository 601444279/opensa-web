import type { Ctx } from './quest.ts';
import { hasKatanPet, pigCount } from './quest_missing.ts';

// 同一条委托可能跨多个事件。只在接到对应阶段时提醒，登录同步不重放。
export const prepStarts: Record<number, string> = {
  3:'e3', 4:'e4', 6:'g6', 9:'e9', 13:'e13', 15:'e15', 16:'e16', 17:'g17', 18:'g18', 20:'g20', 27:'lj27', 28:'lj28', 32:'ls32', 35:'m35', 39:'tearth', 40:'tfire', 41:'twind', 44:'l44', 45:'ls45',
  46:'twater', 63:'lb63', 64:'lb64', 69:'tmaley', 72:'tpet2', 82:'ld82', 88:'ld88', 92:'ld92', 98:'ld98', 110:'lf110', 113:'lf113', 124:'lf116',
  137:'pure137', 138:'pure138', 139:'pure139', 140:'pure140', 142:'pure142', 144:'pure144',
  125:'ly125', 126:'lh126', 133:'m133', 145:'tjob', 146:'tjob', 147:'tjob', 148:'pureBrother', 170:'m170',
  165:'lj165', 171:'lf171', 175:'t175', 177:'tpet2', 187:'lr187', 188:'lr188', 189:'lr189', 213:'pure213',
};

// 清单只读全队可用物品和宠物，不参与前往、取物或交付判定。
export function preparation(id: string, c: Ctx): string {
  const item = (name: string, qty = 1) => name + ' ' + Math.min(c.count(name), qty) + '/' + qty;
  const weapons = (...names: string[]) => names.map(n => n + (c.count(n) > (c.equipped?.(n) ? 1 : 0) ? ' 1/1' : ' 0/1')).join('、');
  const items = (...names: string[]) => names.map(n => item(n)).join('、');
  const pet = (name: string, template?: number) => {
    const found = c.pets.find(p => template && p.petId ? p.petId === template :
      p.name === name || (name === '克克洛斯' && p.name === '材料克克洛斯'));
    return name + (found ? ' 1/1' : ' 0/1');
  };
  const pets = (...names: string[]) => names.map(n => pet(n)).join('、');
  const shell = '不可思议的贝壳';
  switch (id) {
    case 'e15': return '本次交' + pet('鲁尼帖斯', 74) + '，下一轮交' + pet('贝鲁卡', 191);
    case 'e16': return pet('贝鲁卡', 191);
    case 'm35': case 'm35repeat': {
      const katan = (...names: string[]) => names.map(n => n + (hasKatanPet(c,n) ? ' 1/1' : ' 0/1')).join('、');
      const repeat = id === 'm35repeat';
      const first = repeat ? katan('火鸡', '奇宝') : katan('加格', '邦恩吉');
      const last = repeat ? katan('霍尔克', '克克洛斯') : katan('克邦凯斯', '加克拉');
      return c.has('火难的戒指') || c.equipped('火难的戒指') || c.compHas('火难的戒指')
        ? item('火难的戒指') + '、' + last : first + '\n' + last;
    }
    case 'm170': {
      const order = c.memo('老乌力神委托书').map(s => s.replace(/\s/g, '').match(/^寻找(?:(\d)只|([\d、]+)级)(乌力斯坦|乌力)$/)).find(Boolean);
      if (!order) return c.now(170) ? '' : item('乌力手环');
      const n = order[1] ? Number(order[1]) : order[2].split('、').length;
      return n === 4 ? '' : order[3] + ' ' + Math.min(n, pigCount(c, order[3])) + '/' + n;
    }
    case 'gmaren': return pet('卡特利奴', 524);
    case 'lsgai': return pet('巨大玛恩摩', 8);
    case 'lcrisis': return (c.sidequest??0)&512 ? '已获得邦洛洛克斯，不收宠' : '捕获邦洛洛克斯，图鉴验证';
    case 'lj165': return item('女神之泪') + '（可选）';
    case 'tearth': return items('拉鲁的项链', '雅哈奴的日记');
    case 'tfire': return c.now(40) ? item('不死鸟的羽毛[火]') : '';
    case 'twind': return c.now(42) ? item('风的竖琴 [风]') : '';
    case 'lb63': case 'l136': case 'ly125': case 'ld88': return item(shell);
    case 'm53': return [39,40,42,46].every(n=>c.end(n)) ? '' : items('大地的羁绊[地]', '火的羽毛饰品[火]', c.has('风的锁[风]') ? '风的锁[风]' : '风的锁 [风]', '水的戒指[水]');
    case 'e4': return item('仪的玉', 15);
    case 'e13': return items('萨顿家的衣服', '萨顿家的斧头', '萨顿家的头盔');
    case 'g6':
      if (!c.end(8) && (c.end(6) || c.now(7) || c.end(7) || c.now(8))) return item(shell);
      return c.end(6) ? '' : item(shell, 2);
    case 'g17': return items('疾速的龙的玉', '刚气的龙的玉', '钢格的龙的玉');
    case 'gpara': return c.has('麻痹解药') ? '' : item('逃走呼拔拔的骨', 3);
    case 'ljpil': return items('邦奇诺的脚爪', '扬奇洛斯的手爪', '布鲁顿的牙');
    case 'ldance': return items('贝鲁卡的皮毛', '贝鲁伊卡的皮毛', '格鲁西斯的皮毛');
    case 'l47': return c.has('猜谜专家的会员证') || c.has('谜之箱子') || c.floor === 812 ? '' : pet('金布伊', 12);
    case 'ls45': return items('结晶石', '地的宝珠', '水的宝珠', '火的宝珠', '风的宝玉');
    case 'lcollect': {
      const bow = weapons('近藏的棍棒', '合成弓箭 8', '合成投掷斧头 8', '合成回旋标 8', '合成石 8');
      const spear = weapons('愿藏的斧头', '合成斧头 8', '合成枪 8', '合成棍棒 8', '合成爪 8');
      const route = c.sidequest ?? 0;
      return route & 64 ? spear : route & 32 ? bow : '① ' + bow + '\n或 ② ' + spear;
    }
    case 'ltreasure': {
      const treasures = ['黄金图腾像', '古老的勾玉', '传说的竖琴', '金砂', '透明的水晶'];
      const left = treasures.filter(n => !c.has(n)).length;
      return (left ? item('宝箱钥匙', left) + '、' : '') + items(...treasures);
    }
    case 'lb64': return items('岳之圣石', '涛之圣石', '岚之圣石', '炎之圣石');
    case 'lh126': return c.floor === 60035 || c.floor === 60079 ? '' : [!c.has('调和的勾玉') && weapons('合成服 8', '合成爪 8', '合成防具 8'),
      !c.has('自然的勾玉') && pet('砂鲨', 785)].filter(Boolean).join('、');
    case 'm133': return c.end(133) || ((c.pirate ?? 0) & 1) ? '' :
      item(shell) + '、图鉴获得（不收宠）' + ['利则诺顿','邦奇诺','扬奇洛斯'].map((n,i) => n + (((c.pirate ?? 0) & (32 << i)) ? ' ✓' : ' 未得')).join('、') + '，30 万石币或一瓶伏特加';
    case 'ld82': return items('雷尔胖专用饲料', '肉食性饲料二号');
    case 'ld92': return c.has('花贝项链制作元件表') && !c.has('花贝项链') && !c.has('真心项链') && !c.now(91) && !c.end(91)
      ? items('千年花', '草的蔓', '柔软的黏土', '圣兽之鳞') : '';
    case 'ld98': return c.end(98) ? '' : items('香味浓厚的香草', '新米', '毛蟹', '深海鱼', '新鲜的贝');
    case 'lf110': return items('圣火火把', '火山拉斯基的肉', '火山瑞德宝的肉', '火山耶普鲁的肉', '火山贝洛波波的肉');
    case 'lf113': return c.end(121) ? pet('莱比', 966) : item(shell);
    case 'lf116': return c.end(124) ? pet('伊蕾丝', 946) : '';
    case 'lf171': return c.end(171) ? '' : pet('玛恩摩洛斯', 264);
    case 'twater': return c.has('碧青水晶') ? '' : items('深蓝色石头', '群青的水');
    case 'ttrans': {
      const turn = c.trans ?? 0;
      if (turn === 5) return '二转出生宠、' + item('魔界之门的碎片', 15);
      if (turn >= 6) return '';
      const names = ['大地守护兽', '水的守护兽', '火的守护兽', '风的守护兽'];
      return turn === 4 ? pets(...names) : pet(names[turn], 693 + turn);
    }
    case 'tpet2':
      if (c.end(180)) return '';
      if (c.now(178) || c.end(178)) return '火的守护、绿珀石、绿蓝红黄四色水晶石';
      return [!c.now(177) && !c.end(177) && '雪蒟花或玛蕾菲雅喜欢的花',
        c.end(177) ? item('指引地图') : item('麻痹解药'),
        !c.has('火的守护') && item('巴那姆的水壶')].filter(Boolean).join('、');
    case 't175': return c.now(176) ? '地、水、火、风的骨头各一份' :
      items('地精灵的力量', '水精灵的力量', '火精灵的力量', '风精灵的力量');
    case 'tjob':
      if (c.now(145)) return [!c.has('白狼信物一') && item('人龙的肉', 3), !c.has('白狼信物二') && item('暴龙的牙', 3),
        !c.has('匕首') && items('熊皮', '熊骨', '钢铁')].filter(Boolean).join('、');
      if (c.now(146) && !c.has('闇灵信物二') && !c.has('闇灵信物三') && !c.has('闇灵信物叁')) return items('药草1', '药草2', '药草3', '药草4', '药草5');
      if (c.now(147) && !c.has('猎人信物三') && !c.has('猎人信物叁')) return items('羊的肉', '羊齿草', '鸟的肉', '鸟尾草', '猴子的肉', '猴头草');
      return '';
    case 'pure137': return '带着假的货物去沙漠遇敌，拿到悔过书再回来。';
    case 'pure138': return '带唤蛇之石去洞窟各层收集不同蛇鳞。想要蛇之铠请集齐四种再交。';
    case 'pure139': return '女方的信配爱情御饭团，男方的信配合成戒指 1，按手里的信备货。';
    case 'pure140': return '带上不可思议的贝壳和老鼠爱吃的大福。';
    case 'pure142': return '备好白雪苹果和烤焦的兽肉串烧各一份。';
    case 'pure144': return '泪之海深处有强敌，预留宠物和道具空位。';
    case 'pureBrother': return '旅行包裹和头饰放在自己的背包，先后到两条海底通路遇敌。每次过收费站需300石币。';
    case 'pure213':
      if(c.end(233))return '';
      if(c.end(213))return '瑞鲁练到79级后设为休息。交给女王会收走瑞鲁，换巴朵兰恩和一件装备。';
      if(c.palaceCount?.(22855))return '冰之结晶、四色之魂和护身符放在自己的背包，领瑞鲁需一个空宠位。';
      if(c.palaceCount?.(22856))return '带着令牌，单人进入强盗的民房。';
      return '交给小喽啰的山煮蘑菇、温泉蛋、豪华粥各一份，请放在自己的背包。';
    case 'pure187': {
      if (!c.now(189) || c.end(187) || c.end(188) || c.end(189) || c.palaceCount?.(21139) || c.palaceCount?.(21153)) return '';
      for (let n=21140; n<=21152; n++)
        if (!c.palaceCount?.(n)) return '向塔莉姆换慰灵香火，每次需神木、硬的皮、火焰草各一份';
      return '';
    }
    case 'lr188': return '慰灵香火、十三种精灵印各一枚';
    case 'lr189': return pets('利则诺顿', '扬奇洛斯', '邦浦洛斯', '邦奇诺', '布鲁顿');
    default: return '';
  }
}
