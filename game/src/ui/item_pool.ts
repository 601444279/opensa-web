// 领取按服务端实槽回复，不能用页内序号。旧服没有分页头时使用原来的一基序号。
//
// 仓库一键整理服务端接口说明（原地重排，不经取出/存回，不改存档结构）：
// - 客户端在 WIN.POOLMAIN（领取模式且服务端带 page: 头与 @token）点击「一键整理」时，
//   以 windowReply(w, 0, "sort:auto:<page>:0") 发送请求（page 为当前 0-based 页码，末尾 0 表示仓库）。
// - 服务端收到 "sort:auto:<page>:0" 后，仅在内存里对当前角色的仓库槽位（poolitem）原地排序并前移填补空洞
//   （可按类别/名称/等级排序，严禁通过取出到背包再存回的方式实现，也不新增/修改存档字段），
//   随后下发整理后对应页（若当前页已空则回退到有效页）的 WIN.POOLMAIN 窗口刷新界面。
export interface PoolItem {
  name: string;
  gfx: number;
  detail: string;
  qty: number;
  price: number;
  blocked: boolean;
  slot: string;
}

export interface PoolCell {
  slot: number;
  token: number | null;
  item: PoolItem | null;
  acceptsDrop: boolean;
}

function parseToken(slot: string): number | null {
  const at = slot.indexOf('@');
  if (at < 0) return null;
  const n = Number(slot.slice(at + 1));
  return Number.isFinite(n) ? n : null;
}

export function poolTidyCommand(page: number, owner = 0): string {
  const safePage = Number.isFinite(page) ? Math.max(0, Math.floor(page)) : 0;
  return `sort:auto:${safePage}:${owner}`;
}

export function poolPage(text: string, requested = 0) {
  const f = text.split('|'), draw = f[0] === '1';
  const remote = draw && f[4]?.startsWith('page:');
  const [current, count, capacity, size] = remote ? f[4].slice(5).split(':').map(Number) : [0, 0, 0, 48];
  const bagParts = !draw && f[5]?.startsWith('bag:') ? f[5].slice(4).split(':').map(Number) : [];
  const bag = bagParts[0] || 0;
  const bagCap = bagParts[1] || 0;
  const items: PoolItem[] = [];
  for (let i = draw ? 5 : 6; i + 6 < f.length; i += 7) {
    items.push({
      name: f[i], gfx: Number(f[i + (draw ? 4 : 3)]), detail: f[i + (draw ? 5 : 4)],
      qty: Number(f[i + (draw ? 6 : 5)]) || 1, price: draw ? 0 : Number(f[i + 2]),
      blocked: !draw && f[i + 1] === '1',
      slot: draw ? (remote ? f[i + 1] : String(items.length + 1)) : f[i + 6],
    });
  }
  const total = remote ? count : items.length;
  const pages = remote
    ? (total > 0 ? Math.max(1, Math.ceil((capacity || total) / size)) : 1)
    : Math.max(1, Math.ceil((bagCap || items.length) / size));
  const page = remote ? Math.min(current, pages - 1) : Math.min(requested, pages - 1);
  const pageItems = remote ? items : items.slice(page * size, (page + 1) * size);
  const hasTokens = items.some(it => parseToken(it.slot) !== null);

  let cells: PoolCell[];
  if (remote || (!draw && bagCap > 0)) {
    const base = remote ? page * size + 1 : 10 + page * size;
    const maxSlot = remote ? (capacity || (page + 1) * size) : 9 + bagCap;
    const placed: (PoolItem | null)[] = Array(size).fill(null);
    const overflow: PoolItem[] = [];
    for (const it of items) {
      const n = parseInt(it.slot, 10);
      const pos = n - base;
      if (pos >= 0 && pos < size && !placed[pos]) placed[pos] = it;
      else if (remote) overflow.push(it);
    }
    for (const it of overflow) {
      const freePos = placed.indexOf(null);
      if (freePos >= 0) placed[freePos] = it;
    }
    cells = placed.map((item, i) => {
      const slot = base + i;
      const valid = slot <= maxSlot;
      const token = item ? parseToken(item.slot) : -1;
      const acceptsDrop = valid && (item ? token !== null : hasTokens);
      return { slot, token, item, acceptsDrop };
    });
  } else {
    cells = Array.from({ length: size }, (_, i) => ({
      slot: 0, token: null, item: pageItems[i] ?? null, acceptsDrop: false,
    }));
  }

  const tidySupported = draw && remote && (items.length > 0 ? hasTokens : total > 0);
  const canTidy = tidySupported && total > 0;

  return {
    draw, remote, bag, bagCap, total, size, page, pages, capacity,
    free: draw ? capacity - total : Number(f[1]),
    items: pageItems, cells, tidySupported, canTidy,
  };
}
