import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scryptAsync = promisify(scrypt);
const N = 32768, R = 8, P = 1, KEY_BYTES = 64, MAXMEM = 64 * 1024 * 1024;
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_BYTES, { N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64');
  if (expected.length !== KEY_BYTES) return false;
  try {
    const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), KEY_BYTES, { N: Number(n), r: Number(r), p: Number(p), maxmem: MAXMEM });
    return timingSafeEqual(actual, expected);
  } catch {
    return false; // impossible parameters, such as N that isn't a power of two
  }
}
