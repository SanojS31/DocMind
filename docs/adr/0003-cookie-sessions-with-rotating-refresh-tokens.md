# ADR 0003: Cookie sessions with short-lived access tokens and rotating refresh tokens

Status: accepted

## Decision

- Passwords are hashed with Argon2id (19 MiB, 2 iterations, 1 lane).
- Login issues three cookies: a 15-minute JWT access token (`dm_at`, HttpOnly), a 7-day opaque refresh
  token (`dm_rt`, HttpOnly, sent only to `/api/v1/auth`), and a readable CSRF token (`dm_csrf`).
- Refresh tokens are random, stored only as SHA-256 hashes, and rotated on every use. Tokens from one
  login share a `familyId`. Replaying a rotated token revokes the whole family (theft detection),
  except inside a 10-second grace window that covers two browser tabs refreshing at once.
- State-changing requests are protected by SameSite=Lax, an Origin allow-list, and a double-submit CSRF
  token on refresh and logout (and on every authenticated mutation added later).
- Rate limits live in Redis: 30 auth requests per IP per 15 minutes, and 8 login attempts per
  IP+email per 15 minutes, with a 15-minute block. If Redis is down, an in-memory limiter takes over.

## Why

HttpOnly cookies keep tokens out of reach of page scripts, which removes the most common token-theft
route. Rotation plus reuse detection limits the damage of a stolen refresh token. Hashing stored tokens
means a database leak does not leak usable sessions.

## Known limitations (accepted for now)

- Access tokens are stateless, so a token stays valid for up to 15 minutes after logout.
- Registering with an existing email returns 409, which reveals that the email has an account.
- Requests without an Origin header (curl, server-to-server) skip the Origin check. They carry no
  browser cookies unless the caller attaches them.
- Rate limiting by IP needs `TRUST_PROXY` set correctly behind a reverse proxy.
- Locally the API connects to MongoDB as the root user. Create a least-privilege user before deploying.
- No email verification or password reset yet.

## Rejected

- JWTs in localStorage: readable by any script on the page.
- Long-lived access tokens: no way to cut off a stolen token.
- Server-side sessions only: simpler, but every request would need a session lookup.
