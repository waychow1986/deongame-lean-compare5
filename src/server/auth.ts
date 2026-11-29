import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';

const N = 16384, R = 8, P = 1, LEN = 64;

function scrypt(pw: string, salt: Buffer, len: number, opts: { N: number; r: number; p: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => scryptCb(pw, salt, len, opts, (e, k) => (e ? reject(e) : resolve(k))));
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, LEN, { N, r: R, p: P });
  return ['scrypt', N, R, P, salt.toString('base64'), h.toString('base64')].join('$');
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64');
  const h = await scrypt(pw, Buffer.from(salt, 'base64'), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return timingSafeEqual(h, expected);
}

/** Used when the username does not exist so that timing does not reveal it (H-2). */
export const DUMMY_HASH = ['scrypt', N, R, P, Buffer.alloc(16).toString('base64'), Buffer.alloc(LEN).toString('base64')].join('$');

export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex');

const USERNAME_RE = /^[\p{Script=Han}A-Za-z0-9_]+$/u;
export function validateUsername(u: unknown): string | null {
  if (typeof u !== 'string' || u.length === 0) return '请输入用户名';
  const len = [...u].length;
  if (len < 2 || len > 20) return '用户名需为 2～20 个字符';
  if (!USERNAME_RE.test(u)) return '用户名只能包含汉字、英文字母、数字和下划线';
  return null;
}
export function validatePassword(p: unknown): string | null {
  if (typeof p !== 'string' || p.length === 0) return '请输入密码';
  if (p.length < 6) return '密码至少 6 个字符';
  if (p.length > 128) return '密码最多 128 个字符';
  return null;
}
