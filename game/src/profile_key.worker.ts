// 手机单独计算同步密钥，避免占用地图渲染和登录回包的主线程。
import { scrypt } from '@noble/hashes/scrypt.js';

self.onmessage = ({ data: { password, id } }) => {
  const key = scrypt(password, id, { N: 65536, r: 8, p: 1, dkLen: 64 });
  self.postMessage(key);
};
