import type { StatusStore } from '../net/status.ts';

export const petActions = { ride: '骑乘', battle: '战斗', standby: '等待', rest: '休息' };
type Action = keyof typeof petActions;
type Commands = {
  onRide(slot: number): void;
  onSelectPet(slot: number): void;
  onPetState(slot: number, state: number): void;
};

// 先检查目标，再取消旧状态。骑乘资格、出战等级等仍由服务器裁定。
export function setPetAction(s: StatusStore, no: number, target: Action, send: Commands) {
  const pet = s.pets[no];
  if (!pet) return '这只宠物已不在原位';
  const ride = s.player.ridePetNo ?? -1;
  if (target === 'ride' && ride >= 0) return '请先从当前坐骑下来';
  if (target === 'battle') {
    if (pet.hp <= 0) return '宠物需要先恢复体力';
    if (s.battlePet >= 0) return '请先收回当前出战宠物';
  }
  if (target === 'standby' && s.petState.filter((v, i) => i !== no && v === 1).length >= 4)
    return '最多四只宠物可以等待';
  if (ride === no) send.onRide(-1);
  if (s.battlePet === no) send.onSelectPet(-1);
  send.onPetState(no, target === 'standby' ? 1 : 0);
  if (target === 'battle') send.onSelectPet(no);
  if (target === 'ride') send.onRide(no);
}
