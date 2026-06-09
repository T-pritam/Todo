# Authentication, TOTP & API Security

This document explains, end-to-end, how a user signs in, how the time-based
one-time-password (TOTP) second factor works, how the session is represented,
and how every API route is protected. It is written against the actual code in
this repository — file paths are linked so you can jump straight to the source.

---

## 1. The big picture

This is a **single-user, self-hosted** app. There is no public sign-up form — a
single account is created by the database seed and the user is expected to
change the password after first login. Authentication is therefore really a
**two-factor login flow** rather than a multi-tenant registration system.

Two factors are required to reach any data:

1. **Something you know** — email + password (verified with bcrypt).
2. **Something you have** — a 6-digit TOTP code from an authenticator app
   (Google Authenticator, Authy, 1Password, …).

The session is a **stateless JWT** (NextAuth v5 / Auth.js, `strategy: "jwt"`),
stored in an `httpOnly`, `sameSite=strict` cookie. The JWT carries two flags —
`totpEnabled` and `totpVerified` — and the whole authorization model is derived
from those two booleans.

Key files:

| Concern | File |
|---|---|
| NextAuth config, credentials provider, JWT/session callbacks | [lib/auth.ts](../lib/auth.ts) |
| Edge-safe constants + the `deriveFlags` state machine | [lib/auth-shared.ts](../lib/auth-shared.ts) |
| Route gatekeeper (runs on every request) | [middleware.ts](../middleware.ts) |
| TOTP secret generation / QR / verification | [lib/totp.ts](../lib/totp.ts) |
| Server-side auth guards for API routes | [lib/api-helpers.ts](../lib/api-helpers.ts) |
| Login rate limiter | [lib/rate-limit.ts](../lib/rate-limit.ts) |
| Session/JWT TypeScript augmentation | [types/next-auth.d.ts](../types/next-auth.d.ts) |
| Login page | [app/(auth)/login/page.tsx](../app/(auth)/login/page.tsx) |
| TOTP setup (first time) | [app/(auth)/setup-totp/page.tsx](../app/(auth)/setup-totp/page.tsx) |
| TOTP verify (every session) | [app/(auth)/verify-totp/page.tsx](../app/(auth)/verify-totp/page.tsx) |
| Setup/confirm TOTP API | [app/api/auth/setup-totp/route.ts](../app/api/auth/setup-totp/route.ts) |
| Verify TOTP API | [app/api/auth/verify-totp/route.ts](../app/api/auth/verify-totp/route.ts) |
| Change password API | [app/api/auth/change-password/route.ts](../app/api/auth/change-password/route.ts) |

---

## 2. The three-state authentication model

Everything hinges on two booleans stored on the JWT:

- `totpEnabled` — has this user finished setting up 2FA (is there a confirmed
  secret on the account)?
- `totpVerified` — has the user entered a valid TOTP code **in this session**?

[lib/auth-shared.ts](../lib/auth-shared.ts) turns those two booleans into three
mutually-exclusive states via `deriveFlags`:

```ts
export function deriveFlags(totpEnabled, totpVerified): AuthFlags {
  return {
    needsSetup:    !totpEnabled,                  // 2FA never configured
    needsVerify:    totpEnabled && !totpVerified, // configured, but not yet this session
    authenticated:  totpEnabled &&  totpVerified, // fully logged in
  };
}
```

This single function is the source of truth and is called in **three** places —
the middleware, the session callback, and the API helpers — so the rule can
never drift between layers.

```
                 password OK
   (no token) ─────────────────▶  JWT issued: totpEnabled=?, totpVerified=false
                                          │
                 ┌────────────────────────┼─────────────────────────┐
                 │                        │                          │
          totpEnabled = false      totpEnabled = true          (after verify)
                 │                  totpVerified = false        totpVerified = true
                 ▼                        ▼                          ▼
            needsSetup               needsVerify                authenticated
          → /setup-totp             → /verify-totp              → /board (full access)
```

---

## 3. Step 1 — Login (email + password)

### Client

[app/(auth)/login/page.tsx](../app/(auth)/login/page.tsx) is a React form
validated with `zod` + `react-hook-form`. On submit it calls NextAuth's
`signIn("credentials", { email, password, redirect: false })`. It deliberately
does **not** redirect itself — it just pushes to `/board` and lets the
middleware bounce the request to the correct next step.

### Server — the credentials provider

[lib/auth.ts](../lib/auth.ts) defines a `Credentials` provider whose `authorize`
function is the heart of password login:

1. **Validate shape** — the raw input is parsed with a zod schema
   (`email` must be a valid email, `password` non-empty). Bad shape → `null`
   (generic failure).
2. **Rate-limit** — `rateLimit("login:<email>", 5, 15*60_000)` allows **5
   attempts per 15 minutes per email**. On exhaustion it throws a
   `RateLimitError`. See [§7](#7-login-rate-limiting).
3. **Look up the user** by lower-cased email. Missing user → `null`.
4. **Verify the password** with `bcrypt.compare(password, user.password)`.
   Passwords are stored only as bcrypt hashes (cost 10) — never in plaintext.
5. **Reset the limiter** on success (`resetRateLimit`) so a correct password
   clears the failure counter.
6. **Return a minimal user object** — `{ id, email, totpEnabled }`. Notably the
   TOTP *secret* is never returned to the token here.

A failed login returns `null`, which NextAuth surfaces as a generic error — the
UI never distinguishes "no such user" from "wrong password" (no user
enumeration).

### What the JWT looks like right after login

The `jwt` callback runs with the freshly-returned `user`:

```ts
token.uid          = user.id;
token.email        = user.email;
token.totpEnabled  = Boolean(user.totpEnabled);
token.totpVerified = false;   // ← always false at password-time
```

So immediately after a correct password the user has a session, but
`totpVerified` is `false`. They are **not** authenticated yet — they are only
"password-verified". The middleware will now force them down the TOTP path.

---

## 4. Step 2a — TOTP setup (first login only)

If `totpEnabled` is `false`, `deriveFlags` returns `needsSetup`, and the
middleware redirects every page to `/setup-totp`.

### Generating the secret + QR

[app/(auth)/setup-totp/page.tsx](../app/(auth)/setup-totp/page.tsx) calls
`GET /api/auth/setup-totp`
([route](../app/api/auth/setup-totp/route.ts)), which:

1. Confirms there is a logged-in (password-verified) user via `getSessionUser()`.
2. Reuses an existing **unconfirmed** secret if one is already stored, so
   re-rendering the page keeps the same QR. Otherwise (no secret, `?regenerate=1`,
   or the secret is already confirmed) it generates a fresh one with
   `generateSecret()` (otplib) and persists it to `user.totpSecret`.
3. Builds the `otpauth://` provisioning URI (`buildOtpAuthUrl`) using the
   configured `TOTP_APP_NAME` as the issuer and the user's email as the label.
4. Renders it to a data-URL QR image (`buildQrDataUrl`, the `qrcode` package).
5. Returns `{ otpauthUrl, qrDataUrl, secret }`. The plaintext `secret` is also
   returned so the user can type it manually if they can't scan.

> **Important:** at this point the secret exists in the DB but
> `totpEnabled` is still `false`. The account is *not* protected by 2FA until the
> user proves they can generate a valid code (below).

### Confirming setup

The user scans the QR, then enters the 6-digit code. The page POSTs it to
`POST /api/auth/setup-totp`, which:

1. Re-checks the session user.
2. Validates the body (`code` must match `^\d{6}$`).
3. Loads the stored `totpSecret` and calls `verifyToken(code, secret)`.
4. On success sets `totpEnabled = true`. **This is the moment 2FA becomes
   active.**

### Flipping the session to "authenticated"

The API only flips the *database* flag. The *session* (JWT) is updated on the
client via NextAuth's `update({ totpCode: code })`. That triggers the `jwt`
callback with `trigger === "update"` (see [§6](#6-the-jwt-update-trick)), which
re-verifies the code server-side and sets `token.totpVerified = true`. The user
is then redirected to `/board`, fully authenticated.

---

## 5. Step 2b — TOTP verify (every subsequent login)

Once `totpEnabled` is `true`, every new login lands in the `needsVerify` state
(because each fresh JWT starts with `totpVerified = false`). The middleware
sends the user to `/verify-totp`.

[app/(auth)/verify-totp/page.tsx](../app/(auth)/verify-totp/page.tsx):

1. Posts the 6-digit code to `POST /api/auth/verify-totp`
   ([route](../app/api/auth/verify-totp/route.ts)). That route confirms the user
   has TOTP enabled and that the code validates against the stored secret —
   returning `{ ok: true }` or a 400. **This call does not change any state**;
   it's a pre-flight check that gives the user a clear "invalid code" error.
2. Calls `update({ totpCode: code })`. As in setup, this runs the `jwt` callback
   with the code, which **re-verifies server-side** and sets
   `totpVerified = true` on the token.
3. If the refreshed session reports `user.authenticated`, it routes to `/board`.

There is also a **Sign out** button which calls `signOut({ redirectTo: "/login" })`.

> Note the verification is intentionally done twice — once by the explicit
> `/api/auth/verify-totp` route (for a friendly error) and once inside the `jwt`
> callback (the part that actually grants access). The JWT callback is the
> security boundary; the API route is UX.

---

## 6. The `jwt` update trick

The only place `totpVerified` is ever set to `true` is inside the `jwt`
callback in [lib/auth.ts](../lib/auth.ts), and only when the callback is invoked
with `trigger === "update"`:

```ts
if (trigger === "update" && token.uid) {
  const dbUser = await prisma.user.findUnique({ where: { id: token.uid } });
  if (dbUser) {
    token.totpEnabled = dbUser.totpEnabled;
    const code = session?.totpCode;                       // passed from update({ totpCode })
    if (code && dbUser.totpSecret && verifyToken(code, dbUser.totpSecret)) {
      token.totpVerified = true;
    }
  }
}
```

Why this design matters:

- The TOTP code is verified **on the server**, against the secret in the DB. The
  client can never set `totpVerified` directly — it can only *submit a code*.
- `totpEnabled` is re-read from the DB on every update, so enabling 2FA during
  setup is reflected immediately.
- Because the session is a JWT, there is no server-side session store to update;
  the re-signed token simply carries the new flag.

### The `session` callback

Whenever a session is read, the `session` callback projects the token onto a
typed `session.user` and recomputes the derived flags:

```ts
session.user.id            = token.uid;
session.user.totpEnabled   = Boolean(token.totpEnabled);
session.user.totpVerified  = Boolean(token.totpVerified);
session.user.needsSetup    = flags.needsSetup;
session.user.needsVerify   = flags.needsVerify;
session.user.authenticated = flags.authenticated;
```

The exact shape is declared in
[types/next-auth.d.ts](../types/next-auth.d.ts), which augments NextAuth's
`Session`, `User`, and `JWT` interfaces so the extra fields are fully typed.

---

## 7. Login rate limiting

[lib/rate-limit.ts](../lib/rate-limit.ts) is a tiny **in-memory, fixed-window**
limiter — a `Map<key, { count, resetAt }>`. Because this is a single-process,
single-tenant app, there's deliberately no Redis.

- Login uses key `login:<lowercased-email>`, **5 attempts / 15 minutes**.
- A successful password check calls `resetRateLimit` to clear the bucket.
- When the limit is hit, `authorize` throws `RateLimitError(retryAfterSeconds)`.
- A background `setInterval` sweeps expired buckets every 5 minutes (and
  `.unref()`s so it never holds the process open).

> Caveat to be aware of: because state lives in process memory, the limiter
> resets on restart and is per-instance. That's acceptable for this deployment
> model (one container) but would need Redis if horizontally scaled.

---

## 8. Session & cookie configuration

From [lib/auth.ts](../lib/auth.ts) and [lib/auth-shared.ts](../lib/auth-shared.ts):

- **Strategy:** `jwt` (stateless). No DB session table.
- **Lifetime:** `maxAge: 60 * 60 * 24 * 7` → **7 days**.
- **Cookie name:** `__Secure-authjs.session-token` in production-over-HTTPS,
  otherwise `authjs.session-token`. The switch is driven by `USE_SECURE_COOKIES`
  (`NODE_ENV === production` **and** `NEXTAUTH_URL` starts with `https://`).
- **Cookie flags:** `httpOnly` (no JS access → mitigates XSS token theft),
  `sameSite: "strict"` (mitigates CSRF), `path: "/"`, and `secure` when on HTTPS.
- **`trustHost: true`** — required because the app runs behind nginx as a reverse
  proxy (the forwarded host is trusted).
- The JWT is signed with `AUTH_SECRET` / `NEXTAUTH_SECRET`. [lib/env.ts](../lib/env.ts)
  mirrors `NEXTAUTH_SECRET` into `AUTH_SECRET` for NextAuth v5 compatibility and
  validates it is present at boot.

---

## 9. How the middleware guards routes

[middleware.ts](../middleware.ts) runs on (almost) every request. Its matcher
excludes static assets and `/api/auth/*` so the auth handshake itself is never
blocked:

```
matcher: "/((?!api/auth|_next/static|_next/image|favicon.ico|fonts|.*\.svg$).*)"
```

It decodes the JWT directly with `getToken` (edge-safe — it does **not** import
Prisma) using the shared cookie name / secure flag, then branches:

| Token state | Page request | API request (`/api/*`) |
|---|---|---|
| **No token** | redirect → `/login` (auth pages allowed through) | `401 Unauthorized` |
| **needsSetup** | redirect → `/setup-totp` | `/api/auth/*` allowed, else `403 TOTP setup required` |
| **needsVerify** | redirect → `/verify-totp` | `/api/auth/*` allowed, else `403 TOTP verification required` |
| **authenticated** | allowed; auth pages bounce → `/board` | allowed |

So an attacker who has only the password (a token with `totpVerified=false`)
cannot reach any data API — the middleware returns `403` before the route even
runs.

---

## 10. How API routes are secured (defense in depth)

The middleware is the first gate, but **every data route independently
re-checks** authorization server-side using [lib/api-helpers.ts](../lib/api-helpers.ts).
This is deliberate defense-in-depth: routes don't trust that the middleware ran.

### `getSessionUser()`
Calls `auth()` (reads + verifies the JWT) and returns the typed session user,
or `null`. Used by routes that must be reachable *before* full auth — the TOTP
setup/verify routes — because at that point `authenticated` is still false.

### `requireAuth()`
The guard used by **all task/occurrence/settings/analytics** routes. It is
stricter — it requires the user to be **fully authenticated** (password + TOTP):

```ts
const user = await getSessionUser();
if (!user)              return 401 Unauthorized;
if (!user.authenticated) return 403 Two-factor authentication required;
return { user };
```

Example consumer — [app/api/tasks/route.ts](../app/api/tasks/route.ts):

```ts
const authed = await requireAuth();
if ("error" in authed) return authed.error;
// ...always scope queries to authed.user.id:
prisma.task.findMany({ where: { userId: authed.user.id }, ... });
```

Note that every query is scoped by `authed.user.id` — even though it's a
single-user app, ownership is enforced at the data layer, never trusting a
client-supplied user id.

### Input validation
`parseBody(request, zodSchema)` parses JSON and validates it against a zod
schema, returning a `400` for malformed JSON and a `422 Validation failed`
(with a flattened list of issues) for schema violations. Every mutating route
runs its body through this before touching the DB.

### Error handling
`serverError(e)` logs server-side and returns a generic
`500 Internal server error` — internal details are never leaked to the client.

### Server Component guard
Page-level protection is layered too: the dashboard server layout
([app/(dashboard)/layout.tsx](../app/(dashboard)/layout.tsx)) calls
`getSessionUser()` and `redirect()`s unauthenticated or unverified users before
any dashboard UI renders.

---

## 11. TOTP internals

[lib/totp.ts](../lib/totp.ts) wraps the `otplib` library:

- `generateSecret()` → a base32 shared secret stored in `user.totpSecret`.
- `buildOtpAuthUrl(email, secret)` → an `otpauth://totp/...` provisioning URI
  with `issuer = TOTP_APP_NAME` and `label = email`.
- `buildQrDataUrl(url)` → renders the URI to a PNG data-URL via `qrcode`.
- `verifyToken(token, secret)` → `verifySync` with **`epochTolerance: 30`**,
  i.e. ±30 s (one time-step) of clock drift is accepted so slightly out-of-sync
  device clocks still validate. Input is trimmed; any thrown error → `false`.

Standard TOTP parameters apply (6 digits, 30-second period, SHA-1) as provided
by otplib's defaults.

---

## 12. Password management

[app/api/auth/change-password/route.ts](../app/api/auth/change-password/route.ts):

- Guarded by `requireAuth()` (must be fully authenticated).
- Body validated: `currentPassword` non-empty, `newPassword` 8–100 chars.
- Verifies `currentPassword` with `bcrypt.compare` before allowing the change
  (so a stolen session alone can't silently rotate the password).
- Stores the new password as a fresh `bcrypt.hash(newPassword, 10)`.

The initial credentials come from the seed
([prisma/seed.ts](../prisma/seed.ts)): `admin@todo.app` / `Admin@123`, which the
seed output explicitly tells the user to change after first login.

---

## 13. End-to-end sequence (first-ever login)

```
Browser                middleware            /api/auth (NextAuth)         DB
  │  GET /board            │                        │                     │
  │───────────────────────▶│  no token → 302 /login │                     │
  │◀───────────────────────│                        │                     │
  │  submit email+pw  ───────────── signIn() ───────▶ authorize()         │
  │                        │                        │  rate-limit check   │
  │                        │                        │  bcrypt.compare ───▶│
  │                        │                        │  jwt: verified=false│
  │◀──────── Set-Cookie (session JWT) ──────────────│                     │
  │  GET /board            │ needsSetup → 302 /setup-totp                 │
  │  GET /api/auth/setup-totp ───────────────────────▶ generate secret ─▶│
  │◀──── { qrDataUrl, secret } ──────────────────────│                    │
  │  POST /api/auth/setup-totp {code} ───────────────▶ verifyToken ✓      │
  │                        │                        │  totpEnabled=true ─▶│
  │  update({ totpCode })  ──────── jwt(trigger=update) ─ verifyToken ✓   │
  │◀──── new JWT: totpVerified=true ─────────────────│                    │
  │  GET /board            │ authenticated → 200 OK │                     │
```

For a **returning** login the flow is identical except the middleware sends the
user to `/verify-totp` (state `needsVerify`) instead of `/setup-totp`, and there
is no secret generation.

---

## 14. Security properties summary

- **Two factors enforced** — no data API is reachable with only a password
  (middleware 403 + `requireAuth` 403).
- **Server-side TOTP verification** — the client can submit a code but can never
  set the "verified" flag itself.
- **bcrypt password hashing** (cost 10); plaintext is never stored or returned.
- **No user enumeration** — login failures are generic.
- **Brute-force resistance** — 5 logins / 15 min per email, reset on success.
- **Hardened cookies** — `httpOnly`, `sameSite=strict`, `secure` on HTTPS.
- **Stateless JWT** sessions, 7-day expiry, signed with a required secret.
- **Strict input validation** (zod) and generic error responses on every route.
- **Per-user data scoping** on every query via `authed.user.id`.
- **Layered enforcement** — middleware, server components, and per-route guards
  all independently apply the same `deriveFlags` rule.
- **Transport security** handled at the edge by nginx (HSTS, TLS 1.2/1.3,
  security headers) — see [DOCKER.md](./DOCKER.md).
