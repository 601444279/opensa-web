import { showBottomLine } from './skin.ts';
import './travel.css';

const stops = ['萨姆吉尔村','玛丽娜丝渔村','加加村','卡鲁它那村','福尔德村','达那村','奇努伊村','伊甸园','尼克斯','亚伊欧','弗烈顿','塔耳塔'];
const regions = ['原始大陆','吉鲁与沙姆','伊甸大陆'];
const errors = ['', '已抵达目的地。','地点未解锁或位置已变，请重新打开快速旅行。','请由队长带 AI 伙伴出发。','请让全队在同一张地图上，结束战斗和交易后再出发。','石币不足。'];

export function travelMenu(send: (cmd: string) => void, stop: () => void) {
  const panel = document.createElement('dialog');
  panel.className = 'travel-panel';
  panel.dataset.popup = '';
  panel.addEventListener('dismiss', () => {
    const back = panel.querySelector<HTMLButtonElement>('.travel-back');
    if (back) back.click();
    else panel.close();
  });
  panel.setAttribute('aria-label','快速旅行');
  panel.addEventListener('keydown', e => e.stopPropagation());
  panel.onclick = e => { if (e.target === panel) panel.close(); };
  let tab = 0;
  function reply([code, floor, area, gold, ...prices]: number[]) {
    if (code) {
      panel.close();
      showBottomLine(errors[code] ?? '请重新选择目的地。');
      return;
    }
    if (prices.length !== stops.length) return;
    stop();
    if (!panel.isConnected) document.body.append(panel);
    tab = area === 5 ? 2 : area >= 3 ? 1 : 0;
    function draw() {
      panel.innerHTML = '<section><header>快速旅行</header><main><nav></nav><article></article><aside></aside></main><footer><button class="noskin">关闭</button></footer></section>';
      panel.querySelector('footer button')!.addEventListener('click', () => panel.close());
      const note = panel.querySelector('aside')!;
      const hint = !area ? '请先走到村庄或大地图上' : tab === 2 ? '首访请乘飞龙航空 · 四城停靠城门外' : '首次到访解锁 · 全队只收一次费用';
      note.innerHTML = hint + '<br>持有石币　' + gold.toLocaleString('zh-CN');
      regions.forEach((name,i) => {
        const b = document.createElement('button');
        b.className = 'noskin';
        b.textContent = name;
        b.setAttribute('aria-pressed',String(tab===i));
        b.onclick = () => { tab=i; draw(); };
        panel.querySelector('nav')!.append(b);
      });
      stops.forEach((name,i) => {
        if ((i<4 ? 0 : i<7 ? 1 : 2) !== tab) return;
        const fee = prices[i];
        const b = document.createElement('button');
        b.className = 'noskin';
        const label = fee===-2 ? '当前所在' : fee===-3 ? '需乘飞龙' : fee<0 ? '未探索' : fee===0 ? '免费' : fee.toLocaleString('zh-CN')+' 石币';
        b.innerHTML = '<strong>'+name+'</strong><span>'+label+'</span>';
        b.disabled = !area || fee<0 || gold<fee;
        if (fee===-2) b.classList.add('here');
        if (fee>gold) b.lastElementChild!.textContent = label+' · 不足';
        b.onclick = () => {
          panel.querySelector('article')!.replaceChildren();
          const ask = document.createElement('div');
          ask.className='travel-ask';
          ask.textContent = '全队前往 '+name+'？';
          const cost = document.createElement('p');
          cost.textContent = fee ? '支付 '+fee.toLocaleString('zh-CN')+' 石币，余 '+(gold-fee).toLocaleString('zh-CN')+' 石币' : '本次旅行免费';
          const back = document.createElement('button'), go = document.createElement('button');
          back.className = 'noskin travel-back'; go.className = 'noskin';
          back.textContent='返回'; back.onclick=draw;
          go.textContent='出发'; go.onclick=()=>{ go.disabled=true; panel.close(); send('@travel '+floor+' '+i); };
          ask.append(cost,go,back);
          panel.querySelector('article')!.append(ask);
        };
        panel.querySelector('article')!.append(b);
      });
    }
    draw();
    if (!panel.open) panel.showModal();
  }
  return { reply, open: () => send('@travel'), close: () => { panel.close(); panel.remove(); } };
}
