// Signed URLs for the caching edge (Chapter 36). The edge, nginx's secure_link module, recomputes the
// signature from the URL and a secret only it and the app know, and refuses a URL that doesn't match
// (403) or has expired (410). It never asks the app.
import { createHash } from 'node:crypto';

// Returns a URL for the object at key, through the edge, that works until a whole hour at least
// ttlSeconds from now: `${base}/media/${key}?exp=${exp}&sig=${sig}`. exp is that hour, in Unix
// seconds, and sig is the MD5 of `${exp}/media/${key} ${secret}`, in base64url without padding: what
// nginx computes from secure_link_md5 "$secure_link_expires$uri <secret>". Rounding exp to the hour
// gives every request in that hour the same URL, so a browser can reuse its cached copy.
//
// TODO (Step 5).
export function signMediaUrl(key, { secret, now = Date.now(), ttlSeconds = 3600, base = '' }) {
  throw new Error('signMediaUrl: not written yet (Step 5)');
}
