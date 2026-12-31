// 方位的祠第 3、6 层战后掉勾玉，第 9 层胜后进角落，再和内侧守护者对话领取。
// 石像按 genout/wpm_3160[36]_49_52 的整句暗号传送并收走四枚，不能沿用上一层进度。
const corners = [[30,31,20,22],[31,68,20,78],[62,37,79,22],[64,66,79,79]];
const phrases = ['迎着东方的曙光诚心向西方祈求藉由南方吹的风享北方来的幸福','东方掌管知性西方掌管理性南方自然之理由北方在守护'];

interface ShrineContext { floor: number; palaceCount?: (n:number)=>number }

function shrineStep(c:ShrineContext) {
  const floor=c.floor>=31607&&c.floor<=31609?31609:c.floor>=31604&&c.floor<=31606?31606:31603;
  const i=[2528,2529,2530,2531].findIndex(n=>!c.palaceCount?.(n));
  const level=floor-31600;
  if(i<0){
    if(c.floor===31610)return {text:'把地水火风四枚勾玉放进石像',where:{floor:31610,x:24,y:24,who:'石像'},tip:'背包留一格。石像会收走四枚勾玉，随机给一件道具。'};
    if(level===9)return {text:'带齐四枚勾玉，找中央老人上十楼',where:{floor,x:49,y:52,who:'老人'}};
    return {text:'带齐四枚勾玉，在中央石像前说「'+phrases[level===3?0:1]+'」',where:{floor,x:49,y:52,who:'石像'},tip:'说完暗号会收走四枚勾玉，下一层需重新收集。'};
  }
  const who='地水火风'[i]+'的守护者';
  const [x,y,innerX,innerY]=corners[level===6?[1,3,0,2][i]:i];
  if(level===9)return {text:'到九楼打败'+who+'，找内侧守护者领勾玉',where:{floor,x:innerX,y:innerY,who},tip:'战胜后传到角落，和里面的守护者说话，再从出口回到中央。'};
  return {text:'在方位的祠'+level+'楼击败'+who+'取勾玉',where:{floor,x,y,who},tip:'留四格背包。每场胜利后从角落的传送点回到中央，集齐四种勾玉再找石像。'};
}

// giiru/event/nev1_5 只换物品，没有完成事件。离开后允许从头再做。
export const PURE_SHRINE_QUESTS=[{
  id:'pureShrine',title:'【吉鲁岛】方位的祠（能反复做）',level:65,
  state(c:ShrineContext){
    const step=shrineStep(c);
    const active=c.floor>=31601&&c.floor<=31610&&(c.floor!==31610||step.where.floor===31610);
    if(!active)step.tip='从吉鲁岛（232,271）进入。'+(step.tip??'');
    return {kind:active?'doing' as const:'todo' as const,step};
  },
}];
