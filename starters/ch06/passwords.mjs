import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
// scrypt's cost settings. N matters most: doubling it doubles an attacker's work, and yours.
const N = 32768, R = 8, P = 1, KEY_BYTES = 64, MAXMEM = 64 * 1024 * 1024;

// Returns "scrypt$N$r$p$<salt>$<hash>", with salt and hash in base64.
// Use a fresh 16-byte random salt for every call.
export async function hashPassword(password) {
  throw new Error('not implemented');
}

// True when password matches the stored string. For anything malformed, return false; never throw.
// Compare the hashes with timingSafeEqual, so response time can't reveal how many bytes matched.
export async function verifyPassword(password, stored) {
  throw new Error('not implemented');
}
