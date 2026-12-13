// 本地存储的键名（记住账号、音量、画质、宠物自动、断线重连）。
// 老板那套（5180）和测试服（5280 等）共用同一个浏览器配置：浏览器本来就按端口分开存，这里再保险一层——
// 不是 5180 的页面，键名前面加“t端口.”，测试时怎么登录都不会改到老板那份。5180 的键名照旧，原来存的设置不丢。
const port = location.port;
const PREFIX = port === '5180' || port === '' ? '' : `t${port}.`;
export const skey = (k: string): string => PREFIX + k;
