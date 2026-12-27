import type { CompanionManager } from '../companion/manager.ts';
import { distribute, encodePlan, limits, presets, statNames, sum, weights } from '../companion/training.ts';
import { showBottomLine } from './skin.ts';

export async function openTraining(m: CompanionManager, refresh: () => void) {
  if (!m.awakened || document.querySelector('dialog.training[open]')) return;
  if (!await m.configureTraining(0) || !m.session) {
    showBottomLine('请在战斗结束后，选择已入队的伙伴。');
    return;
  }
  const { player:p, prof, skillUpPoints } = m.session.status;
  const current = [p.vital,p.str,p.tgh,p.dex];
  if (!current.every((v): v is number => typeof v === 'number')) return;
  const total = sum(current)+skillUpPoints, caps = limits(prof.cls);
  const { personality, displayName } = m.state;
  const dialog = document.createElement('dialog');
  dialog.className='training sk-win';
  dialog.dataset.popup='';
  dialog.addEventListener('dismiss',()=>dialog.close());
  dialog.setAttribute('aria-label','伙伴培养');
  dialog.innerHTML = `<div class="sk-title-plain">伙伴培养</div>
    <header><span class="name"></span><span class="quota"></span></header>
    <div class="body"><p></p><div class="mode"><span>培养方案</span>
    <button class="noskin sk-plain" data-action="plan" aria-haspopup="menu"></button>
    <div class="plan-list" popover="auto" data-popup role="menu" aria-label="培养方案"></div></div>
    <div class="stats"></div></div><div class="hint" role="status"></div>
    <footer><button class="noskin sk-plain" data-action="reset">免费洗点</button><button class="noskin sk-plain" data-action="cancel">取消</button><button class="noskin sk-plain" data-action="save"></button></footer>`;
  dialog.querySelector('.name')!.textContent = displayName;
  dialog.querySelector('.quota')!.textContent = `已觉醒 ${m.trainingSlots} 人`;
  const desc=dialog.querySelector('p')!, hint=dialog.querySelector('.hint')!;
  const button=(key:string)=>dialog.querySelector<HTMLButtonElement>(`button[data-action="${key}"]`)!;
  const reset=button('reset'), save=button('save');
  const choices = ['性格推荐', ...Object.keys(presets), '自定义比例', '手动加点'];
  const mode=button('plan'), list=dialog.querySelector<HTMLElement>('.plan-list')!;
  mode.popoverTargetElement=list;
  mode.value = m.trainingPlan===1?'手动加点':m.trainingPlan<=2?'性格推荐':
    Object.keys(presets).find(k=>encodePlan(presets[k])===m.trainingPlan) ?? '自定义比例';
  const currentWeights = weights(m.trainingPlan,personality);
  const fields=statNames.map((name,i)=>{
    const label=document.createElement('label');
    label.innerHTML=`<span class="stat-name">${name}</span><span class="cur">当前 <b>${current[i]}</b></span><input type="number" min="0" step="1" inputmode="numeric">`;
    dialog.querySelector('.stats')!.append(label);
    const input=label.querySelector('input')!;
    input.oninput=()=>update();
    return input;
  });
  let washing=false;
  const manual=()=>mode.value==='手动加点';
  const values=()=>fields.map(f=>f.valueAsNumber);
  function update() {
    const target=manual()?total:100, used=sum(values()), unit=manual()?'点':'%';
    const valid=fields.every(f=>Number.isInteger(f.valueAsNumber)&&f.valueAsNumber>=0&&f.valueAsNumber<=Number(f.max));
    const ok=valid && (manual()&&!washing || target===used);
    hint.className='hint '+(ok?'ok':'error');
    hint.textContent = !valid?'请填入范围内的整数，注意职业上限。':
      manual()&&!washing?`待分配 ${skillUpPoints} 点 · 在人物窗点 + 加点`:
      `合计 ${used}${unit} / ${target}${unit}`+(ok && washing && !manual()?'　重配为 '+distribute(total,values(),caps).join(' / '):'');
    save.disabled=!ok;
  }
  function render() {
    desc.textContent=washing?'确认后免费重分全部 '+total+' 点。'+(manual()?'请填入四项最终点数。':'按下方比例重新分配，受职业上限限制。'):
      manual()?'升级后保留可用点数，在人物状态窗手动分配。':'升级后按方案自动加点，现有属性不变。四项比例合计须为 100%。';
    const numbers=manual()?current:presets[mode.value]??(mode.value==='性格推荐'?weights(2,personality):currentWeights);
    fields.forEach((f,i)=>{
      f.max=String(manual()?caps[i]:100);
      f.readOnly=!(mode.value==='自定义比例'||manual()&&washing);
      f.value=String(numbers[i]);
    });
    reset.textContent=washing?'保留原点数':'免费洗点';
    save.textContent=washing?'确认重分':'保存';
    update();
  }
  reset.onclick=()=>{washing=!washing;render();};
  mode.textContent=mode.value;
  const options=choices.map(label=>{
    const item=document.createElement('button');
    item.className='noskin plan-option';
    item.setAttribute('role','menuitemradio');
    item.textContent=label;
    item.onclick=()=>{
      list.hidePopover();
      mode.focus();
      if(mode.value===label) return;
      mode.textContent=mode.value=label;
      render();
    };
    list.append(item);
    return item;
  });
  const hidePlans=()=>list.hidePopover();
  list.addEventListener('dismiss',hidePlans);
  dialog.querySelector('.body')!.addEventListener('scroll',hidePlans);
  window.addEventListener('resize',hidePlans);
  list.addEventListener('beforetoggle',e=>{
    if((e as ToggleEvent).newState!=='open') return;
    const rect=mode.getBoundingClientRect();
    list.style.width=rect.width+'px';
    list.style.left=rect.left+'px';
    for(const item of options) item.setAttribute('aria-checked',String(item.textContent===mode.value));
    requestAnimationFrame(()=>{
      if(!list.matches(':popover-open')) return;
      list.style.top=Math.max(6,Math.min(rect.bottom+3,innerHeight-list.offsetHeight-6))+'px';
      options[choices.indexOf(mode.value)].focus({preventScroll:true});
    });
  });
  list.onkeydown=e=>{
    const i=options.indexOf(document.activeElement as HTMLButtonElement);
    if(e.key!=='ArrowUp' && e.key!=='ArrowDown') return;
    e.preventDefault();
    options[(i+(e.key==='ArrowDown'?1:-1)+options.length)%options.length].focus();
  };
  button('cancel').onclick=()=>dialog.close();
  save.onclick=async()=>{
    const plan=manual()?1:mode.value==='性格推荐'?2:encodePlan(values());
    if (!plan || save.disabled) return;
    const points=washing?(manual()?values():distribute(total,values(),caps)):undefined;
    save.disabled=reset.disabled=mode.disabled=true;
    fields.forEach(f=>f.disabled=true);
    const ok=await m.configureTraining(plan,points);
    if (!ok) {
      hint.className='hint error';
      hint.textContent='未能确认保存，请关闭后重新查看队伍和点数。';
      return;
    }
    dialog.close();
    refresh();
    showBottomLine(displayName+' · '+mode.value+' 已保存');
  };
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.onclose=()=>{
    window.removeEventListener('resize',hidePlans);
    dialog.remove();
  };
  render();
  document.body.append(dialog);
  dialog.showModal();
}
