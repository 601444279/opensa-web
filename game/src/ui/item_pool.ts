// 领取按服务端实槽回复，不能用页内序号。旧服没有分页头时使用原来的一基序号。
export function poolPage(text: string, requested = 0) {
  const f = text.split('|'), draw = f[0] === '1';
  const remote = draw && f[4]?.startsWith('page:');
  const [current, count, capacity, size] = remote ? f[4].slice(5).split(':').map(Number) : [0, 0, 0, 48];
  const bag = !draw && f[5]?.startsWith('bag:') ? Number(f[5].slice(4)) : 0;
  const items = [];
  for (let i = draw ? 5 : 6; i + 6 < f.length; i += 7) {
    items.push({
      name: f[i], gfx: Number(f[i + (draw ? 4 : 3)]), detail: f[i + (draw ? 5 : 4)],
      qty: Number(f[i + (draw ? 6 : 5)]) || 1, price: draw ? 0 : Number(f[i + 2]),
      blocked: !draw && f[i + 1] === '1',
      slot: draw ? (remote ? f[i + 1] : String(items.length + 1)) : f[i + 6],
    });
  }
  const total = remote ? count : items.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = remote ? current : Math.min(requested, pages - 1);
  return { draw, remote, bag, total, size, page, pages, capacity, free: draw ? capacity - total : Number(f[1]),
    items: remote ? items : items.slice(page * size, (page + 1) * size) };
}
