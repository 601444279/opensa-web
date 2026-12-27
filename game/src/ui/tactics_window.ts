import type { AiSettingWindow } from './ai_setting.ts';
import { autoCatch } from './auto_catch.ts';
import type { StatusStore } from '../net/status.ts';
import { actions, petActions, plans, rule, presets, loadBook, saveBook, type Action, type Rule } from './tactics_book.ts';
import { battleKind, planChanges } from './battle_support.ts';
import { sources } from './tactics.ts';
import { petSources } from './pet_ai.ts';

type Role = { name: string; label: string; status?: StatusStore };
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = '') {
  const node = document.createElement(tag);
  node.className = cls;
  node.textContent = text;
  return node;
}
function button(text: string, fn: () => void, cls = '', title = text) {
  const b = el('button','noskin '+cls,text);
  b.title = title;
  b.onclick = fn;
  return b;
}
const offensive = ['magic','ailment','skill','attack','群攻','单体','强攻','蓄力','魔法','异常','普攻'];
const threshold = ['protect','heal','group','mp','guard','治疗','吸血','防护'];
const friendly = ['protect','heal','group','mirror','revive','cure','治疗','净化'];

export function openTactics(roles: Role[], aiWin: AiSettingWindow) {
  const previous = document.querySelector<HTMLDialogElement>('#tacticsWin');
  if (!roles.length || previous?.open) return;
  previous?.remove();
  const win = el('dialog');
  win.id = 'tacticsWin';
  win.dataset.popup = '';
  win.addEventListener('dismiss', () => win.close());
  win.onclose = () => { planChanges.removeEventListener('change', explain); win.remove(); };
  planChanges.addEventListener('change', explain);
  let page: number = battleKind.plan;
  win.onkeydown = e => e.stopPropagation();
  const book = loadBook();
  let catchOn = autoCatch.on;
  const tabs = el('div','ta-plans'), hint = el('div','ta-hint'), list = el('div','ta-rows');
  const body = el('div','ta-body'), foot = el('div','ta-foot');
  body.append(tabs,hint,list);
  foot.append(button('保存生效',()=>{
    if (!saveBook(book)) { hint.textContent='保存失败，请检查浏览器存储。'; return; }
    if (autoCatch.on !== catchOn) autoCatch.set(catchOn);
    hint.textContent='两套已保存 · 当前用「'+plans[battleKind.plan]+'」';
  }),button('关闭',()=>win.close(),'','关闭并舍弃未保存的更改'));
  win.append(el('h2','','自动战斗设定'),body,foot);
  const order = [1,2,0];
  for (const i of order) tabs.append(button(plans[i],()=>{ page=i; render(); list.scrollTop=0; }));
  function explain() {
    hint.textContent = '当前用「'+plans[battleKind.plan]+'」 · '+(battleKind.boss?'战后恢复日常':'遇 Boss 自动切换');
  }
  function render() {
    const scroll = list.scrollTop;
    Array.from(tabs.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(order[i]===page)));
    explain();
    list.replaceChildren();
    if (!page) {
      const settings = el('div','ta-default');
      const capture = button('',()=>{catchOn=!catchOn; render();});
      capture.textContent = catchOn?'✓ 自动抓宠已开':'自动抓宠已关';
      capture.title = '切换自动抓宠，保存后生效';
      capture.setAttribute('aria-pressed',String(catchOn));
      settings.append(el('h3','','全队设置'),el('p','','切页只编辑规则。按顺序执行首条符合的指令，全部跳过就普攻。'),
        button('原版战斗细项',()=>aiWin.openDetails()),el('p','','首次精灵、补血、复活、补气、普通攻击和宠物自动在原版窗口单独保存。'),
        el('h3','','自动抓宠'),capture,el('p','','与顶部抓宠开关同步，两套都有效。开启自动战斗后，遇到选定目标会优先抓捕。'));
      list.append(settings);
    } else {
      section(false);
      section(true);
    }
    list.scrollTop = scroll;
  }
  function section(pet: boolean) {
    const pages = pet ? book.pets : book.people, rows = pages[page];
    const names = pet ? petActions : actions;
    const friends: Record<string,string> = { people:'我方人物', all:'全队', pets:'我方宠物', self:pet?'主人':'自己', pet:'出战宠' };
    if (!pet) for (const role of roles) friends['@'+role.name] = role.label;
    const enemies = { weak:'血最少', strong:'血最多' };
    const head = el('div','ta-head'), group = el('ol');
    function focusRow(i: number) {
      render();
      list.querySelectorAll('ol')[Number(pet)].children[i]?.scrollIntoView({block:'nearest'});
    }
    head.append(el('h3','',pet?'战宠':'人物'),
      button(pet?'↑ 人物':'↓ 战宠',()=>list.querySelectorAll('.ta-head')[pet?0:1].scrollIntoView({block:'start'})),
      button('＋ 新增',()=>{
      const auto = rows.findIndex(t=>t.enabled && t.chance===100 && ['auto','attack','普攻','petGuard','wait'].includes(t.action));
      const to = auto<0?rows.length:auto;
      rows.splice(to,0,rule(pet?'治疗':'heal',60,'all'));
      focusRow(to);
    }),button('还原',()=>{pages[page]=presets(pet)[page]; render();},'','还原本组预设'));
    list.append(head,group);
    if (!rows.length) group.append(el('li','ta-empty','暂无指令，默认普攻'));
    rows.forEach((r,i)=>{
      const a = r.action, li = el('li',r.enabled?'':'off');
      const enabled = el('label','ta-enable'), check = el('input');
      check.type='checkbox'; check.checked=r.enabled;
      check.setAttribute('aria-label','启用第'+(i+1)+'条');
      check.onchange=()=>{ r.enabled=check.checked; li.classList.toggle('off',!r.enabled); explain(); };
      enabled.append(check,String(i+1));
      li.append(enabled);
      function select(title: string, values: Record<string,string>, value: string, update: (v:string)=>void) {
        const input = el('select');
        for (const [v,t] of Object.entries(values)) input.add(new Option(t,v));
        if (!Object.hasOwn(values,value)) input.add(new Option('暂不可用 · '+value,value));
        input.value=value;
        input.title=title+' · '+input.selectedOptions[0].text;
        if (a==='group' && title==='招式或道具') input.title+=value?' · 按当前血量判断，允许多人同时群补':' · 计入队友预计补血量，避免重复';
        if (a==='mp' && title==='招式或道具' && value==='P11') input.title+=' · 按气线换血，低血也会使用，抓宠时跳过';
        if (a==='mp' && title==='招式或道具' && !value) input.title+=' · 本人没学嗜血成性才使用回气道具';
        if (a==='mp' && title==='招式或道具' && !value) input.title+=' · 血量高于60%且换气后至少剩35%才使用，抓宠时跳过';
        input.setAttribute('aria-label',title);
        input.onchange=()=>{update(input.value); render();};
        const field = el('label','ta-select');
        field.append(input);
        li.append(field);
      }
      select('行动',names,a,v=>{
        const action=v as Action;
        rows[i]={...rule(action,70,offensive.includes(action)?'weak':pet?'all':'people',action==='群攻'?2:1),
          enabled:r.enabled,chance:action==='auto'?100:r.chance};
      });
      const capture = a === 'protect' && r.source === 'P56';
      const boostPet = a === 'protect' && r.source === 'P57';
      if (capture) li.append(el('span','ta-target','捕捉者'));
      else if (boostPet) select('目标',{pets:'我方宠物',pet:'出战宠'},r.target,v=>r.target=v);
      else if (friendly.includes(a) || offensive.includes(a)) select('目标',friendly.includes(a)?friends:enemies,r.target,v=>r.target=v);
      else li.append(el('span','ta-target',a==='auto'?'其余情况':a==='wait'?'任意情况':a==='吸血'?'出战宠':a==='防护'?'保护对象':'自己'));
      const cond = el('div','ta-cond'), chance = el('div','ta-chance');
      li.append(cond,chance);
      function number(title:string, prefix:string, key:'percent'|'count'|'chance', min:number, max:number) {
        const label=el('label','',prefix), input=el('input');
        input.type='number'; input.inputMode='numeric'; input.min=String(min); input.max=String(max); input.value=String(r[key]);
        input.setAttribute('aria-label',title); label.title=title;
        input.oninput=()=>{ r[key]=Math.max(min,Math.min(max,Math.round(Number(input.value)))); explain(); };
        input.onchange=()=>{ input.value=String(r[key]); };
        label.append(input,max===100?'%':'');
        (key==='chance'?chance:cond).append(label);
      }
      const mana = a==='mp';
      if (capture) cond.textContent='抓宠一次';
      else if ((a === 'protect' || a === '治疗') && r.source) number('血低于（100 常驻）',r.percent===100?'常驻':'血<','percent',1,100);
      else if (threshold.includes(a)) number(mana?'气低于':a==='guard'?'血低于（100 常驻）':'血低于',mana?'气<':'血<','percent',1,100);
      if (offensive.includes(a) || a==='group') number(a==='group'?'至少伤员数':'至少敌人数',a==='group'?'伤≥':'敌≥','count',a==='群攻'?2:1,10);
      if (!cond.childNodes.length) cond.textContent=a==='revive'?'倒地':a==='mirror'?'缺镜子':friendly.includes(a)?'异常':'—';
      if (a!=='auto') number(a==='mirror'?'全队每回合只判一次，最多一人施放':'触发概率',a==='mirror'?'全队':'概率','chance',0,100);
      if (!['auto','wait','guard','petGuard','attack'].includes(a)) {
        const opts = new Map<string,string>();
        for (const {status:s} of roles) {
          if (!s) continue;
          const available=pet?petSources(s.petSkills[s.battlePet]??[],a):sources(s,a);
          for (const [id,name] of available) opts.set(id,name);
        }
        if (a==='mp' && r.source==='P11' && !opts.has('P11')) opts.set('P11','嗜血成性（暂不可用）');
        select('招式或道具',{'':a==='mp'?'自动（嗜血优先）':opts.size?'自动选择':'暂无可用',...Object.fromEntries(opts)},r.source,v=>{
          r.source=v;
          if (a==='protect' && v==='P57' && !['pet','pets'].includes(r.target)) r.target='pet';
        });
      } else li.append(el('span'));
      const ops=el('div','ta-ops');
      function move(to:number) {
        rows.splice(to,0,rows.splice(i,1)[0]);
        focusRow(to);
      }
      const up=button('↑',()=>move(i-1),'','上移'), down=button('↓',()=>move(i+1),'','下移');
      up.disabled=!i; down.disabled=i===rows.length-1;
      ops.append(up,down,button('删',()=>{rows.splice(i,1); render();},'','删除指令'));
      li.append(ops);
      group.append(li);
    });
  }
  document.body.append(win);
  win.showModal();
  render();
}
