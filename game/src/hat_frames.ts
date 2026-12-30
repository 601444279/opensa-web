// 帽子妹转身、受击回位时三个配色的站立和行走帧混入另一套发色。
export function mixedHatFrame(bmp: number) {
  const offset = bmp - 60707;
  if (offset < 0 || offset >= 3 * 1528) return false;
  const frame = offset % 1528;
  return frame <= 2 || (frame >= 11 && frame <= 16);
}

// 赛亚人三套非原色发色（含绿色赛亚人）在旧高清包同一朝向的七帧叠了黄发，需回退原图。
export function mixedSaiyanFrame(bmp: number) {
  const offset = bmp - 17970;
  if (offset < 0 || offset >= 3 * 1528) return false;
  const frame = offset % 1528;
  return frame === 0 || (frame >= 11 && frame <= 16);
}

// 旧高清包存在发色叠色的人物帧统一回退原图。
export function mixedCharFrame(bmp: number) {
  return mixedHatFrame(bmp) || mixedSaiyanFrame(bmp);
}
