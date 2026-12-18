# ADR 0004: Cookie auth with rotating refresh tokens

Status: accepted

## Context

Tokens in localStorage can be read by any script on the page. Long-lived access tokens cannot be cut
off once stolen. A server-side session lookup on every request is simple but adds a database read.

## Decision

- A 15-minute JWT access token and a 7-day opaque refresh token, both in HttpOnly, SameSite=Lax cookies.
  The refresh cookie is only sent to `/api/v1/auth`, and only its SHA-256 hash is stored.
- Refresh tokens rotate on every use. Replaying a rotated token revokes every token from that login,
  except within 10 seconds, which covers two tabs refreshing at once.
- State-changing requests pass an Origin allow-list. Refresh, logout, chat, upload, retry and
  delete also need a double-submit CSRF header.

## Consequences

- A stolen refresh token is detected the next time either side uses the old one.
- An access token stays valid for up to 15 minutes after logout.
- Register and login have no session to protect yet, so they rely on the Origin check alone.
- Registering an existing email returns 409, which reveals the account. There is no email
  verification or password reset yet.
- Behind a reverse proxy, `TRUST_PROXY` must be set or per-IP limits see the proxy's address.
