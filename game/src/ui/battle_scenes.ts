// 战场编号来自 EN，每号对应一张完整重绘。缺图沿用同号原版地砖。
export async function loadBattleScene(no: number) {
  if (!Number.isInteger(no) || no < 0 || no >= 220) return null;
  try {
    const image = new Image();
    image.src = `/api/battle/${String(no).padStart(3, '0')}.webp`;
    await image.decode();
    return image;
  } catch {
    return null;
  }
}
