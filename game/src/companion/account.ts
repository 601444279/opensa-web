import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';

// 原服 CDKEYLEN=16，末位留给字符串结束符。旧号只用于读取旧存档。
export function legacyAccount(owner: string, idx: number) {
  return (owner.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14) || 'comp') + 'c' + idx;
}

export function roleAccount(owner: string, character: string, idx: number) {
  const id = new TextEncoder().encode(JSON.stringify(['opensa-companion', owner, character]));
  return 'p' + bytesToHex(sha256(id)).slice(0, 12) + 'c' + idx;
}

export function isCompanionOf(owner: unknown, target: unknown, character?: unknown) {
  if (typeof owner !== 'string' || !owner || typeof target !== 'string' || owner === target) return false;
  const idx = Number(target.slice(-1));
  if (![1,2,3,4].includes(idx)) return false;
  return target === legacyAccount(owner, idx) ||
    (typeof character === 'string' && !!character && target === roleAccount(owner, character, idx));
}
