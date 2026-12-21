// 本地存储的键名（记住账号、音量、画质、宠物自动、断线重连）。
// 老板那套（5180）和测试服（5280 等）共用同一个浏览器配置：浏览器本来就按端口分开存，这里再保险一层——
// 不是 5180 的页面，键名前面加“t端口.”，测试时怎么登录都不会改到老板那份。5180 的键名照旧，原来存的设置不丢。
const port = globalThis.location?.port ?? 'node';
const PREFIX = port === '5180' || port === '' ? '' : `t${port}.`;
export const skey = (k: string): string => PREFIX + k;

// 旧图鉴是浏览器共用的。首次升级只归给一个角色，旧键保留作迁移备份。
let role = '';
export let mainRoleName = '';
export const dexKey = (k: string) => skey(role ? k+'.'+role : k);
export function selectRole(user: string, name: string) {
  mainRoleName = name;
  role = JSON.stringify([user,name]);
  const marker = skey('sa.dexMigrated');
  const migrated = localStorage.getItem(marker);
  if (migrated) return;
  for (const suffix of ['', '.earnedCaught']) {
    const key = skey('sa.dexReward.'+name+suffix);
    const legacy = localStorage.getItem(skey('sa.dexReward.'+suffix));
    if (legacy) localStorage.setItem(key, JSON.stringify([...new Set([...JSON.parse(localStorage.getItem(key) ?? '[]'),...JSON.parse(legacy)])]));
  }
  for (const k of ['sa.pokedexCaught','sa.pokedexSeen']) {
    const old = localStorage.getItem(skey(k));
    if (old && !localStorage.getItem(dexKey(k))) localStorage.setItem(dexKey(k),old);
  }
  localStorage.setItem(marker,role);
}
