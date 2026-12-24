// sink.create 初始位置及 sink01 的 NpcWarp。山顶四块互不相通，各自只有一个洞口。
export const phoenixSpots = [
  { x: 46, y: 45, from: 20307, landing: [43, 70] },
  { x: 55, y: 49, from: 20308, landing: [62, 63] },
  { x: 32, y: 28, from: 20305, landing: [24, 38] },
  { x: 18, y: 13, from: 20304, landing: [20, 25] },
];

export function phoenixEntrance(goal: { floor: number; x: number; y: number } | null) {
  return goal?.floor === 20309 ? phoenixSpots.find(p => p.x === goal.x && p.y === goal.y)?.from : undefined;
}
