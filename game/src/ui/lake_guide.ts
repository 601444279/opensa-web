import type { CompanionManager } from '../companion/manager.ts';

export async function requestLakeGuide(
  companions: Pick<CompanionManager, 'state' | 'leave'>[],
  ask: (text: string) => Promise<boolean>, nearby: () => boolean,
  inParty: () => boolean, party: (request: 0 | 1) => void, tell: (text: string) => void,
) {
  const team = companions.filter(m => m.state.joined || m.state.inParty);
  if (team.length || inParty()) {
    if (team.some(m => m.state.busy)) return tell('伙伴正在操作，请稍后再点带路人。');
    if (!await ask('要先解散队伍、让伙伴回村吗？再点带路人即可组队，过湖后可在「状况」召回伙伴。') || !nearby()) return;
    for (const m of team) {
      if (!nearby()) return;
      if (!await m.leave()) return tell('伙伴尚未离队，请稍后再点带路人。');
    }
    if (inParty() && nearby()) party(0);
    tell('队伍解散后，再点带路人确认组队。');
    return;
  }
  if (!await ask('要加入巴那姆湖带路人的队伍吗？刚靠岸若提示不能中途加入，等几秒再点带路人或「前往」。入队后在聊天栏说「出发」。')) return;
  if (!nearby() || inParty()) return tell('请单人站在带路人旁边，再点他组队。');
  party(1);
}
