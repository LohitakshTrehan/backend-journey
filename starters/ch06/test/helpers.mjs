import express from 'express';

// A stand-in for createAuth() in tests that aren't about signing in:
// every request counts as signed in as `user`.
export const TEST_USER = Object.freeze({ id: '00000000-0000-4000-8000-000000000001', email: 'test@example.com', role: 'user' });

export function fakeAuth(user = TEST_USER) {
  return { router: express.Router(), requireUser: (req, res, next) => { req.user = user; next(); } };
}
