# Docker, Deployment & Infrastructure

This document explains how the app is containerized and run — line by line. It
covers the multi-stage `Dockerfile`, every Compose file (local dev, production,
verification), the entrypoint that runs migrations, how the Next.js app connects
to PostgreSQL, volumes, networking, the nginx + TLS edge, and the full deploy
flow.

Files covered:

| File | Purpose |
|---|---|
| [Dockerfile](../Dockerfile) | Multi-stage build of the Next.js app image |
| [.dockerignore](../.dockerignore) | What is excluded from the build context |
| [docker-entrypoint.sh](../docker-entrypoint.sh) | Waits for DB, runs migrations, starts server |
| [docker-compose.yml](../docker-compose.yml) | Local dev: app + Postgres |
| [docker-compose.prod.yml](../docker-compose.prod.yml) | Production: app + Postgres + nginx + certbot |
| [docker-compose.local.yml](../docker-compose.local.yml) | Just Postgres for `next dev` on the host |
| [docker-compose.verify.yml](../docker-compose.verify.yml) | Throwaway integration smoke test |
| [nginx/nginx.conf](../nginx/nginx.conf) | Global nginx config |
| [nginx/conf.d/app.conf](../nginx/conf.d/app.conf) | Reverse proxy + TLS vhost |
| [next.config.mjs](../next.config.mjs) | `output: standalone` + instrumentation |
| [Makefile](../Makefile) | dev / build / push / deploy / ssl shortcuts |
| [scripts/vps-setup.sh](../scripts/vps-setup.sh) | One-time fresh-VPS bootstrap |
| [prisma/schema.prisma](../prisma/schema.prisma) | DB schema (source for migrations) |
| [.env.example](../.env.example) | Environment variable template |

---

## 1. Architecture at a glance

```
                         Internet
                            │  :80 / :443
                            ▼
                   ┌──────────────────┐        certbot (renews TLS,
                   │      nginx       │◀───────  shares cert volumes)
                   │  TLS + reverse   │
                   │     proxy        │
                   └────────┬─────────┘
                            │  http://app:3000   (internal app-net only)
                            ▼
                   ┌──────────────────┐
                   │       app        │  Next.js standalone server
                   │  (node server.js)│  + prisma migrate on boot
                   └────────┬─────────┘
                            │  postgresql://...@postgres:5432
                            ▼
                   ┌──────────────────┐
                   │     postgres     │  data on named volume
                   └──────────────────┘
```

Only nginx publishes ports to the host in production. The app and database talk
over a private Docker bridge network using **service names** as hostnames.

---

## 2. The Dockerfile (multi-stage build)

[Dockerfile](../Dockerfile) uses four stages to keep the final image small while
still having the Prisma CLI available at runtime.

### `base`
```dockerfile
FROM node:20-alpine AS base
WORKDIR /app
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs
```
- `node:20-alpine` — small Node 20 base image.
- `WORKDIR /app` — all subsequent paths are relative to `/app`.
- Creates a non-root `nextjs` user (uid 1001). The container ultimately runs as
  this user, not root — a key hardening step.

### `deps` — install dependencies
```dockerfile
FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts
```
- Copies **only** the lockfiles first so this layer is cached and only
  re-runs when dependencies change.
- `npm ci` does a clean, reproducible install from `package-lock.json`.
- `--ignore-scripts` skips lifecycle hooks. This is important: the `postinstall`
  script runs `prisma generate`, but the Prisma schema hasn't been copied yet at
  this stage — so generation is deferred to the builder stage.

### `builder` — generate Prisma client + build Next.js
```dockerfile
FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build
```
- Reuses the installed `node_modules` from `deps`.
- Copies the full source.
- `prisma generate` creates the type-safe Prisma client from
  [prisma/schema.prisma](../prisma/schema.prisma) into `node_modules/.prisma`.
- `npm run build` produces the Next.js production build. Because
  [next.config.mjs](../next.config.mjs) sets `output: "standalone"`, Next emits a
  self-contained `.next/standalone` folder containing a minimal `server.js` and
  just the `node_modules` it actually needs.

### `runner` — the final runtime image
```dockerfile
FROM base AS runner
ENV NODE_ENV=production
COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --chown=nextjs:nodejs docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh && chown -R nextjs:nodejs ./prisma ./node_modules/.prisma
USER nextjs
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
```
- `NODE_ENV=production` — production behavior (also flips secure cookies; see
  [AUTHENTICATION.md](./AUTHENTICATION.md) §8).
- Copies `public/`, `package.json`, and the `prisma/` folder (needed so
  `migrate deploy` and `db seed` can find the schema/migrations at runtime).
- **Copies the full `node_modules` first**, then overlays the standalone bundle.
  The comment explains why: the standalone server runs fine against this superset,
  but the full tree is needed so the **Prisma CLI** and **tsx** (and their
  transitive deps) exist inside the container for `migrate deploy` / `db seed`.
  The standalone bundle's own `node_modules` is copied last so it takes
  precedence for the app runtime.
- `.next/static` is copied separately (standalone output doesn't include it).
- `chown`/`chmod` give the non-root user ownership of the entrypoint, prisma, and
  the generated client; then `USER nextjs` drops privileges.
- `EXPOSE 3000` documents the app port.
- `ENTRYPOINT` runs the migration wrapper; `CMD` (`node server.js`) is passed to
  it as the command to `exec` after migrations.

### `.dockerignore`
[.dockerignore](../.dockerignore) keeps the build context lean and avoids leaking
secrets. It excludes `node_modules`, `.next`, `.git`, **`.env`/`.env.local`**,
docs, the Dockerfile/compose files themselves, `nginx`, and `scripts` — none of
which belong inside the image.

---

## 3. The entrypoint — migrations on boot

[docker-entrypoint.sh](../docker-entrypoint.sh) is the container's `ENTRYPOINT`.
It guarantees the schema is up to date before the server accepts traffic.

1. `set -e` — abort on any unhandled error.
2. Derives `DB_HOST` and `DB_PORT` from `DATABASE_URL` by parsing it with a tiny
   inline Node script (falling back to `postgres:5432`).
3. **Waits for the DB TCP port** using `nc -z` in a loop, up to 40 seconds. If it
   times out it logs and starts anyway (so the app can surface a clear DB error
   rather than the container silently hanging).
4. Runs `prisma migrate deploy` (via `node node_modules/prisma/build/index.js`)
   to apply any pending migrations from `prisma/migrations/`. A failure is logged
   but non-fatal ("starting anyway").
5. `exec "$@"` — replaces the shell with the `CMD` (`node server.js`) so the Node
   process becomes PID 1 and receives signals correctly.

> This is why the app image carries the full `node_modules` (Prisma CLI) — the
> entrypoint needs it. Seeding (`db seed`) is **not** automatic; it's run manually
> via `make seed` or the documented compose `exec` command.

---

## 4. Local development compose

[docker-compose.yml](../docker-compose.yml) brings up the whole app locally with
two services.

### `postgres` service
```yaml
postgres:
  image: postgres:16-alpine
  restart: always
  environment:
    POSTGRES_DB: tododb
    POSTGRES_USER: todouser
    POSTGRES_PASSWORD: todopass
  volumes:
    - postgres_data:/var/lib/postgresql/data
  healthcheck:
    test: ["CMD-SHELL", "pg_isready -U todouser -d tododb"]
    interval: 3s
    timeout: 5s
    retries: 20
    start_period: 10s
  ports:
    - "5432:5432"
  networks:
    - app-net
```
- `postgres:16-alpine` — official Postgres 16, small image.
- `restart: always` — auto-restart on crash / daemon restart.
- `environment` — creates the database `tododb`, role `todouser`, and password on
  first boot (dev credentials, hard-coded here for convenience).
- **`volumes: postgres_data:/var/lib/postgresql/data`** — Postgres stores its data
  files here. Mapping that path to a **named volume** means data survives
  `docker compose down` and image rebuilds; you only lose it with
  `docker compose down -v`.
- **`healthcheck`** — runs `pg_isready` every 3s. Compose marks the service
  `healthy` only once Postgres answers, which the app's `depends_on` waits for.
- `ports: 5432:5432` — exposes Postgres to the host (handy for a local DB GUI).
- `networks: app-net` — joins the private bridge network.

### `app` service
```yaml
app:
  build:
    context: .
    dockerfile: Dockerfile
  restart: always
  ports:
    - "3000:3000"
  depends_on:
    postgres:
      condition: service_healthy
  env_file:
    - .env
  environment:
    DATABASE_URL: postgresql://todouser:todopass@postgres:5432/tododb
  networks:
    - app-net
```
- `build` — builds the image from the local `Dockerfile` instead of pulling.
- `ports: 3000:3000` — the app is reachable at `http://localhost:3000` (no nginx
  locally).
- **`depends_on … condition: service_healthy`** — the app only starts once
  Postgres passes its healthcheck, avoiding "DB not ready" crashes. (The
  entrypoint's `nc` wait is a second belt-and-suspenders.)
- `env_file: .env` — loads `NEXTAUTH_SECRET`, `NEXTAUTH_URL`, email/TOTP vars,
  etc. from your local [.env](../.env.example).
- **`DATABASE_URL` here points at host `postgres`** — the *service name*, which
  Docker's internal DNS resolves to the Postgres container on `app-net`. This is
  the heart of how the app connects to the DB: not `localhost`, but the compose
  service name.

### Volumes & networks (bottom of file)
```yaml
volumes:
  postgres_data:          # named volume, persists DB data
networks:
  app-net:
    driver: bridge        # private network shared by app + postgres
```

---

## 5. How the app connects to the database

The connection is entirely driven by `DATABASE_URL`:

```
postgresql://todouser:todopass@postgres:5432/tododb
            └─user──┘└─pass──┘ └─host─┘└port┘└─db──┘
```

- **`host = postgres`** — the Compose service name. Containers on the same
  network (`app-net`) resolve each other by service name via Docker's embedded
  DNS. No IP addresses are hard-coded.
- Prisma reads `DATABASE_URL` from the schema's `datasource` block
  ([prisma/schema.prisma](../prisma/schema.prisma): `url = env("DATABASE_URL")`).
- The runtime client is a singleton in [lib/prisma.ts](../lib/prisma.ts) (cached on
  `globalThis` in dev to avoid exhausting connections on hot reload).
- On boot the entrypoint runs `prisma migrate deploy`, which applies
  [prisma/migrations/0_init/migration.sql](../prisma/migrations/0_init/migration.sql)
  — creating the `User`, `Task`, `TaskOccurrence` tables, enums, indexes, and
  foreign keys.
- `next.config.mjs` enables the **instrumentation hook**, and
  [instrumentation.ts](../instrumentation.ts) starts the cron scheduler once on
  server boot (Node runtime only).

---

## 6. Production compose

[docker-compose.prod.yml](../docker-compose.prod.yml) runs on the VPS and adds the
TLS edge. The big differences from local:

### `postgres`
- All credentials come from **`${...}` environment variables** (from the VPS
  `.env`), with sensible defaults for db/user but a **required** `POSTGRES_PASSWORD`.
- **No `ports:`** — Postgres is *not* published to the host. It's reachable only
  by the app over the internal network. (Comment: "Do NOT expose port 5432 to
  host in production.")

### `app`
- **`image: ${DOCKER_HUB_USER}/jarvis:latest`** — production pulls a
  pre-built image from Docker Hub rather than building on the server.
- Full `environment` block: `DATABASE_URL` (built from the Postgres vars),
  `NEXTAUTH_SECRET`, `NEXTAUTH_URL: https://${APP_DOMAIN}` (https → secure
  cookies), Brevo email vars, `TOTP_APP_NAME`, `TZ`, `NODE_ENV=production`.
- **`expose: "3000"`** (not `ports:`) — port 3000 is visible only to other
  containers (nginx), never to the host/internet.

### `nginx`
```yaml
nginx:
  image: nginx:1.25-alpine
  ports: ["80:80", "443:443"]
  volumes:
    - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
    - ./nginx/conf.d:/etc/nginx/conf.d:ro
    - certbot_etc:/etc/letsencrypt:ro
    - certbot_www:/var/www/certbot:ro
  depends_on: [app]
```
- The **only** service that publishes ports to the host (80/443).
- Mounts the config files **read-only** (`:ro`) from the repo.
- Mounts the Let's Encrypt cert volumes (read-only) so it can serve TLS.

### `certbot`
```yaml
certbot:
  image: certbot/certbot:latest
  volumes:
    - certbot_etc:/etc/letsencrypt
    - certbot_www:/var/www/certbot
  entrypoint: /bin/sh -c "trap exit TERM; while :; do certbot renew --quiet; sleep 12h & wait $${!}; done"
```
- Shares the same two volumes with nginx (read-write here) so renewed certs are
  immediately visible to nginx.
- The entrypoint loops forever, attempting `certbot renew` every 12 hours. The
  `trap exit TERM` + backgrounded `sleep … & wait` pattern lets it shut down
  promptly on `docker stop`.
- **Initial** issuance is manual via `make ssl-init` (certbot doesn't have a cert
  to renew until then).

### Volumes
```yaml
volumes:
  postgres_data:   # DB data
  certbot_etc:     # /etc/letsencrypt — certs + account
  certbot_www:     # ACME http-01 challenge webroot
```
There is **no explicit `networks:` block** here — Compose creates a single
default network for the project, and all four services join it, so
`app → postgres` and `nginx → app` resolution works the same way (by service
name).

---

## 7. nginx — the TLS reverse proxy

### Global config — [nginx/nginx.conf](../nginx/nginx.conf)
Standard worker/event tuning plus `http {}` settings: mime types, `sendfile on`,
`keepalive_timeout 65`, **`client_max_body_size 10M`** (caps upload/body size —
relevant to the CSV import feature), `gzip` on for text/JSON/JS, and an `include`
of `conf.d/*.conf`.

### Virtual host — [nginx/conf.d/app.conf](../nginx/conf.d/app.conf)
Two server blocks:

1. **Port 80 (HTTP)** —
   - Serves `/.well-known/acme-challenge/` from `/var/www/certbot` (the
     `certbot_www` volume) so Let's Encrypt's http-01 challenge succeeds.
   - Everything else `return 301 https://...` — forces HTTPS.

2. **Port 443 (HTTPS)** —
   - Loads `fullchain.pem` / `privkey.pem` from `/etc/letsencrypt/live/YOUR_DOMAIN/`.
   - TLS 1.2 + 1.3 only, strong cipher list, server cipher preference.
   - **Security headers** (`always`): HSTS (2-year, preload), `X-Frame-Options:
     DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy:
     strict-origin-when-cross-origin`.
   - **`location / { proxy_pass http://app:3000; ... }`** — proxies to the app
     container by service name, forwarding `Host`, `X-Real-IP`,
     `X-Forwarded-For`, and `X-Forwarded-Proto`, with WebSocket upgrade headers.
     The `X-Forwarded-*` headers are why the app sets `trustHost: true` in
     NextAuth.

> `YOUR_DOMAIN` is a placeholder. The `make deploy` target `sed`-replaces it with
> the real `APP_DOMAIN` on the server before reloading nginx.

---

## 8. Other compose files

- **[docker-compose.local.yml](../docker-compose.local.yml)** — spins up *only*
  Postgres (mapped to host port **5433** to avoid clashing with a host Postgres on
  5432), for running `next dev` directly on the host instead of in a container.
  Uses its own `postgres_data_local` volume.
- **[docker-compose.verify.yml](../docker-compose.verify.yml)** — a throwaway
  integration smoke test. Internal-only Postgres (no host port), app built locally
  and exposed on host **3001**, with hard-coded test secrets and `NODE_ENV=production`.
  Gitignored; used to confirm an image actually boots end-to-end.

---

## 9. Build → deploy workflow

Driven by the [Makefile](../Makefile):

| Target | What it does |
|---|---|
| `make dev` | `docker compose up --build` — local stack |
| `make down` | Tear down local stack |
| `make migrate` | `prisma migrate deploy` inside the running app container |
| `make seed` | `prisma db seed` inside the app container (creates the admin user) |
| `make logs` | Tail the app logs |
| `make build` | `docker build --platform linux/amd64 -t <user>/jarvis:latest .` |
| `make push` | `build` then `docker push` to Docker Hub |
| `make deploy` | SSH to the VPS, `sed` the domain into nginx, pull the new app image, recreate just the `app` service (`--no-deps`), restart nginx |
| `make ssl-init` | One-time: run certbot via the compose `certbot` service to issue the initial cert (webroot challenge) |

### First-time VPS bring-up
[scripts/vps-setup.sh](../scripts/vps-setup.sh) bootstraps a fresh Ubuntu/Debian
host: installs Docker + the compose plugin, adds the user to the `docker` group,
and creates `/opt/jarvis/nginx/conf.d`. It then prints the manual next
steps: copy `docker-compose.prod.yml`, `nginx/`, and `.env` to the server; point
DNS at the box; `make ssl-init`; `docker compose -f docker-compose.prod.yml up -d`;
then run migrations and seed.

### Typical update cycle
```
# locally
make push                       # build amd64 image, push :latest to Docker Hub
make deploy                     # ssh in, pull app image, recreate app, reload nginx
```
On the server the new container starts, the entrypoint waits for Postgres and runs
`prisma migrate deploy`, then `node server.js` comes up behind nginx.

---

## 10. Data persistence & networking summary

**Volumes (named, survive container recreation):**
- `postgres_data` — the entire PostgreSQL data directory. Backing this up = backing
  up your data. `docker compose down` keeps it; `down -v` destroys it.
- `certbot_etc` — TLS certificates and the Let's Encrypt account.
- `certbot_www` — ACME challenge webroot shared between nginx and certbot.

**Networking:**
- Services communicate over a private Docker bridge network by **service name**
  (`postgres`, `app`) — no IPs, no `localhost`.
- In **local** dev, Postgres (5432) and the app (3000) are published to the host.
- In **production**, only nginx publishes ports (80/443). Postgres and the app are
  unreachable from the host/internet — they exist solely on the internal network.
- TLS terminates at nginx; the app speaks plain HTTP internally on `app:3000`, and
  trusts the `X-Forwarded-*` headers nginx adds.

---

## 11. Environment variables

Template: [.env.example](../.env.example). Validated at boot by
[lib/env.ts](../lib/env.ts) (the app refuses to start if a required one is missing).

| Variable | Required | Used for |
|---|---|---|
| `DATABASE_URL` | ✅ | Prisma connection string (service-name host) |
| `NEXTAUTH_SECRET` | ✅ | Signs the session JWT (mirrored to `AUTH_SECRET`) |
| `NEXTAUTH_URL` | ✅ | Canonical app URL; `https://` flips secure cookies |
| `BREVO_API_KEY` / `EMAIL_FROM` / `EMAIL_TO` | runtime | Email reports (Brevo) |
| `TOTP_APP_NAME` | optional | Issuer label in the authenticator app |
| `TZ` | optional | Timezone (default `Asia/Kolkata`) for cron/reports |
| `APP_DOMAIN` | prod | Domain woven into `NEXTAUTH_URL` and nginx |
| `DOCKER_HUB_USER` / `DOCKER_IMAGE_NAME` | build | Image name for build/push/deploy (Makefile only) |

See [AUTHENTICATION.md](./AUTHENTICATION.md) for how `NEXTAUTH_SECRET`,
`NEXTAUTH_URL`, and the secure-cookie logic feed into the auth layer.
