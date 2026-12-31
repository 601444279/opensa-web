import stock from '../data/stock_rates.json' with {type:'json'};

// 只接管神社首页。选项 10 是协议值，不能用按钮位置推算。
export function shrineMenu(lines: string[]) {
  const points = lines[0]?.match(/^神社.*?(?:积分\s*(\d+)|(\d+)积分)/);
  const pools = lines[1]?.match(/^积分 (\d+\/\d+\/\d+)\s+通用卡 (\d+\/\d+\/\d+)$/);
  const refill = lines[1]?.startsWith('普通抽奖') && /必得新宠或新装备|次进入补缺/.test(lines[2]);
  if (!points || (!pools && !refill) ||
      lines.slice(3, 6).join('|') !== '抽一次（20积分）|十连抽（200积分）|使用来吉卡（1张）') return;
  const ticket = lines[6] === '兑换背包里的长毛象签';
  const rest = lines.slice(ticket ? 7 : 6);
  const swap = refill && rest.at(-1) === '同档补缺';
  if (swap) rest.pop();
  const wish = refill && rest.at(-1) === '装备心愿';
  if (wish) rest.pop();
  const cards = rest[0]?.match(/^来吉卡十连（10张）.*可用(\d+)张$/);
  if (rest.length && (!cards || rest.length !== 1)) return;
  return {
    points: Number(points[1] ?? points[2]), cards: cards ? Number(cards[1]) : undefined,
    pools: pools?.slice(1).map(row => row.split('/')), ticket, ...(wish ? { wish:true } : {}), ...(swap ? { swap:true } : {}),
    note: pools ? '两池分别保底，转生保留。极品 0.5%，300 抽必出。' : lines.slice(1, 3).join('。'),
  };
}

export function renderShrine(menu: NonNullable<ReturnType<typeof shrineMenu>>, card: boolean,
    choose: (id: string, card: boolean) => void) {
  const root = document.createElement('div');
  root.className = 'shrine-options';
  const panel = document.createElement('div');
  panel.className = 'shrine-panel';
  root.append(panel);
  root.onclick = e => { if (e.target === root) choose('', card); };

  function button(label: string, click: () => void) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'noskin';
    b.textContent = label;
    b.onclick = click;
    return b;
  }
  // 保留整张 1470 × 1436 海报，点击区域跟随原图等比缩放。
  const poster = document.createElement('div');
  poster.className = 'shrine-poster';
  const balance = document.createElement('strong');
  const tabs = document.createElement('div');
  tabs.className = 'shrine-tabs';
  const points = button('', () => select(false));
  const cards = button('', () => select(true));
  points.setAttribute('aria-label', '积分池');
  cards.setAttribute('aria-label', '来吉卡池');
  tabs.append(points, cards);
  const wheel = button('', () => show(actions));
  wheel.classList.add('shrine-wheel');
  poster.append(balance, tabs, wheel);

  const actions = document.createElement('div');
  actions.className = 'shrine-actions';
  const rewards = document.createElement('div');
  rewards.className = 'shrine-rewards';
  const preview = button('?', () => show(rewards));
  preview.classList.add('shrine-details');
  preview.title = '奖池详情';
  preview.setAttribute('aria-label', preview.title);
  const status = document.createElement('div');
  status.className = 'shrine-status';
  const footer = document.createElement('div');
  footer.className = 'shrine-footer';
  footer.append(preview);
  if (menu.wish) footer.append(button('装备心愿', () => choose('5',false)));
  if (menu.swap) footer.append(button('同档补缺', () => choose('6',card)));
  if (menu.ticket) footer.append(button(menu.swap ? '长毛象签' : '兑换长毛象签', () => choose('4',card)));
  const info = document.createElement('div');
  info.className = 'shrine-info';
  if (!menu.pools) poster.classList.add('refill');
  info.append(status, actions, rewards, footer);
  panel.append(poster, info);

  function show(view?: HTMLElement) {
    const open = view?.hidden ? view : undefined;
    for (const el of [actions,rewards]) el.hidden = el !== open;
    preview.textContent = open === rewards ? '×' : '?';
    preview.setAttribute('aria-expanded',String(open === rewards));
    wheel.setAttribute('aria-expanded',String(open === actions));
  }

  function select(next: boolean) {
    card = next;
    points.setAttribute('aria-pressed', String(!card));
    cards.setAttribute('aria-pressed', String(card));
    wheel.setAttribute('aria-label',(card ? '来吉卡' : '积分') + '转盘，选择抽数');
    panel.classList.toggle('using-card',card);
    const name = card ? '来吉卡' : '积分';
    balance.textContent = String((card ? menu.cards : menu.points) ?? '—');
    balance.style.fontSize = Math.min(3.7, 15 / balance.textContent.length) + 'cqw';
    balance.title = name + ' ' + balance.textContent;
    status.replaceChildren();
    const pool = menu.pools?.[card ? 1 : 0];
    if (pool) {
      pool.forEach((value,i) => {
        const badge = document.createElement('img');
        badge.src = '/shrine/' + ['good','rare','best'][i] + '.png';
        badge.alt = '优稀极'[i];
        const n = document.createElement('b');
        n.append(badge, value);
        status.append(n);
      });
    } else if (!card) status.textContent = menu.note.split('。').at(-1)!;
    const rates = card ? '日用 50% · 高级补给 20%\n常规宠 12% · 常规装备 10%\n任务宠 5% · 稀有 2.5%'
      : '日用 35% · 高级补给 20%\n常规宠 15% · 常规装备 20%\n任务宠 6% · 稀有 3.5%';
    rewards.textContent = name + '池\n' + (menu.pools ? rates + '\n' + menu.note :
      card ? '宠物 70% · 装备 30%\n连续两次重复装备后，同档优先补缺。已齐档保留进度。' : menu.note);
    if (!menu.pools) {
      const byGrade=stock.万分比[card?'六转来吉卡装备':'六转积分装备'];
      rewards.textContent+='\n常规装备抽取 · 五档齐全时\n'+byGrade.map((w,i)=>stock.评级[i]+w/100+'%').join(' ');
    }
    actions.replaceChildren();
    for (const count of [1,10]) {
      if (card && count === 10 && menu.cards === undefined) continue;
      const id = card ? (count === 1 ? '3' : '10') : (count === 1 ? '1' : '2');
      const cost = count * (card ? 1 : 20);
      const label = name + '抽' + count + '次，消耗' + cost + (card ? '张' : '积分');
      const b = button('', () => choose(id,card));
      b.disabled = card ? menu.cards !== undefined && menu.cards < cost : menu.points < cost;
      const img = document.createElement('img');
      img.src = '/shrine/' + (count === 10 ? 'ten' : card ? 'card' : 'single') + '.png';
      img.alt = label;
      b.append(img);
      if (card) {
        const price = document.createElement('span');
        price.textContent = '×' + cost;
        price.setAttribute('aria-hidden','true');
        b.append(price);
      }
      actions.append(b);
    }
    show();
  }
  select(card);
  return root;
}
