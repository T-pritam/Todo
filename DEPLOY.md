# Deploying Jarvis to your VPS

This guide deploys the app by **building the Docker image directly on your VPS** —
no Docker Hub account or registry needed. The stack is **Postgres + the Next.js app +
Nginx + Certbot (Let's Encrypt)**, all run with Docker Compose.

> Database migrations (including the `completedAt` column added for the Past‑tasks
> view) run **automatically** on every container start via `docker-entrypoint.sh`
> (`prisma migrate deploy`). You never apply them by hand.

---

## 0. What you need

- A VPS running Ubuntu 22.04 / Debian 12 (1 GB RAM works; 2 GB is comfortable for builds).
- A domain name. **HTTPS is required for login to work** — the session cookie is
  `Secure` in production, so it is only sent over `https://`. (Plain HTTP only works for
  local testing; see the note at the end.)
- Your environment values handy (`JWT_SECRET`, Brevo key, etc.).

---

## 1. Prepare the server (one time)

SSH in as root and install Docker + the Compose plugin. The repo ships a helper:

```bash
bash scripts/vps-setup.sh
```

…or do it manually:

```bash
curl -fsSL https://get.docker.com | sh
apt-get install -y docker-compose-plugin
mkdir -p /opt/jarvis
```

## 2. Get the code onto the server

Clone (or `scp`) the project into `/opt/jarvis`:

```bash
git clone <your-repo-url> /opt/jarvis
cd /opt/jarvis
```

You need at least: `Dockerfile`, `docker-entrypoint.sh`, `docker-compose.prod.yml`,
`package.json`, `package-lock.json`, `prisma/`, `app/`, `components/`, `lib/`, the rest
of the source, and the `nginx/` folder.

## 3. Configure `.env`

Create `/opt/jarvis/.env`. In production these values are substituted into
`docker-compose.prod.yml` (the app reads `DATABASE_URL`, `APP_URL`, `TZ` and
`NODE_ENV` that the compose file builds for you — you do **not** set those here).

```ini
# --- Postgres (the app's DATABASE_URL is built from these) ---
POSTGRES_USER=todouser
POSTGRES_DB=tododb
POSTGRES_PASSWORD=<a-strong-password>        # REQUIRED

# --- App ---
JWT_SECRET=<64-hex-chars>                     # REQUIRED — see below
APP_DOMAIN=example.com                         # your domain (no http://)

# --- Email reports (optional; via Brevo) ---
BREVO_API_KEY=
EMAIL_FROM=noreply@example.com
EMAIL_TO=you@example.com
TOTP_APP_NAME=Jarvis
```

Generate a strong secret:

```bash
openssl rand -hex 32
```

| Key | Required | Notes |
|-----|----------|-------|
| `POSTGRES_PASSWORD` | ✅ | Postgres superuser password; also used to build `DATABASE_URL`. |
| `JWT_SECRET` | ✅ | Signs session/JWT cookies. Keep it secret; rotating it logs everyone out. |
| `APP_DOMAIN` | ✅ (for HTTPS) | Your domain; used for `APP_URL=https://$APP_DOMAIN` and the TLS cert. |
| `POSTGRES_USER` / `POSTGRES_DB` | – | Default to `todouser` / `tododb`. |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_TO` | – | Daily email reports; leave blank to disable. |
| `TOTP_APP_NAME` | – | Issuer name shown in your authenticator app. |

> Set permissions: `chmod 600 /opt/jarvis/.env`.

## 4. Point DNS at the server

Create an **A record** for `example.com` (and `www` if you want it) pointing to the
VPS IP. If you use the `www` host, keep it everywhere below; otherwise remove the
`www.` references in step 6. Confirm propagation: `dig +short example.com`.

## 5. Put your domain into the Nginx config

The Nginx vhost uses a `YOUR_DOMAIN` placeholder — replace it:

```bash
sed -i 's/YOUR_DOMAIN/example.com/g' nginx/conf.d/app.conf
```

## 6. Build, get a certificate, and go live

```bash
# 6a. Build the image on the VPS and start the DB + app (Nginx comes last).
docker compose -f docker-compose.prod.yml up -d --build postgres app

# 6b. Issue the TLS certificate. Certbot's standalone mode binds :80 directly,
#     so Nginx does not need to be running yet.
docker compose -f docker-compose.prod.yml run --rm -p 80:80 \
  --entrypoint certbot certbot \
  certonly --standalone \
  -d example.com -d www.example.com \
  --email you@example.com --agree-tos --no-eff-email

# 6c. Start Nginx now that the cert exists; it terminates TLS and proxies to the app.
docker compose -f docker-compose.prod.yml up -d nginx
```

Visit `https://example.com` — you should see the login page. The `certbot` service
keeps running and renews the certificate automatically (every 12 h check).

> **Renewals:** the certbot container runs `certbot renew` on a loop. If a future
> renewal ever fails because Nginx holds port 80, re‑issue once with the webroot
> method (Nginx already serves the ACME path): `docker compose -f docker-compose.prod.yml
> run --rm --entrypoint certbot certbot certonly --webroot -w /var/www/certbot -d example.com -d www.example.com`.

## 7. Create the first user

Migrations already ran automatically. Seed the default account:

```bash
docker compose -f docker-compose.prod.yml exec app \
  sh -c 'PATH=/app/node_modules/.bin:$PATH node node_modules/prisma/build/index.js db seed'
```

This creates **`admin@todo.app` / `Admin@123`**. Log in, then:

1. Complete the **TOTP 2FA** setup it prompts for (scan the QR with Google
   Authenticator / Authy).
2. Change the password in **Settings → Account**.

---

## Updating / redeploying

Pull new code and rebuild — migrations apply themselves on restart:

```bash
cd /opt/jarvis
git pull
docker compose -f docker-compose.prod.yml up -d --build
```

To rebuild only the app without touching the database:

```bash
docker compose -f docker-compose.prod.yml up -d --build --no-deps app
```

## Day‑2 operations

**Logs**
```bash
docker compose -f docker-compose.prod.yml logs -f app      # app
docker compose -f docker-compose.prod.yml logs -f nginx    # proxy
```

**Status / restart**
```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml restart app
```

**Back up the database**
```bash
docker compose -f docker-compose.prod.yml exec -T postgres \
  pg_dump -U todouser tododb | gzip > backup-$(date +%F).sql.gz
```

**Restore a backup**
```bash
gunzip -c backup-2026-06-14.sql.gz | \
  docker compose -f docker-compose.prod.yml exec -T postgres psql -U todouser -d tododb
```

The Postgres data lives in the `postgres_data` Docker volume and survives
`up`/`down`/rebuilds. Don't run `docker compose down -v` unless you intend to wipe it.

---

## Troubleshooting

- **Login seems to "do nothing" / immediately bounces back.** You're on plain HTTP.
  The session cookie is `Secure` in production and won't be sent over `http://`. Finish
  the HTTPS setup (steps 4–6) and use `https://`.
- **502 from Nginx.** The app container isn't ready. `docker compose -f
  docker-compose.prod.yml logs app` — look for `✓ Ready` and a successful `migrate deploy`.
- **App logs `Missing required env: ...`.** A required key (`DATABASE_URL`/`JWT_SECRET`)
  didn't resolve. Check `.env` and `docker compose -f docker-compose.prod.yml config`.
- **Cert issuance fails.** DNS isn't pointing at the VPS yet, or port 80 is occupied.
  Confirm `dig +short example.com` is the VPS IP and that Nginx isn't already bound to 80
  when you run step 6b.
- **Migration failed on start.** The entrypoint logs it and starts anyway. Inspect with
  `docker compose -f docker-compose.prod.yml logs app | grep -i migrat` and re‑run
  `docker compose -f docker-compose.prod.yml exec app node node_modules/prisma/build/index.js migrate deploy`.

## Appendix — HTTP‑only (local/LAN testing only)

Because production cookies are `Secure`, browsing over a bare IP won't let you log in.
For quick local testing you can publish the app port and run with
`NODE_ENV=development`, but **don't** expose that to the internet. For a real server,
always use the HTTPS path above.
