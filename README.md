# Jarvis — Secure single-tenant task app

A full-stack, single-user task manager with TOTP 2FA, recurring
time-based task occurrences, a Today view, a rich analytics dashboard, Brevo
email reports, JSON/CSV import & export, and dark mode. Built with Next.js 14
(App Router), PostgreSQL + Prisma, NextAuth v5, Tailwind + shadcn/ui, @dnd-kit,
and Recharts. Ships with Docker for local dev and an Nginx + Certbot production
stack for a single VPS.

---

## 1. Prerequisites

- **Docker** + **Docker Compose v2** (the only hard requirement)
- **Node.js 20+** — optional, only for running the app outside Docker

---

## 2. Quick start (local, Docker)

```bash
cp .env.example .env
# edit .env — at minimum set NEXTAUTH_SECRET to a random 64-char string:
#   openssl rand -hex 32
make dev          # docker compose up --build
```

Then, in a second terminal, set up the database:

```bash
make migrate      # apply migrations inside the app container
make seed         # create the single user
```

Open <http://localhost:3000>. The app also runs `prisma migrate deploy`
automatically on container start, so `make migrate` is usually only needed the
very first time if you seed before the app boots.

> **Port note:** `docker-compose.yml` maps Postgres to host `5432`. If you
> already run Postgres locally, either stop it or create a
> `docker-compose.override.yml` remapping the host port (e.g. `"5433:5432"`).

### First login

```
Email:    admin@todo.app
Password: Admin@123
```

On first login you'll be sent to **/setup-totp** to enable two-factor auth, then
to the board. **Change your password** afterwards in **Settings → Account**.

---

## 3. Setting up Google Authenticator / Authy

1. Log in with the seed credentials.
2. On the **Set up 2FA** screen, open Google Authenticator (or Authy) and scan
   the QR code. If you can't scan, type the shown secret key manually.
3. Enter the 6-digit code from the app to confirm — you're in.

To rotate your authenticator later: **Settings → Two-Factor Authentication →
Regenerate TOTP**.

---

## 4. Getting a Brevo API key (email reports)

1. Create a free account at <https://www.brevo.com>.
2. Go to **SMTP & API → API Keys → Generate a new API key**.
3. Put the key in `.env` as `BREVO_API_KEY`, and set `EMAIL_FROM` (a verified
   sender) and `EMAIL_TO` (where reports are sent).
4. Two daily emails are scheduled automatically (Asia/Kolkata):
   - **9:00 PM** — daily completion report
   - **10:00 PM** — tomorrow's task preview

   Toggle either on/off in **Settings → Email Notifications**. With a placeholder
   key the app runs fine and simply skips sending.

---

## 5. Running DB migrations manually

```bash
# inside Docker
docker compose exec app node_modules/.bin/prisma migrate deploy

# from the host (against the dev DB), e.g. to create a new migration
npx prisma migrate dev --name <name>
```

---

## 6. Environment variable reference

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | Postgres connection string |
| `NEXTAUTH_SECRET` | ✅ | Session/JWT signing secret (`openssl rand -hex 32`) |
| `NEXTAUTH_URL` | ✅ | Public base URL of the app |
| `BREVO_API_KEY` | – | Brevo transactional email API key (emails skipped if unset) |
| `EMAIL_FROM` | – | Verified sender address |
| `EMAIL_TO` | – | Recipient of report emails |
| `TOTP_APP_NAME` | – | Issuer name shown in the authenticator app |
| `TZ` | – | Timezone (defaults to `Asia/Kolkata`) |
| `APP_DOMAIN` | deploy | Your production domain (used by Nginx/Makefile) |
| `DOCKER_HUB_USER` | deploy | Docker Hub username for image push/pull |

`NEXTAUTH_SECRET` is mirrored to `AUTH_SECRET` automatically for NextAuth v5.

---

## 7. Production deployment (Docker Hub → VPS)

### Architecture

`docker-compose.prod.yml` runs four services on one VPS: `postgres`, `app`
(pulled from Docker Hub), `nginx` (reverse proxy + TLS), and `certbot`
(Let's Encrypt issuance + auto-renewal).

### Build & push the image

```bash
make build DOCKER_HUB_USER=youruser    # docker build --platform linux/amd64
make push  DOCKER_HUB_USER=youruser
```

> Always builds for `linux/amd64` so it runs on standard VPS hosts even if you
> build on Apple Silicon.

### First-time VPS setup

```bash
# on the VPS
bash scripts/vps-setup.sh
# copy docker-compose.prod.yml, nginx/, and a production .env to /opt/jarvis/
```

### DNS Setup

```
Add the following DNS records at your domain registrar (e.g. Namecheap, Cloudflare, GoDaddy):

┌─────────────────────────────────────────────────────────────────┐
│  Type   │  Name   │  Value               │  TTL               │
├─────────┼─────────┼──────────────────────┼────────────────────┤
│  A      │  @      │  <YOUR_VPS_IP>       │  300 (5 min)       │
│  A      │  www    │  <YOUR_VPS_IP>       │  300 (5 min)       │
└─────────────────────────────────────────────────────────────────┘

Replace <YOUR_VPS_IP> with your VPS's public IPv4 address.

If your VPS also has an IPv6 address, optionally add:
┌─────────────────────────────────────────────────────────────────┐
│  Type   │  Name   │  Value               │  TTL               │
├─────────┼─────────┼──────────────────────┼────────────────────┤
│  AAAA   │  @      │  <YOUR_VPS_IPv6>     │  300 (5 min)       │
│  AAAA   │  www    │  <YOUR_VPS_IPv6>     │  300 (5 min)       │
└─────────────────────────────────────────────────────────────────┘

After adding records, wait for DNS propagation (usually 5–30 min, up to 48h).
Verify with: dig +short yourdomain.com  OR  https://dnschecker.org
Only run `make ssl-init` after DNS has fully propagated to your VPS IP.
```

### Issue TLS + start

```bash
# replace YOUR_DOMAIN in nginx/conf.d/app.conf with your domain
sed -i 's/YOUR_DOMAIN/yourdomain.com/g' nginx/conf.d/app.conf

make ssl-init APP_DOMAIN=yourdomain.com CERTBOT_EMAIL=you@email.com VPS_USER=root VPS_HOST=1.2.3.4
docker compose -f docker-compose.prod.yml up -d
docker compose -f docker-compose.prod.yml exec app node_modules/.bin/prisma migrate deploy
docker compose -f docker-compose.prod.yml exec app node_modules/.bin/prisma db seed
```

### Ongoing deploys

```bash
make push   DOCKER_HUB_USER=youruser
make deploy DOCKER_HUB_USER=youruser VPS_USER=root VPS_HOST=1.2.3.4 APP_DOMAIN=yourdomain.com
```

Certificates auto-renew via the `certbot` service (every 12h, renews within 30
days of expiry).

---

## 8. Project layout

```
app/            App Router pages + API routes
  (auth)/       login, setup-totp, verify-totp
  (dashboard)/  board, today, analytics, settings
  api/          tasks, occurrences, analytics, settings, auth, init
components/     kanban/, tasks/, analytics/, layout/, settings/, ui/ (shadcn)
lib/            prisma, auth, totp, brevo, cron, analytics, dates, csv, …
prisma/         schema.prisma, migrations, seed.ts
nginx/          production reverse-proxy config
scripts/        vps-setup.sh
instrumentation.ts   starts the cron singleton on boot
middleware.ts        auth + 2FA route protection
```

---

## 9. Implementation notes

- **Timezone:** all date logic uses `Asia/Kolkata`. Occurrence dates are stored
  as UTC-midnight and compared exactly; display/report formatting is in IST.
- **Recurring tasks:** "repeating days" generate the next upcoming date for each
  selected weekday × each time (e.g. Mon/Wed/Fri × 09:00/14:00 = 6 occurrences).
  Editing a schedule deletes only future, uncompleted occurrences and
  regenerates; past/completed ones are preserved.
- **Auto-DONE:** a task moves to `DONE` automatically once all its occurrences
  are completed.
- **Security:** bcrypt password hashing, TOTP second factor, `httpOnly` +
  `secure` (prod) + `sameSite=strict` session cookies, in-memory login rate
  limiting (5 / 15 min), Zod validation on every route, Prisma parameterised
  queries, and a fail-fast env check at boot.
- **Version pins:** Prisma is pinned to v6 (classic config), `react-day-picker`
  to v9 (matches the shadcn calendar), and `otplib` v13's functional API is
  used. These keep the bleeding-edge dependency tree building cleanly on
  Next.js 14.
```
