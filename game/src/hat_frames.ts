// 帽子妹转身、受击回位时三个配色的站立和行走帧混入另一套发色。
export function mixedHatFrame(bmp: number) {
  const offset = bmp - 60707;
  if (offset < 0 || offset >= 3 * 1528) return false;
  const frame = offset % 1528;
  return frame <= 2 || (frame >= 11 && frame <= 16);
}
