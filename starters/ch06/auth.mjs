import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from './passwords.mjs';

const SESSION_SECONDS = 7 * 24 * 60 * 60;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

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
  async function startSession(res, userId) {}

  // TODO: read the sid cookie, find an unexpired session for sha256(sid), and set
  // req.user = { id, email, role }. Otherwise answer 401 { error: { code: 'unauthenticated' } }.
  async function requireUser(req, res, next) {}

  // TODO: POST /auth/signup  { email, password } -> 201 user and a session; email is trimmed and
  //       lowercased; 400 for a bad email or a password outside 12-200 characters; 409 email_taken.
  // TODO: POST /auth/login   -> 200 user and a NEW session; 401 invalid_credentials, with the
  //       same body, for an unknown email and for a wrong password.
  // TODO: POST /auth/logout  -> delete the session, clear the cookie (Max-Age=0), 204.
  // TODO: GET  /auth/me      -> the signed-in user, or 401.
  // A user in a response is only { id, email, role }: never the password hash.

  return { router, requireUser, startSession };
}
