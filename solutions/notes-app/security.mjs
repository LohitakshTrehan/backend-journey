import dns from 'node:dns/promises';
import net from 'node:net';
export function securityHeaders() {
  const csp = ["default-src 'self'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "object-src 'none'", "base-uri 'none'", "frame-ancestors 'none'", "form-action 'self'"].join('; ');
  return (req, res, next) => {
    res.setHeader('Content-Security-Policy', csp);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    next();
  };
}
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
export function csrfGuard({ allowedOrigins = [] } = {}) {
  return (req, res, next) => {
    if (!UNSAFE.has(req.method)) return next();
    const origin = req.headers.origin;
    const crossSite = origin !== undefined ? !allowedOrigins.includes(origin) : req.headers['sec-fetch-site'] === 'cross-site';
    if (crossSite) return res.status(403).json({ error: { code: 'forbidden_origin', message: 'Cross-site requests are not allowed' } });
    const hasBody = Number(req.headers['content-length'] ?? 0) > 0 || req.headers['transfer-encoding'] !== undefined;
    if (hasBody && !req.is('application/json')) return res.status(415).json({ error: { code: 'unsupported_media_type', message: 'Send JSON' } });
    next();
  };
}
const blocked = new net.BlockList();
for (const [address, prefix] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]]) blocked.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
  // Ranges that carry an IPv4 address inside: IPv4-compatible, translated, NAT64 (two), Teredo and 6to4.
  ['::', 96], ['::ffff:0:0:0', 96], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2001::', 32], ['2002::', 16]]) blocked.addSubnet(address, prefix, 'ipv6');
export function isPrivateAddress(ip) {
  // An IPv4 address written as IPv6 (::ffff:127.0.0.1 or ::ffff:7f00:1) is checked as IPv4.
  const mapped = /^::ffff:(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(ip);
  if (mapped) {
    const [hi, lo] = [parseInt(mapped[2], 16), parseInt(mapped[3], 16)];
    return isPrivateAddress(mapped[1] ?? [hi >> 8, hi & 255, lo >> 8, lo & 255].join('.'));
  }
  const family = net.isIPv4(ip) ? 'ipv4' : net.isIPv6(ip) ? 'ipv6' : null;
  return family === null || blocked.check(ip, family);
}
const refuse = (message) => Object.assign(new Error(message), { status: 400, code: 'blocked_url' });
export async function checkUrl(input, { lookup = (host) => dns.lookup(host, { all: true }) } = {}) {
  let url;
  try { url = new URL(String(input)); } catch { throw refuse('Not a valid URL'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw refuse('Only http and https URLs are allowed');
  if (url.username || url.password) throw refuse('URLs with credentials are not allowed');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  let addresses;
  try { addresses = net.isIP(host) ? [{ address: host }] : await lookup(host); } catch { throw refuse('That address is not allowed'); } // the same answer as below, so nobody can probe which internal names exist
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) throw refuse('That address is not allowed');
  return { url, address: addresses[0].address };
}
