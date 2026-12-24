import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from './passwords.mjs';
const SESSION_SECONDS = 7 * 24 * 60 * 60;
// At most 254 characters, checked first: without the limit, a crafted 100 KB email keeps this regex busy for many seconds.
const EMAIL = /^(?=.{1,254}$)[^@\s\0]+@[^@\s\0]+\.[^@\s\0]+$/;
export const sha256 = (value) => createHash('sha256').update(value).digest();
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
export function sessionCookie(token, { secure, maxAgeSeconds }) {
  return [`sid=${token}`, 'HttpOnly', 'SameSite=Lax', 'Path=/', `Max-Age=${maxAgeSeconds}`, ...(secure ? ['Secure'] : [])].join('; ');
}
export function createAuth({ pool, secureCookies = true }) {
  const router = express.Router();
  const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
  const publicUser = (u) => ({ id: u.id, email: u.email, role: u.role });
  // With a passwordHash, starts the session only if it's still the user's: Google sign-in may have switched it off
  // while scrypt ran. FOR KEY SHARE makes this wait for a Google sign-in that is linking the account right now.
  // Returns whether it started one.
  async function startSession(res, userId, passwordHash = null) {
    const token = randomBytes(32).toString('base64url');
    const { rowCount } = await pool.query(`INSERT INTO sessions (token_hash, user_id, expires_at)
      SELECT $1, id, now() + make_interval(secs => $3) FROM users
      WHERE id = $2 AND ($4::text IS NULL OR password_hash = $4) FOR KEY SHARE`, [sha256(token), userId, SESSION_SECONDS, passwordHash]);
    if (rowCount === 0) return false;
    res.append('Set-Cookie', sessionCookie(token, { secure: secureCookies, maxAgeSeconds: SESSION_SECONDS }));
    return true;
  }
  // The user a session token belongs to, or null. requireUser reads the token from the cookie;
  // the gRPC server (Chapter 10) reads it from call metadata.
  async function userForToken(token) {
    if (typeof token !== 'string' || !token) return null;
    const { rows } = await pool.query('SELECT u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()', [sha256(token)]);
    return rows[0] ?? null;
  }
  async function requireUser(req, res, next) {
    const user = await userForToken(parseCookies(req.headers.cookie).sid);
    if (!user) return fail(res, 401, 'unauthenticated', 'Sign in first');
    req.user = user;
    next();
  }
  const credentials = (body) => ({
    email: typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '',
    password: typeof body?.password === 'string' ? body.password : '',
  });
  router.post('/auth/signup', async (req, res) => {
    const { email, password } = credentials(req.body);
    if (!EMAIL.test(email)) return fail(res, 400, 'invalid_request', 'A valid email is required');
    if (password.length < 12 || password.length > 200) return fail(res, 400, 'invalid_request', 'Password must be 12 to 200 characters');
    let user;
    const passwordHash = await hashPassword(password);
    try {
      ({ rows: [user] } = await pool.query('INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, role', [email, passwordHash]));
    } catch (err) {
      if (err.code === '23505') return fail(res, 409, 'email_taken', 'That email already has an account');
      throw err;
    }
    await startSession(res, user.id, passwordHash);
    res.status(201).json(publicUser(user));
  });
  router.post('/auth/login', async (req, res) => {
    const { email, password } = credentials(req.body);
    const { rows: [user] } = await pool.query('SELECT id, email, role, password_hash FROM users WHERE email = $1', [email]);
    const ok = user?.password_hash ? await verifyPassword(password, user.password_hash) : (await hashPassword(password), false);
    if (!ok || !(await startSession(res, user.id, user.password_hash))) return fail(res, 401, 'invalid_credentials', 'Wrong email or password');
    res.json(publicUser(user));
  });
  router.post('/auth/logout', async (req, res) => {
    const token = parseCookies(req.headers.cookie).sid;
    if (token) await pool.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
    res.append('Set-Cookie', sessionCookie('', { secure: secureCookies, maxAgeSeconds: 0 }));
    res.status(204).end();
  });
  router.get('/auth/me', requireUser, (req, res) => res.json(publicUser(req.user)));
  return { router, requireUser, startSession, userForToken };
}
