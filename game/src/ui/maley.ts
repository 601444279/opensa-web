// 服务端按绿、蓝、红、黄各占五位。收集数包含已镶嵌、已喂掉的部分。
export function maleyProgress(values: number[] = [], gen: number) {
  const unpack = (field: number) => [0, 5, 10, 15].map(shift => (values[field] >> shift) & 31);
  const sum = (field: number) => unpack(field).reduce((a, b) => a + b, 0);
  const collected = unpack(gen === 1 ? 0 : 3);
  const fed = sum(gen === 1 ? 2 : 4);
  const ready = sum(gen === 1 ? 1 : 3) - fed;
  const names = gen === 1 ? ['地','水','火','风'] : ['绿','蓝','红','黄'];
  return { fed, ready, collected, full: fed === 80, summary: names.map((n,i) => n + collected[i] + '/20').join(' · ') };
}
