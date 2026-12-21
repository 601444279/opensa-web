// 每系连续三个尺寸。列表与战斗使用大、小两档，保持原版地水火风顺序。
export function petElements(p: {earth: number; water: number; fire: number; wind: number}) {
  return [p.earth, p.water, p.fire, p.wind].flatMap((v,i) =>
    v > 0 ? [25120 + i * 3 + (v > 50 ? 0 : 2)] : []
  ).slice(0,2);
}

// 旧高清包的 25129、25131 误用了地。沿用小图标尺寸，只替换贴图来源。
export function fixWindIcons(manifest: Record<string, {file?: string}>) {
  const wind = manifest[25135]?.file;
  if (!wind) return;
  for (const id of [25129, 25131]) {
    if (manifest[id]?.file === id + '.png') manifest[id].file = wind;
  }
}
