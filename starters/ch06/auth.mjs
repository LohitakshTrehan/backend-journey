import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from './passwords.mjs';

const SESSION_SECONDS = 7 * 24 * 60 * 60;
// At most 254 characters, checked first: without the limit, a crafted 100 KB email keeps this regex busy for many seconds.
const EMAIL = /^(?=.{1,254}$)[^@\s\0]+@[^@\s\0]+\.[^@\s\0]+$/;

export const sha256 = (value) => createHash('sha256').update(value).digest();

// "a=1; sid=xyz" -> { a: '1', sid: 'xyz' }
export function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    try {
      cookies[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {} // a malformed cookie, perhaps another app's on localhost: skip it
  }
  return cookies;
}

// The session cookie: unreadable by page scripts (HttpOnly), not sent on cross-site POSTs (SameSite=Lax).
export function sessionCookie(token, { secure, maxAgeSeconds }) {
  return [`sid=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${maxAgeSeconds}`, ...(secure ? ['Secure'] : [])].join('; ');
}

export function createAuth({ pool, secureCookies = true }) {
  const router = express.Router();

  // TODO: make a random 32-byte token (base64url), store ONLY sha256(token) in sessions with an
  // expiry SESSION_SECONDS from now, and add the cookie with res.append('Set-Cookie', ...).
  // Sign-up and login pass the password hash they just checked. Then add the row only if that is still
  // the user's password_hash, in the same statement:
  //   INSERT INTO sessions (...) SELECT ... FROM users WHERE id = $2 AND password_hash = $4 FOR KEY SHARE
  // because google.mjs may have switched the password off while scrypt ran, and FOR KEY SHARE waits for
  // it to finish. google.mjs itself passes no hash. Return whether a session started.
  async function startSession(res, userId, passwordHash = null) {}

  // TODO: read the sid cookie, find an unexpired session for sha256(sid), and set
  // req.user = { id, email, role }. Otherwise answer 401 { error: { code: 'unauthenticated' } }.
  async function requireUser(req, res, next) {}

  // TODO: POST /auth/signup  { email, password } -> 201 user and a session; email is trimmed and
  //       lowercased; 400 for a bad email (see EMAIL) or a password outside 12-200 characters;
  //       409 email_taken.
  // TODO: POST /auth/login   -> 200 user and a NEW session; 401 invalid_credentials, with the
  //       same body, for an unknown email, for a wrong password, and when no session started.
  // TODO: POST /auth/logout  -> delete the session, clear the cookie (Max-Age=0), 204.
  // TODO: GET  /auth/me      -> the signed-in user, or 401.
  // A user in a response is only { id, email, role }: never the password hash.

  return { router, requireUser, startSession };
}
