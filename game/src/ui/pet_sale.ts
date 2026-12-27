import { petLabel } from './pet_label.ts';
import type { StatusStore } from '../net/status.ts';
import type { CompanionManager } from '../companion/manager.ts';

export function petCards(s: StatusStore) {
  return s.pets.map((pet, i) => pet && {
    pet, name: petLabel(pet), level: pet.level, maxHp: pet.maxHp, riding: s.player.ridePetNo === i,
    unavailable: s.player.ridePetNo === i ? '骑乘中' : s.battlePet === i ? '出战中'
      : ({ 1: '待命中', 4: '邮件中' } as Record<number, string>)[s.petState[i]],
  });
}

// 服务端用真实队伍序号和宠物格定位，不能把离队成员或空格压缩掉。
export function petShopRows(leader: StatusStore, team: CompanionManager[], floor?: number) {
  const rows = [{ idx: 0, obj: 0, name: '主角', face: leader.face, pets: petCards(leader) }];
  leader.party.forEach((member, idx) => {
    if (!idx || !member || floor == null) return;
    const m = team.find(c => c.state.charName === member.name);
    if (!m?.session || !m.state.inParty || m.state.floor !== floor || m.state.inBattle || m.state.busy) return;
    rows.push({ idx, obj: member.id, name: m.displayName, face: m.session.status.face, pets: petCards(m.session.status) });
  });
  return rows;
}
