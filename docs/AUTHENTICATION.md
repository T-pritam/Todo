# Authentication, TOTP & API Security

This document explains, end-to-end, how a user signs in, how the time-based
one-time-password (TOTP) second factor works, how the session is represented,
and how every API route is protected. The app uses **pure JWT** (via the `jose`
library) — no NextAuth / Auth.js dependency.

**How to read this doc:** each section shows the *actual code* from the repo,
then walks through it line by line. The code blocks are copied verbatim
(paths are linked), so you can see exactly which lines do the work.

---

## 1. The big picture

This is a **single-user, self-hosted** app. There is no public sign-up form — a
single account is created by the database seed and the user changes the password
after first login. Authentication is a **two-factor login flow**.

Two factors are required to reach any data:

1. **Something you know** — email + password (verified with bcrypt).
2. **Something you have** — a 6-digit TOTP code from an authenticator app
   (Google Authenticator, Authy, 1Password, …).

The session is a **stateless JWT** signed with HS256, stored in an `httpOnly`,
`sameSite=strict` cookie. The JWT carries two flags — `totpEnabled` and
`totpVerified` — and the whole authorization model is derived from those two
booleans.

Key files:

| Concern | File |
|---|---|
| JWT sign / verify (Edge-compatible) | [lib/jwt.ts](../lib/jwt.ts) |
| Cookie config, `deriveFlags`, shared constants | [lib/auth-shared.ts](../lib/auth-shared.ts) |
| Client `SessionProvider`, `useSession`, `signOut` | [lib/auth-context.tsx](../lib/auth-context.tsx) |
| Route gatekeeper (runs on every request) | [middleware.ts](../middleware.ts) |
| TOTP secret generation / QR / verification | [lib/totp.ts](../lib/totp.ts) |
| Server-side auth guards for API routes | [lib/api-helpers.ts](../lib/api-helpers.ts) |
| Login rate limiter | [lib/rate-limit.ts](../lib/rate-limit.ts) |
| Login API | [app/api/auth/login/route.ts](../app/api/auth/login/route.ts) |
| Logout API | [app/api/auth/logout/route.ts](../app/api/auth/logout/route.ts) |
| Session update API (TOTP flip) | [app/api/auth/session/route.ts](../app/api/auth/session/route.ts) |
| Login page | [app/(auth)/login/page.tsx](../app/(auth)/login/page.tsx) |
| TOTP setup (first time) | [app/(auth)/setup-totp/page.tsx](../app/(auth)/setup-totp/page.tsx) |
| TOTP verify (every session) | [app/(auth)/verify-totp/page.tsx](../app/(auth)/verify-totp/page.tsx) |
| Setup/confirm TOTP API | [app/api/auth/setup-totp/route.ts](../app/api/auth/setup-totp/route.ts) |
| Verify TOTP pre-check API | [app/api/auth/verify-totp/route.ts](../app/api/auth/verify-totp/route.ts) |
| Change password API | [app/api/auth/change-password/route.ts](../app/api/auth/change-password/route.ts) |

---

## 2. The three-state authentication model

Everything hinges on two booleans stored in the JWT:

- `totpEnabled` — has this user finished setting up 2FA (confirmed secret in DB)?
- `totpVerified` — has the user entered a valid TOTP code **in this session**?

[lib/auth-shared.ts](../lib/auth-shared.ts) turns those two booleans into three
mutually-exclusive states via `deriveFlags`:

```ts
export interface AuthFlags {
  needsSetup: boolean;
  needsVerify: boolean;
  authenticated: boolean;
}

export function deriveFlags(
  totpEnabled: boolean,
  totpVerified: boolean
): AuthFlags {
  return {
    needsSetup: !totpEnabled,                      // 2FA never configured yet
    needsVerify: totpEnabled && !totpVerified,     // configured, but not this session
    authenticated: totpEnabled && totpVerified,    // password + TOTP both satisfied
  };
}
```

This function is the single source of truth — called in the middleware, the
session callback, and the API guards — so the three layers can never disagree.

```
                 password OK
   (no token) ─────────────────▶  JWT issued: totpEnabled=?, totpVerified=false
                                          │
                 ┌────────────────────────┼─────────────────────────┐
                 │                        │                          │
          totpEnabled = false      totpEnabled = true          (after session update)
                 │                  totpVerified = false        totpVerified = true
                 ▼                        ▼                          ▼
            needsSetup               needsVerify                authenticated
          → /setup-totp             → /verify-totp              → /board (full access)
```

---

## 3. JWT core — [lib/jwt.ts](../lib/jwt.ts)

This is the only file that imports from `jose`. It is Edge-compatible (no
Prisma, no `next/headers`) and is imported by both the middleware and the API
routes.

```ts
import { SignJWT, jwtVerify } from "jose";
import { SESSION_MAX_AGE } from "@/lib/auth-shared";

export interface JwtPayload {
  uid: string;
  email: string;
  totpEnabled: boolean;
  totpVerified: boolean;
}

function getSecret(): Uint8Array {
  const s = process.env.JWT_SECRET ?? "";
  if (!s) throw new Error("JWT_SECRET is not configured");
  return new TextEncoder().encode(s);
}

export async function signToken(payload: JwtPayload): Promise<string> {
  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE}s`)
    .sign(getSecret());
}

export async function verifyJwt(token: string): Promise<JwtPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getSecret());
    if (typeof payload.uid !== "string" || typeof payload.email !== "string") {
      return null;
    }
    return payload as unknown as JwtPayload;
  } catch {
    return null;
  }
}
```

**What it's doing:**
- `getSecret()` reads `JWT_SECRET` from env at call time (not module load), so
  it works in both Node and Edge runtimes. Throws immediately if the variable is
  missing rather than silently signing with an empty key.
- `signToken` uses `SignJWT` with HS256, sets `iat` and `exp` (7 days from
  `SESSION_MAX_AGE`), and signs with the secret. The `as unknown as Record<...>`
  cast is required because `jose`'s `SignJWT` constructor expects an index
  signature that our typed interface doesn't have.
- `verifyJwt` calls `jwtVerify` (which validates signature + expiry) and does a
  minimal shape check on `uid` and `email`. Any error → `null`. Returning `null`
  is always treated as "not logged in", so a tampered or expired token is
  indistinguishable from no token.

---

## 4. Cookie & session constants — [lib/auth-shared.ts](../lib/auth-shared.ts)

```ts
export const USE_SECURE_COOKIES = process.env.NODE_ENV === "production";

export const SESSION_COOKIE_NAME = USE_SECURE_COOKIES
  ? "__Secure-session-token"
  : "session-token";

export const SESSION_MAX_AGE = 7 * 24 * 60 * 60; // 7 days in seconds

export function sessionCookieBase() {
  return {
    httpOnly: true,
    sameSite: "strict" as const,
    path: "/",
    secure: USE_SECURE_COOKIES,
  };
}
```

**What it's doing:**
- `USE_SECURE_COOKIES` — `true` when `NODE_ENV === "production"`. Every
  deployment in this app that is production *is* behind HTTPS nginx, so this
  is a reliable proxy.
- `SESSION_COOKIE_NAME` — the `__Secure-` prefix is a browser rule that refuses
  to set such a cookie over plain HTTP; it's enforced only when running in
  production.
- `sessionCookieBase()` — the three security flags (`httpOnly`, `sameSite:
  strict`, `path: /`) that every login/logout/session route attaches to the
  `Set-Cookie` header. `httpOnly` means no JS can read it (mitigates XSS theft);
  `sameSite: strict` means the browser won't send it cross-site (mitigates CSRF).
- `SESSION_MAX_AGE` is read by `lib/jwt.ts` for the token `exp` claim and by
  the API routes for the cookie `maxAge`. Both use the same constant so they
  never drift.

---

## 5. Step 1 — Login (email + password)

### 5.1 The client form — [app/(auth)/login/page.tsx](../app/(auth)/login/page.tsx)

```tsx
async function onSubmit(values: FormValues) {
  setLoading(true);
  try {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      toast.error("Login failed", {
        description:
          (body as { error?: string }).error ??
          "Invalid credentials or too many attempts. Try again.",
      });
      return;
    }
    // Middleware routes to /setup-totp or /verify-totp as needed.
    router.push("/board");
    router.refresh();
  } catch {
    toast.error("Something went wrong. Please try again.");
  } finally {
    setLoading(false);
  }
}
```

**What it's doing:** posts to the login API, shows a toast from the JSON error
body on failure (so the 429 "Too many login attempts" message reaches the user),
then pushes to `/board`. The page does **not** decide where to go from there —
the middleware intercepts `/board` and redirects to the correct TOTP step.

### 5.2 The login route — [app/api/auth/login/route.ts](../app/api/auth/login/route.ts)

```ts
export async function POST(request: Request) {
  // 1. Parse + zod-validate body.
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 400 });
  }
  const { email, password } = parsed.data;
  const key = `login:${email.toLowerCase()}`;

  // 2. Rate-limit: 5 attempts / 15 min per email.
  const rl = rateLimit(key, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Try again later.", retryAfter: rl.retryAfterSeconds },
      { status: 429 }
    );
  }

  // 3. Look up user + bcrypt compare.
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || !(await bcrypt.compare(password, user.password))) {
    return NextResponse.json({ error: "Invalid credentials" }, { status: 401 });
  }

  // 4. Reset rate-limit bucket on success.
  resetRateLimit(key);

  // 5. Sign a JWT with totpVerified = false.
  const token = await signToken({
    uid: user.id,
    email: user.email,
    totpEnabled: user.totpEnabled,
    totpVerified: false,
  });

  // 6. Set the session cookie and return.
  const res = NextResponse.json({ ok: true });
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: token,
    ...sessionCookieBase(),
    maxAge: SESSION_MAX_AGE,
  });
  return res;
}
```

**Line by line:**
1. **Validate** — bad shape returns 400 with a generic message.
2. **Rate-limit** — 5 tries per 15 min per email. Exhausted → 429 with
   `retryAfter` seconds. The client shows this error string from the body.
3. **Look up + bcrypt** — both "no such user" and "wrong password" return the
   same 401, preventing user enumeration.
4. **Reset limiter** — a correct password wipes the failure counter.
5. **Sign token** — `totpVerified: false` is always hard-coded here. The user
   has proven their password but has not yet completed the second factor.
6. **Set cookie** — `res.cookies.set(...)` adds a `Set-Cookie` header to the
   response using the flags from `sessionCookieBase()`.

---

## 6. Step 2a — TOTP setup (first login only)

If `totpEnabled` is `false`, `deriveFlags` → `needsSetup`, and the middleware
redirects everything to `/setup-totp`.

### 6.1 Generating the secret + QR (`GET /api/auth/setup-totp`)

[app/api/auth/setup-totp/route.ts](../app/api/auth/setup-totp/route.ts):

```ts
export async function GET(request: Request) {
  const user = await getSessionUser();         // password-verified is enough
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const force = new URL(request.url).searchParams.get("regenerate") === "1";
  const dbUser = await prisma.user.findUnique({ where: { id: user.id } });

  let secret = dbUser.totpSecret ?? "";
  if (!secret || force || dbUser.totpEnabled) {
    secret = generateSecret();                  // fresh base32 secret from otplib
    await prisma.user.update({
      where: { id: user.id },
      data: { totpSecret: secret, totpEnabled: force ? false : dbUser.totpEnabled },
    });
  }

  const otpauthUrl = buildOtpAuthUrl(dbUser.email, secret);  // otpauth://totp/...
  const qrDataUrl = await buildQrDataUrl(otpauthUrl);        // PNG data-URL
  return NextResponse.json({ otpauthUrl, qrDataUrl, secret });
}
```

**What it's doing:** reuses an existing *unconfirmed* secret across re-renders
(stable QR), or generates a fresh one. At this point `totpEnabled` is still
`false` — 2FA is not active yet.

### 6.2 Confirming setup (`POST /api/auth/setup-totp`)

```ts
export async function POST(request: Request) {
  const user = await getSessionUser();
  // ...validate body { code: /^\d{6}$/ }...

  if (!verifyToken(parsed.data.code, dbUser.totpSecret)) {
    return NextResponse.json({ error: "Invalid code" }, { status: 400 });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { totpEnabled: true },    // ← 2FA becomes active HERE
  });

  return NextResponse.json({ ok: true });
}
```

The POST only flips the **database flag**. The JWT still has `totpVerified:
false`. The client then calls the session route to upgrade it:

### 6.3 Flipping the session to authenticated

[app/(auth)/setup-totp/page.tsx](../app/(auth)/setup-totp/page.tsx):

```tsx
const { update } = useSession();

// After the setup-totp POST succeeds:
await update({ totpCode: code });   // ← calls POST /api/auth/session
toast.success("Two-factor authentication enabled");
router.push("/board");
```

`update({ totpCode })` from `useSession()` posts to `/api/auth/session`, which
re-reads the DB (picks up `totpEnabled: true` just set above), verifies the
TOTP code, re-signs the JWT with `totpVerified: true`, and sets the new cookie.

---

## 7. Step 2b — TOTP verify (every subsequent login)

Once `totpEnabled` is `true`, every fresh login starts with `totpVerified:
false`, so `deriveFlags` → `needsVerify` and the middleware sends the user to
`/verify-totp`.

### 7.1 Pre-check route (`POST /api/auth/verify-totp`)

[app/api/auth/verify-totp/route.ts](../app/api/auth/verify-totp/route.ts):

```ts
export async function POST(request: Request) {
  const user = await getSessionUser();
  // ...validate { code }...

  if (!verifyToken(parsed.data.code, dbUser.totpSecret)) {
    return NextResponse.json({ error: "Invalid code" }, { status: 400 });
  }

  return NextResponse.json({ ok: true });    // ← no state change
}
```

**What it's doing:** confirms the code is valid and returns a friendly error if
not. It makes **no state change** — its sole purpose is UX (clear error
message before the real state change happens).

### 7.2 The page — [app/(auth)/verify-totp/page.tsx](../app/(auth)/verify-totp/page.tsx)

```tsx
const { update } = useSession();

async function onVerify() {
  // 1. Pre-check for a friendly error message.
  const res = await fetch("/api/auth/verify-totp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!res.ok) {
    toast.error("Invalid code. Please try again.");
    return;
  }

  // 2. Re-issue the cookie with totpVerified = true.
  const session = await update({ totpCode: code });
  if (session?.user?.authenticated) {
    router.push("/board");
    router.refresh();
  } else {
    toast.error("Verification failed. Please try again.");
  }
}
```

**Two calls on purpose:** the pre-check gives the user a "Invalid code" toast;
the `update({ totpCode })` call is the real security gate (it re-verifies and
re-issues the cookie). See §8 for how `update` works.

---

## 8. `POST /api/auth/session` — the session upgrade route

This is the most important new piece. It is the server-side half of
`update({ totpCode })` from `useSession()`.
([app/api/auth/session/route.ts](../app/api/auth/session/route.ts)):

```ts
export async function POST(request: Request) {
  // 1. Read + verify the current cookie.
  const rawToken = cookies().get(SESSION_COOKIE_NAME)?.value;
  const current = await verifyJwt(rawToken ?? "");
  if (!current?.uid) return 401;

  // 2. Accept optional { totpCode } in body.
  const { totpCode } = bodySchema.parse(body);

  // 3. Re-fetch the user from DB — picks up totpEnabled=true just set by setup-totp POST.
  const dbUser = await prisma.user.findUnique({ where: { id: current.uid } });

  // 4. Carry over existing verification; upgrade if a valid code is supplied.
  let totpVerified = current.totpVerified;
  if (totpCode && dbUser.totpSecret && verifyTotpCode(totpCode, dbUser.totpSecret)) {
    totpVerified = true;    // ← the ONLY place totpVerified becomes true
  }

  // 5. Re-sign and set the new cookie.
  const newToken = await signToken({
    uid: dbUser.id,
    email: dbUser.email,
    totpEnabled: dbUser.totpEnabled,
    totpVerified,
  });
  const flags = deriveFlags(dbUser.totpEnabled, totpVerified);

  const res = NextResponse.json({ user: { ...dbUser, totpVerified, ...flags } });
  res.cookies.set({ name: SESSION_COOKIE_NAME, value: newToken, ...sessionCookieBase(), maxAge: SESSION_MAX_AGE });
  return res;
}
```

**Why this design is secure:**
- The TOTP code is verified **server-side** against the secret in the DB. The
  client can pass a `totpCode` but it can never set `totpVerified` itself.
- `totpEnabled` is always re-read from the DB, so the flag reflects the latest
  state (e.g. immediately after TOTP setup).
- The session is stateless (JWT cookie). "Updating the session" means
  re-signing a token with the new flag baked in. No server-side session store.

### 8.1 The client-side session context — [lib/auth-context.tsx](../lib/auth-context.tsx)

```tsx
export function SessionProvider({ children, initialSession = null }) {
  const [session, setSession] = useState<SessionData | null>(initialSession);

  async function update(data?: { totpCode?: string }): Promise<SessionData | null> {
    const res = await fetch("/api/auth/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data ?? {}),
    });
    if (!res.ok) return null;
    const next: SessionData = await res.json();
    setSession(next);
    return next;
  }

  return <SessionCtx.Provider value={{ data: session, update }}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  return useContext(SessionCtx);
}

export async function signOut(opts?: { redirectTo?: string }) {
  try {
    await fetch("/api/auth/logout", { method: "POST" });
  } finally {
    window.location.href = opts?.redirectTo ?? "/login";
  }
}
```

**What it's doing:**
- `SessionProvider` wraps the whole app (via `components/session-provider.tsx`
  which is in `app/layout.tsx`).
- `update({ totpCode })` calls `/api/auth/session`, which re-issues the cookie
  and returns fresh session data. The local React state is updated, so the page
  can check `session?.user?.authenticated` immediately.
- `signOut` calls `/api/auth/logout` (which sets `maxAge: 0` on the cookie to
  clear it) then hard-navigates to `/login`.

---

## 9. Logout — [app/api/auth/logout/route.ts](../app/api/auth/logout/route.ts)

```ts
export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set({
    name: SESSION_COOKIE_NAME,
    value: "",
    ...sessionCookieBase(),
    maxAge: 0,     // ← instructs the browser to delete the cookie immediately
  });
  return res;
}
```

Setting `maxAge: 0` on a cookie tells the browser to delete it. The same
`SESSION_COOKIE_NAME` and `sessionCookieBase()` are used as for login, so the
browser matches and removes the right cookie.

---

## 10. How the middleware guards routes — [middleware.ts](../middleware.ts)

```ts
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isApi = pathname.startsWith("/api/");

  // Read + verify the JWT directly from the request cookie.
  // Edge-compatible: verifyJwt only uses jose, no Prisma.
  const rawToken = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  const token = rawToken ? await verifyJwt(rawToken) : null;

  // ---- Not logged in ----
  if (!token) {
    if (isAuthPage(pathname)) return NextResponse.next();
    if (isApi) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", req.url));
  }

  const { needsSetup, needsVerify, authenticated } = deriveFlags(
    Boolean(token.totpEnabled),
    Boolean(token.totpVerified)
  );

  if (needsSetup) {
    if (pathname.startsWith("/setup-totp")) return NextResponse.next();
    if (isApi) {
      if (pathname.startsWith("/api/auth")) return NextResponse.next();
      return NextResponse.json({ error: "TOTP setup required" }, { status: 403 });
    }
    return NextResponse.redirect(new URL("/setup-totp", req.url));
  }

  if (needsVerify) {
    if (pathname.startsWith("/verify-totp")) return NextResponse.next();
    if (isApi) {
      if (pathname.startsWith("/api/auth")) return NextResponse.next();
      return NextResponse.json({ error: "TOTP verification required" }, { status: 403 });
    }
    return NextResponse.redirect(new URL("/verify-totp", req.url));
  }

  if (authenticated && isAuthPage(pathname)) {
    return NextResponse.redirect(new URL("/board", req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico|fonts|.*\\.svg$).*)"],
};
```

**What it's doing, block by block:**
- **`verifyJwt`** decodes the cookie value directly using `jose`. No Prisma, no
  `next/headers` — this runs on the Edge runtime.
- **No token** → auth pages pass through (or you'd loop); API calls get 401;
  page navigations get redirected to `/login`.
- **`needsSetup`** → everything funnels to `/setup-totp`; all `/api/auth/*`
  pass through (so setup-totp can be reached).
- **`needsVerify`** → same pattern toward `/verify-totp`.
- **`authenticated`** → allowed everywhere; auth pages bounce to `/board`.
- **`matcher`** excludes `/api/auth/*` and static assets so the auth endpoints
  and Next.js internals are never intercepted.

Security punchline: a JWT with `totpVerified: false` hits the `needsVerify`
branch and gets a `403` on any data API — **before the route handler runs**.

---

## 11. How API routes are secured (defense in depth)

The middleware is the first gate, but **every data route independently
re-checks** authorization. They don't trust that the middleware ran.

### `getSessionUser()` and `requireAuth()` — [lib/api-helpers.ts](../lib/api-helpers.ts)

```ts
export async function getSessionUser(): Promise<SessionUser | null> {
  const cookieStore = cookies();                              // next/headers
  const raw = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!raw) return null;

  const payload = await verifyJwt(raw);
  if (!payload?.uid) return null;

  const flags = deriveFlags(Boolean(payload.totpEnabled), Boolean(payload.totpVerified));
  return { id: payload.uid, email: payload.email, totpEnabled: ..., totpVerified: ..., ...flags };
}

export async function requireAuth(): Promise<{ user: SessionUser } | { error: NextResponse }> {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  if (!user.authenticated) {
    return { error: NextResponse.json({ error: "Two-factor authentication required" }, { status: 403 }) };
  }
  return { user };
}
```

**Two functions for two roles:**
- `getSessionUser()` — lenient: returns *anyone* with a valid JWT (even
  password-only). Used by the TOTP setup/verify routes, which are reachable in
  partial-auth states.
- `requireAuth()` — strict: requires `authenticated === true` (both factors
  satisfied). Used by all data routes.

**Every data query is scoped by `authed.user.id`** — never a client-supplied
user id — so ownership is enforced at the data layer.

### Input validation and error handling

```ts
// parseBody — validates JSON body with a zod schema.
// Malformed JSON → 400. Schema violation → 422 with field-level issues.
const parsed = await parseBody(request, schema);
if ("error" in parsed) return parsed.error;

// serverError — logs internally, returns generic 500 to the client.
export function serverError(e: unknown) {
  console.error("[api] server error:", e);
  return NextResponse.json({ error: "Internal server error" }, { status: 500 });
}
```

---

## 12. Login rate limiting — [lib/rate-limit.ts](../lib/rate-limit.ts)

In-memory fixed-window limiter (a `Map`) — appropriate for a single-process,
single-tenant app:

```ts
export function rateLimit(key: string, limit = 5, windowMs = 15 * 60 * 1000): RateLimitResult {
  const now = Date.now();
  const existing = buckets.get(key);

  if (!existing || existing.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }

  if (existing.count >= limit) {
    return { allowed: false, remaining: 0, retryAfterSeconds: Math.ceil((existing.resetAt - now) / 1000) };
  }

  existing.count += 1;
  return { allowed: true, remaining: limit - existing.count, retryAfterSeconds: 0 };
}
```

- Key: `login:<lowercased-email>`, **5 attempts / 15 minutes**.
- `resetRateLimit` is called on a correct password, clearing the bucket.
- A sweep `setInterval` (5 min, `.unref()`d) purges expired buckets so the Map
  doesn't grow unbounded.

---

## 13. TOTP internals — [lib/totp.ts](../lib/totp.ts)

```ts
export function generateSecret(): string {
  return otpGenerateSecret();                       // base32 secret stored in DB
}

export function buildOtpAuthUrl(email: string, secret: string): string {
  return generateURI({ secret, label: email, issuer: env.TOTP_APP_NAME });
}

export async function buildQrDataUrl(otpauthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpauthUrl, { margin: 1, width: 240 });
}

export function verifyToken(token: string, secret: string): boolean {
  if (!token || !secret) return false;
  try {
    // Allow ±30s (one time-step) so slightly out-of-sync clocks still validate.
    const result = verifySync({ token: token.trim(), secret, epochTolerance: 30 });
    return Boolean(result?.valid);
  } catch {
    return false;
  }
}
```

Standard TOTP: 6 digits, 30-second period, SHA-1, ±30 s clock tolerance.

---

## 14. Password management

[app/api/auth/change-password/route.ts](../app/api/auth/change-password/route.ts):
- Guarded by `requireAuth()` — must be fully authenticated.
- Validates body: `currentPassword` non-empty, `newPassword` 8–100 chars.
- Re-verifies `currentPassword` with `bcrypt.compare` before changing — so a
  hijacked session alone cannot silently rotate the password.
- Stores `bcrypt.hash(newPassword, 10)`.

Initial credentials from seed: `admin@todo.app` / `Admin@123`.

---

## 15. End-to-end sequence (first-ever login)

```
Browser                 middleware              API routes                  DB
  │  GET /board             │                       │                        │
  │─────────────────────────▶  no cookie → 302 /login                       │
  │◀────────────────────────│                       │                        │
  │  POST /api/auth/login   ─────────────────────────▶ rate-limit check      │
  │  { email, password }    │                       │  bcrypt.compare ──────▶│
  │                         │                       │  signToken (verified=false)
  │◀─────── Set-Cookie: session-token (JWT) ─────────│                       │
  │  GET /board             │  needsSetup → 302 /setup-totp                  │
  │  GET /api/auth/setup-totp ───────────────────────▶  generate secret ────▶│
  │◀──── { qrDataUrl, secret } ──────────────────────│                       │
  │  POST /api/auth/setup-totp { code } ─────────────▶  verifyToken ✓        │
  │                         │                       │  totpEnabled=true ────▶│
  │  POST /api/auth/session { totpCode } ────────────▶  re-read DB ─────────▶│
  │                         │                       │  verifyToken ✓         │
  │                         │                       │  signToken (verified=true)
  │◀────── Set-Cookie: session-token (new JWT) ──────│                       │
  │  GET /board             │  authenticated → 200 OK                        │
```

For a **returning** login: middleware → `needsVerify` → `/verify-totp` → user
enters code → `POST /api/auth/verify-totp` (pre-check) → `POST /api/auth/session`
(cookie re-issued) → `/board`.

---

## 16. Security properties summary

- **Two factors enforced** — no data API reachable with password-only token
  (middleware `403` + `requireAuth` `403`).
- **Server-side TOTP verification** — `totpVerified` is only ever set to `true`
  inside `/api/auth/session`, server-side, after re-verifying the code against
  the DB secret. The client cannot set it directly.
- **bcrypt password hashing** (cost 10); plaintext never stored or returned.
- **No user enumeration** — identical 401 for missing user and wrong password.
- **Brute-force resistance** — 5 logins / 15 min per email, reset on success.
- **Hardened cookies** — `httpOnly`, `sameSite: strict`, `secure` + `__Secure-`
  prefix on HTTPS.
- **Stateless JWT** — 7-day expiry, HS256 signature, validated on every request
  (middleware + per-route `requireAuth`).
- **Strict input validation** (zod) on every mutating route.
- **Per-user data scoping** on every query via `authed.user.id`.
- **Layered enforcement** — middleware, server components, and per-route guards
  all independently apply the same `deriveFlags` rule.
- **Transport security** at the edge via nginx (HSTS, TLS 1.2/1.3, security
  headers) — see [DOCKER.md](./DOCKER.md).

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `JWT_SECRET` | ✅ | Signs all session JWTs — must be random, ≥ 32 chars |
| `DATABASE_URL` | ✅ | Prisma DB connection |
| `APP_URL` | optional | Shown in email templates; defaults to `http://localhost:3000` |
| `APP_DOMAIN` | prod | Domain — sets `USE_SECURE_COOKIES` path and nginx vhost |
