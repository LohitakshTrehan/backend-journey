// Signed URLs for the caching edge (Chapter 36). The edge, nginx's secure_link module, recomputes the
// signature from the URL and a secret only it and the app know, and refuses a URL that doesn't match
// (403) or has expired (410). It never asks the app.
import { createHash } from 'node:crypto';

// Returns a URL for the object at key, through the edge, that works until a whole hour at least
// ttlSeconds from now: `${base}/media/${key}?exp=${exp}&sig=${sig}`. exp is that hour, in Unix
// seconds, and sig is the MD5 of `${exp}/media/${key} ${secret}`, in base64url without padding: what
// nginx computes from secure_link_md5 "$secure_link_expires$uri <secret>". Rounding exp to the hour
// gives every request in that hour the same URL, so a browser can reuse its cached copy.
export function signMediaUrl(key, { secret, now = Date.now(), ttlSeconds = 3600, base = '' }) {
  const exp = Math.ceil((Math.floor(now / 1000) + ttlSeconds) / 3600) * 3600;
  const uri = `/media/${key}`;
  const sig = createHash('md5').update(`${exp}${uri} ${secret}`).digest('base64url');
  return `${base}${uri}?exp=${exp}&sig=${sig}`;
}
