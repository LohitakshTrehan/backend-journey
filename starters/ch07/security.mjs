import dns from 'node:dns/promises';
import net from 'node:net';

// TODO: middleware that sets, on every response:
//   Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:;
//                            object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'
//   X-Content-Type-Options: nosniff
//   Referrer-Policy: strict-origin-when-cross-origin
//   Strict-Transport-Security: max-age=31536000; includeSubDomains
export function securityHeaders() {
  return (req, res, next) => next();
}

// TODO: for POST, PUT, PATCH and DELETE only:
//   - an Origin header that isn't in allowedOrigins -> 403 forbidden_origin
//   - no Origin, but Sec-Fetch-Site: cross-site      -> 403 forbidden_origin
//   - a body that isn't application/json             -> 415 unsupported_media_type
export function csrfGuard({ allowedOrigins = [] } = {}) {
  return (req, res, next) => next();
}

// TODO: true for loopback, private, link-local (cloud metadata lives at 169.254.169.254),
// carrier-grade NAT, unspecified, multicast and reserved ranges, in IPv4 and IPv6,
// for IPv4 addresses written as IPv6 (::ffff:127.0.0.1), for the other IPv6 ranges that carry an
// IPv4 address (::/96, 64:ff9b::/96, 64:ff9b:1::/48, 2001::/32, 2002::/16), and for anything that isn't an IP.
// net.BlockList helps, but read its docs closely: Chapter 7's Break it shows a trap.
export function isPrivateAddress(ip) {
  return false;
}

// TODO: allow only http and https URLs without credentials. Resolve the host with lookup
// (all addresses) and refuse if ANY of them is private. Errors carry status 400 and
// code 'blocked_url'. Returns { url, address }.
export async function checkUrl(input, { lookup = (host) => dns.lookup(host, { all: true }) } = {}) {
  return { url: new URL(String(input)), address: null };
}
