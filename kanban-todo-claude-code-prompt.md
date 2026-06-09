# Claude Code Prompt: Secure Kanban To-Do App

## Project Overview

Build a **full-stack, production-ready Kanban To-Do application** from scratch. It is a single-tenant app (one user, forever) with TOTP-based 2FA, recurring time-based tasks, Brevo email notifications, and a rich analytics dashboard. The app must look polished, feel snappy, and work flawlessly on both mobile and desktop.

---

## Tech Stack — Use Exactly These

| Layer | Choice |
|---|---|
| Framework | Next.js 14 (App Router, TypeScript) |
| Database | PostgreSQL 16 |
| ORM | Prisma |
| Styling | Tailwind CSS + shadcn/ui |
| Drag & Drop | @dnd-kit/core + @dnd-kit/sortable |
| Auth | NextAuth.js v5 (credentials provider) |
| TOTP 2FA | `otplib` + `qrcode` |
| Email | Brevo REST API (no SDK, raw fetch) |
| Cron Scheduler | `node-cron` (runs inside a Next.js API route triggered on app start via a singleton) |
| Containerisation | Docker + Docker Compose v2 |
| Charts | Recharts |
| Date/Time | `date-fns` + `date-fns-tz` |
| Form Validation | React Hook Form + Zod |
| Password Hashing | bcryptjs |
| File Upload (Import) | `multipart/form-data` via Next.js built-in `request.formData()` |
| Reverse Proxy + SSL | Nginx (Alpine) + Certbot (Let's Encrypt) |

---

## Docker Setup

### `docker-compose.yml`
```yaml
services:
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
      interval: 5s
      timeout: 5s
      retries: 10
    ports:
      - "5432:5432"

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

volumes:
  postgres_data:
```

### `Dockerfile` (multi-stage, non-root, production-optimised)
```dockerfile
FROM node:20-alpine AS base
WORKDIR /app
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

FROM base AS deps
COPY package.json package-lock.json* ./
RUN npm ci

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
```

### `.env.example`
```env
DATABASE_URL=postgresql://todouser:todopass@postgres:5432/tododb
NEXTAUTH_SECRET=change_me_to_a_random_64_char_string
NEXTAUTH_URL=http://localhost:3000
BREVO_API_KEY=your_brevo_api_key_here
EMAIL_FROM=your@email.com
EMAIL_TO=your@email.com
TOTP_APP_NAME=KanbanTodo
TZ=Asia/Kolkata

# Docker Hub (used in Makefile only, not read by the app)
DOCKER_HUB_USER=yourdockerhubusername
DOCKER_IMAGE_NAME=kanban-todo

# Set this to your domain in production
APP_DOMAIN=yourdomain.com
```

Add a `Makefile` with: `make dev` (docker-compose up --build), `make down`, `make migrate`, `make seed`.

---

## Database Schema (Prisma)

```prisma
model User {
  id           String   @id @default(cuid())
  email        String   @unique
  password     String
  totpSecret   String?
  totpEnabled  Boolean  @default(false)
  createdAt    DateTime @default(now())
  tasks        Task[]
}

model Task {
  id          String       @id @default(cuid())
  title       String
  description String?
  status      TaskStatus   @default(BACKLOG)
  priority    Int          @default(0)   // lower = higher priority within column
  color       String       @default("#6366f1") // label colour
  createdAt   DateTime     @default(now())
  updatedAt   DateTime     @updatedAt
  userId      String
  user        User         @relation(fields: [userId], references: [id])
  occurrences TaskOccurrence[]
}

enum TaskStatus {
  BACKLOG
  TODO
  IN_PROGRESS
  DONE
}

model TaskOccurrence {
  id          String   @id @default(cuid())
  taskId      String
  task        Task     @relation(fields: [taskId], references: [id], onDelete: Cascade)
  date        DateTime @db.Date         // specific calendar date
  time        String                    // "HH:mm" 24h format, e.g. "09:30"
  isCompleted Boolean  @default(false)
  completedAt DateTime?
  createdAt   DateTime @default(now())

  @@unique([taskId, date, time])
  @@index([date])
}
```

**Key design decisions:**
- `TaskOccurrence` stores each (date × time) combination independently. A task scheduled for Mon/Wed/Fri at 09:00 and 14:00 creates 6 occurrences. Completion is tracked per occurrence — completing Monday's 09:00 slot does NOT affect Wednesday's.
- `priority` is an integer. When reordering within a column, recalculate all priorities for that column using integers spaced by 1000 (to allow efficient insertion).

---

## Authentication & TOTP 2FA

### Flow
1. `/login` — User enters email + password → verified against DB with bcryptjs
2. **First login** → redirect to `/setup-totp`
   - Generate TOTP secret with `otplib`
   - Store secret in DB (`totpEnabled: false`)
   - Show QR code (using `qrcode` library) to scan with Google Authenticator / Authy
   - User enters 6-digit code to confirm → set `totpEnabled: true` in DB
   - Redirect to `/board`
3. **Subsequent logins** → after password check, redirect to `/verify-totp`
   - User enters 6-digit TOTP code
   - Verified with `otplib.authenticator.verify()`
   - On success → full session granted
4. Use a **two-step NextAuth session**: after password check, store an intermediate flag `pendingTotp: true` in the JWT. Only set `authenticated: true` after TOTP verified.
5. Middleware at `middleware.ts` protects all routes. Unauthenticated → `/login`. `pendingTotp` → only allow `/verify-totp` and `/setup-totp`.

### Seed Script
Include a `prisma/seed.ts` that creates the single user:
```
email: admin@todo.app
password: Admin@123  (bcrypt hashed)
```
Print instructions reminding the user to change credentials after first login.

---

## Core Features

### 1. Kanban Board (`/board`)

**Columns:** `BACKLOG` → `TODO` → `IN_PROGRESS` → `DONE`

**Drag & Drop (using @dnd-kit):**
- Dragging a card **between columns** → updates `task.status`
- Dragging a card **within a column** → updates `task.priority` (reorders)
- Use optimistic UI: update local state immediately, sync with server in background
- Smooth CSS transitions on drag overlay

**Task Card displays:**
- Coloured left border (task colour)
- Title
- Description snippet (max 2 lines, truncated)
- Time chips: today's occurrences for this task (e.g. "09:00", "14:00") with a green/grey dot showing if completed
- Date range badge (e.g. "Mon Wed Fri" or specific dates)
- Quick-complete button: marks today's next pending occurrence as done without opening the task
- Edit (pencil) and Delete (trash) icon buttons

**Add Task button** — opens a slide-over drawer (not a modal) on the right side.

### 2. Task Creation / Editing Drawer

Fields:
- **Title** (required, text input)
- **Description** (optional, textarea)
- **Status** (select: Backlog / Todo / In Progress / Done)
- **Colour** (colour picker with 8 preset swatches + custom hex)
- **Schedule section:**
  - Toggle: "Specific dates" vs "Repeating days of week"
  - If specific dates: multi-date calendar picker (can select multiple individual dates)
  - If repeating: day-of-week toggles (Mon Tue Wed Thu Fri Sat Sun)
  - Plus: multi-time picker — user can add multiple time slots (e.g. + Add Time → time input). Minimum 1 time. All selected times apply to all selected days/dates.
- **Save / Update** button

When saved, the backend generates all `TaskOccurrence` rows from the (dates × times) Cartesian product.

### 3. Today View (`/today`)

- Shows all `TaskOccurrence` rows where `date = today (IST)`
- Grouped by time slot in ascending order
- Each item shows: task title, colour badge, status chip, a checkbox to mark complete
- Checking the checkbox calls `PATCH /api/occurrences/[id]/complete`
- A day-level progress bar at the top: "X of Y tasks completed today"
- Empty state with a motivational illustration if no tasks today

### 4. Mark Complete Logic
- `PATCH /api/occurrences/[id]/complete` — sets `isCompleted: true`, `completedAt: now()`
- `PATCH /api/occurrences/[id]/uncomplete` — reverses it
- When ALL occurrences of a task across ALL dates are completed, auto-move the task to `DONE` status (only if all are done; otherwise keep current status)

---

## Email Service (Brevo)

### Setup
- Create `lib/brevo.ts` — a wrapper around Brevo's transactional email REST API
```ts
// POST https://api.brevo.com/v3/smtp/email
// Headers: api-key: process.env.BREVO_API_KEY
```

### Cron Jobs
Create `lib/cron.ts` with two `node-cron` jobs. Initialise this singleton in `app/api/init/route.ts` which is called once on app startup via Next.js instrumentation hook (`instrumentation.ts`).

**Job 1 — Daily Completion Report (9:00 PM IST)**
```
Cron: 0 21 * * *  (TZ=Asia/Kolkata)
```
Email subject: `✅ Daily Task Report — {date}`
Email body (HTML):
- Header with date
- Completion summary: "You completed X out of Y tasks today (Z%)"
- Table of today's occurrences: Task name | Scheduled time | Status (✅ Done / ⏳ Pending)
- If 0 tasks today: "No tasks were scheduled for today."
- Footer with app link

**Job 2 — Tomorrow's Task Preview (10:00 PM IST)**
```
Cron: 0 22 * * *  (TZ=Asia/Kolkata)
```
Email subject: `📋 Tomorrow's Tasks — {tomorrow_date}`
Email body (HTML):
- Header with tomorrow's date
- If tasks exist: grouped list by time slot
- If NO tasks: "No tasks are scheduled for tomorrow. Consider planning your day!"
- Footer with app link

### Email Template
Build a clean, responsive HTML email template (inlined CSS, works in Gmail/Outlook). Use a consistent header with the app logo/name, clean table layout, and a footer.

---

## Analytics Page (`/analytics`)

Build a comprehensive analytics dashboard with the following widgets. Use Recharts for all charts.

### Widgets

1. **Top Stats Row (4 cards):**
   - Total Tasks Created
   - Overall Completion Rate (% of all-time occurrences completed)
   - Current Streak (consecutive days with ≥1 task completed)
   - Overdue occurrences count (past dates, `isCompleted: false`)

2. **Weekly Completion Bar Chart**
   - Last 4 weeks, grouped by week
   - Bars: Completed vs Total occurrences per week
   - X-axis: week labels ("Week of Jun 2" etc.)

3. **Daily Heatmap (last 90 days)**
   - GitHub contribution-style grid
   - Colour intensity = completion % that day (0% = lightest, 100% = darkest green)
   - Tooltip on hover showing date + X/Y tasks completed

4. **Status Breakdown Donut Chart**
   - Tasks currently in each status: Backlog / Todo / In Progress / Done

5. **Task Completion Trend — Line Chart (last 30 days)**
   - Daily: tasks completed vs tasks scheduled
   - Two lines: "Scheduled" (blue) and "Completed" (green)

6. **Top 5 Most Productive Days of Week**
   - Horizontal bar chart: Mon–Sun, average daily completion rate

7. **Recent Activity Feed (right side panel)**
   - Last 20 completed occurrences with task name, completion time, relative time ("2 hours ago")

### Data API
Create `GET /api/analytics` that returns all the above data in one response, computed via efficient Prisma aggregation queries. Cache the result for 5 minutes using Next.js `unstable_cache`.

---

## Settings Page (`/settings`)

Sections:
1. **Account** — display email, change password form
2. **Two-Factor Authentication** — show current status, "Regenerate TOTP" (generates new secret, shows new QR code, requires re-verification)
3. **Email Notifications** — toggle Job 1 and Job 2 on/off (stored in User table, add `emailDailyReport: Boolean @default(true)` and `emailTomorrowPreview: Boolean @default(true)` columns), display recipient email
4. **Danger Zone** — "Delete all tasks" button with confirmation dialog

---

## UI/UX Design Specification

### Design System
- **Primary colour:** Deep indigo `#4F46E5`
- **Accent:** Amber `#F59E0B`
- **Surface:** White `#FFFFFF` / Dark: `#0F172A`
- **Font:** `Geist` (sans) + `Geist Mono` (mono) — load from `next/font/google`
- **Radius:** `0.625rem` (rounded-lg for cards, rounded-full for chips)
- **Shadow:** Layered shadows for cards (`shadow-sm` at rest, `shadow-lg` on hover/drag)

### Layout
- **Desktop:** Fixed left sidebar (240px) with nav links + app logo. Main content area takes the rest.
- **Mobile:** Bottom navigation bar (5 icons: Board, Today, Analytics, Settings, ➕ Add Task). Sidebar hidden.
- **Breakpoint for switch:** `md` (768px)

### Sidebar nav items
- 📋 Board
- ☀️ Today
- 📊 Analytics
- ⚙️ Settings
- At bottom: user email + Logout button

### Dark Mode
- Full dark mode support via Tailwind `dark:` classes
- Toggle button in sidebar/header
- Preference persisted in `localStorage`

### Animations & Polish
- Kanban column cards: subtle `hover:-translate-y-1 transition-transform` lift on hover
- Drag overlay: semi-transparent card with `scale-105` and `rotate-1` transform
- Drawer slide-in: `translate-x-full → translate-x-0` with `ease-out 200ms`
- Page transitions: fade-in on route change
- Progress bars: animated fill on mount
- Empty states: SVG illustrations (inline, not external images)
- Loading skeletons for all data-fetching states (use shadcn/ui `Skeleton`)
- Toast notifications (shadcn/ui `Sonner`) for: task saved, task deleted, occurrence completed, email sent

### Mobile Optimisations
- Drag-and-drop uses touch events (dnd-kit supports this natively)
- Kanban board on mobile: horizontal scroll with snapping (one column visible at a time, with left/right swipe)
- Touch-friendly tap targets (minimum 44px)
- The ➕ in bottom nav opens the Task Creation Drawer

---

## API Routes Structure

```
/api/auth/[...nextauth]     — NextAuth handler
/api/auth/setup-totp        — POST: generate secret, return QR
/api/auth/verify-totp       — POST: verify code, complete login
/api/auth/change-password   — POST: change password

/api/tasks                  — GET (all tasks), POST (create task)
/api/tasks/[id]             — GET, PATCH (update task), DELETE
/api/tasks/[id]/reorder     — PATCH: update priority/status after drag

/api/occurrences/today      — GET: today's occurrences
/api/occurrences/[id]/complete   — PATCH: mark complete
/api/occurrences/[id]/uncomplete — PATCH: mark incomplete

/api/analytics              — GET: all analytics data

/api/settings               — GET/PATCH: user settings

/api/init                   — GET: initialises cron singleton (called via instrumentation.ts)
```

All API routes must:
- Validate session (return 401 if not authenticated)
- Validate request body with Zod
- Return typed JSON responses
- Handle errors with proper HTTP status codes and messages

---

## Project File Structure

```
/
├── app/
│   ├── (auth)/
│   │   ├── login/page.tsx
│   │   ├── setup-totp/page.tsx
│   │   └── verify-totp/page.tsx
│   ├── (dashboard)/
│   │   ├── layout.tsx          ← sidebar + bottom nav layout
│   │   ├── board/page.tsx
│   │   ├── today/page.tsx
│   │   ├── analytics/page.tsx
│   │   └── settings/page.tsx
│   ├── api/
│   │   └── ... (all routes above)
│   ├── layout.tsx              ← root layout, font, theme provider
│   └── globals.css
├── components/
│   ├── kanban/
│   │   ├── KanbanBoard.tsx
│   │   ├── KanbanColumn.tsx
│   │   ├── TaskCard.tsx
│   │   └── DragOverlayCard.tsx
│   ├── tasks/
│   │   ├── TaskDrawer.tsx
│   │   ├── DateTimePicker.tsx
│   │   └── ColourPicker.tsx
│   ├── analytics/
│   │   ├── StatsCard.tsx
│   │   ├── CompletionHeatmap.tsx
│   │   └── ... (chart components)
│   ├── layout/
│   │   ├── Sidebar.tsx
│   │   └── BottomNav.tsx
│   └── ui/                     ← shadcn/ui components
├── lib/
│   ├── prisma.ts               ← Prisma client singleton
│   ├── auth.ts                 ← NextAuth config
│   ├── brevo.ts                ← Brevo email wrapper
│   ├── cron.ts                 ← node-cron job definitions
│   ├── totp.ts                 ← otplib helpers
│   └── utils.ts                ← cn() and other helpers
├── hooks/
│   ├── useTasks.ts
│   └── useAnalytics.ts
├── types/
│   └── index.ts
├── prisma/
│   ├── schema.prisma
│   └── seed.ts
├── instrumentation.ts          ← Next.js hook to start cron on boot
├── middleware.ts               ← Auth route protection
├── docker-compose.yml
├── Dockerfile
├── .env.example
├── Makefile
└── README.md
```

---

## README.md

Include:
1. Prerequisites (Docker, Node.js optional for local dev)
2. Quick start: `cp .env.example .env` → fill in values → `make dev`
3. First login credentials
4. How to set up Google Authenticator (screenshots optional)
5. How to get a Brevo API key
6. How to run DB migrations manually
7. Environment variable reference table

---

## Implementation Order (Follow This Sequence)

1. Set up Next.js project with TypeScript, Tailwind, shadcn/ui init
2. Write `docker-compose.yml` and `Dockerfile`
3. Write Prisma schema and run initial migration
4. Write seed script and confirm DB connection
5. Implement NextAuth with credentials provider + Zod validation
6. Build TOTP setup and verification flow (pages + API routes)
7. Build middleware for route protection (including `pendingTotp` guard)
8. Build sidebar layout + bottom nav (desktop + mobile)
9. Build Task CRUD API routes (with Zod validation)
10. Build Task Creation/Editing Drawer component
11. Build Kanban Board with dnd-kit (columns + cards + drag logic)
12. Build Today View page
13. Build Analytics API + Analytics page with all charts
14. Build Settings page
15. Implement Brevo email wrapper + cron jobs + instrumentation hook
16. Dark mode toggle
17. Polish: loading skeletons, toasts, empty states, animations
18. Write README

---

## Critical Implementation Notes

- **Timezone**: All cron jobs and date comparisons must use `Asia/Kolkata (IST, UTC+5:30)`. Use `date-fns-tz` for all date operations. Store dates in PostgreSQL as UTC; display in IST.
- **Single user**: No registration page. The only user is created via the seed script. Remove any "sign up" links.
- **Task occurrences on edit**: When a task's schedule is updated, delete all future (not yet completed) occurrences and regenerate them. Past completed occurrences must be preserved.
- **Optimistic UI**: For drag-and-drop and occurrence completion, update UI immediately and sync with server. On server error, revert and show a toast.
- **Security**: Sanitise all inputs. Use Prisma parameterised queries (no raw SQL unless necessary). Set `httpOnly: true, secure: true, sameSite: strict` on session cookies. Rate-limit the login endpoint (5 attempts per 15 minutes) using a simple in-memory Map or `upstash/ratelimit`-style logic.
- **Environment variables**: Never hardcode secrets. Access only via `process.env`. Throw an error at startup if required vars are missing.
- **Cron singleton**: Ensure cron jobs are registered only once even in Next.js dev mode (hot reload). Use a global variable guard: `if (!(global as any).__cronInitialised) { ... }`
- **next.config.js**: Set `output: 'standalone'` for the optimised Docker build.

---

## Import / Export (JSON + CSV)

### Export

Add an **"Export All Tasks"** section in Settings → Data Management.

Two buttons: **Export JSON** and **Export CSV**. Both are client-triggered downloads — no page navigation, just a `<a href="..." download>` generated from the API response.

**`GET /api/tasks/export?format=json`**
Returns a JSON file download (`Content-Disposition: attachment; filename="tasks-YYYY-MM-DD.json"`).

JSON structure:
```json
[
  {
    "id": "cuid",
    "title": "Task title",
    "description": "...",
    "status": "TODO",
    "priority": 1000,
    "color": "#6366f1",
    "createdAt": "2024-01-01T00:00:00.000Z",
    "occurrences": [
      { "date": "2024-01-15", "time": "09:00", "isCompleted": false, "completedAt": null }
    ]
  }
]
```

**`GET /api/tasks/export?format=csv`**
Returns a flat CSV download (`Content-Disposition: attachment; filename="tasks-YYYY-MM-DD.csv"`).

CSV columns (one row per occurrence):
```
Task ID, Title, Description, Status, Color, Priority, Date, Time, Is Completed, Completed At, Created At
```
If a task has no occurrences, still include one row with empty date/time/completion fields.

---

### Import

Add an **"Import Tasks"** section in Settings → Data Management, below Export.

**UI flow:**
1. File input (accepts `.json` and `.csv` only)
2. On file selected → call `POST /api/tasks/import/preview` (sends the file)
3. Show a preview modal/drawer:
   - Total tasks found in file
   - Conflict handling radio: **"Skip duplicates"** (match by title) or **"Overwrite duplicates"**
   - A scrollable preview table: Title | Status | Occurrences count | Action (Import / Skip)
4. "Confirm Import" button → calls `POST /api/tasks/import/confirm` with the parsed data + conflict strategy
5. Show a toast: "Imported X tasks successfully. Y skipped."

**`POST /api/tasks/import/preview`**
- Accepts `multipart/form-data` with a `file` field
- Parses JSON or CSV (detect by file extension or MIME type)
- Validates structure with Zod (soft validation — flag invalid rows, don't throw)
- Returns: `{ tasks: ParsedTask[], invalidRows: number, duplicates: string[] }`

**`POST /api/tasks/import/confirm`**
- Body: `{ tasks: ParsedTask[], strategy: "skip" | "overwrite" }`
- Creates tasks + occurrences in a Prisma transaction
- For "overwrite": delete existing task (matching by title, case-insensitive) + its occurrences first
- Returns: `{ imported: number, skipped: number }`

**CSV Parser**: Use a simple hand-rolled parser (do NOT use `csv-parse` or external packages). Group rows by Task ID (or by Title if ID is missing) to reconstruct the task + occurrences structure before inserting.

---

## Deployment: Build → Docker Hub → VPS

### Architecture Decision
Use **docker-compose with 4 services on the same VPS** — this is the correct production approach for a single-server deployment:
- `postgres` — database
- `app` — Next.js application (pulled from Docker Hub)
- `nginx` — reverse proxy, handles HTTP→HTTPS redirect and SSL termination
- `certbot` — obtains and renews Let's Encrypt certificates

Putting postgres and the app in a literal single container is an anti-pattern (no independent restarts, no volume isolation, harder to debug). docker-compose on one VPS gives you the same "everything on one server" benefit with none of the drawbacks.

---

### Step 1 — Local Build & Push to Docker Hub

Add these targets to the `Makefile`:

```makefile
DOCKER_HUB_USER ?= yourdockerhubusername
IMAGE_NAME      ?= kanban-todo
IMAGE_TAG       ?= latest
FULL_IMAGE      := $(DOCKER_HUB_USER)/$(IMAGE_NAME):$(IMAGE_TAG)

# Local development
dev:
	docker compose up --build

down:
	docker compose down

migrate:
	docker compose exec app npx prisma migrate deploy

seed:
	docker compose exec app npx prisma db seed

# Build for production and push to Docker Hub
build:
	docker build --platform linux/amd64 -t $(FULL_IMAGE) .

push: build
	docker push $(FULL_IMAGE)

# Deploy on VPS (SSH in, pull, restart)
deploy:
	ssh $(VPS_USER)@$(VPS_HOST) "\
		cd /opt/kanban-todo && \
		docker compose -f docker-compose.prod.yml pull app && \
		docker compose -f docker-compose.prod.yml up -d --no-deps app"

# Get SSL certificate (run once on VPS after DNS is pointed)
ssl-init:
	ssh $(VPS_USER)@$(VPS_HOST) "\
		cd /opt/kanban-todo && \
		docker compose -f docker-compose.prod.yml run --rm certbot certonly \
		--webroot --webroot-path=/var/www/certbot \
		--email $(CERTBOT_EMAIL) --agree-tos --no-eff-email \
		-d $(APP_DOMAIN) -d www.$(APP_DOMAIN)"
```

**Build note**: Always build with `--platform linux/amd64` to ensure compatibility with most VPS providers (even if you're on Apple Silicon / ARM locally).

---

### Step 2 — VPS Production docker-compose

Create a separate `docker-compose.prod.yml` committed to the repo. This is what runs on the VPS.

```yaml
# docker-compose.prod.yml
services:
  postgres:
    image: postgres:16-alpine
    restart: always
    environment:
      POSTGRES_DB: ${POSTGRES_DB:-tododb}
      POSTGRES_USER: ${POSTGRES_USER:-todouser}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
    volumes:
      - postgres_data:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U ${POSTGRES_USER:-todouser} -d ${POSTGRES_DB:-tododb}"]
      interval: 5s
      timeout: 5s
      retries: 10
    # Do NOT expose port 5432 to host in production

  app:
    image: ${DOCKER_HUB_USER}/kanban-todo:latest
    restart: always
    depends_on:
      postgres:
        condition: service_healthy
    environment:
      DATABASE_URL: postgresql://${POSTGRES_USER:-todouser}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB:-tododb}
      NEXTAUTH_SECRET: ${NEXTAUTH_SECRET}
      NEXTAUTH_URL: https://${APP_DOMAIN}
      BREVO_API_KEY: ${BREVO_API_KEY}
      EMAIL_FROM: ${EMAIL_FROM}
      EMAIL_TO: ${EMAIL_TO}
      TOTP_APP_NAME: ${TOTP_APP_NAME:-KanbanTodo}
      TZ: Asia/Kolkata
      NODE_ENV: production
    expose:
      - "3000"
    # Do NOT expose port 3000 to host; nginx handles it

  nginx:
    image: nginx:1.25-alpine
    restart: always
    ports:
      - "80:80"
      - "443:443"
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./nginx/conf.d:/etc/nginx/conf.d:ro
      - certbot_etc:/etc/letsencrypt:ro
      - certbot_www:/var/www/certbot:ro
    depends_on:
      - app

  certbot:
    image: certbot/certbot:latest
    volumes:
      - certbot_etc:/etc/letsencrypt
      - certbot_www:/var/www/certbot
    # This service is run manually via `make ssl-init` and the renewal cron on the VPS
    entrypoint: /bin/sh -c "trap exit TERM; while :; do certbot renew --quiet; sleep 12h & wait $${!}; done"

volumes:
  postgres_data:
  certbot_etc:
  certbot_www:
```

---

### Step 3 — Nginx Configuration

Create these files in the repo under `nginx/`:

**`nginx/nginx.conf`** (main config):
```nginx
user nginx;
worker_processes auto;
error_log /var/log/nginx/error.log warn;
pid /var/run/nginx.pid;

events {
    worker_connections 1024;
}

http {
    include /etc/nginx/mime.types;
    default_type application/octet-stream;
    sendfile on;
    keepalive_timeout 65;
    client_max_body_size 10M;
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml;
    include /etc/nginx/conf.d/*.conf;
}
```

**`nginx/conf.d/app.conf`** (domain config):
```nginx
# Redirect HTTP → HTTPS
server {
    listen 80;
    server_name YOUR_DOMAIN www.YOUR_DOMAIN;

    # Required for Let's Encrypt ACME challenge
    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

# HTTPS server
server {
    listen 443 ssl;
    server_name YOUR_DOMAIN www.YOUR_DOMAIN;

    ssl_certificate /etc/letsencrypt/live/YOUR_DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/YOUR_DOMAIN/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # Security headers
    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
    add_header X-Frame-Options DENY always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy strict-origin-when-cross-origin always;

    location / {
        proxy_pass http://app:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_cache_bypass $http_upgrade;
    }
}
```

**Tell Claude**: Replace `YOUR_DOMAIN` in `nginx/conf.d/app.conf` with the actual value from the `APP_DOMAIN` env var at deploy time. Add a sed replacement step in the deploy Makefile target.

---

### Step 4 — DNS Records (Add These at Your Domain Registrar)

Tell Claude to include this section verbatim in the README under "DNS Setup":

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

---

### Step 5 — VPS First-Time Setup Script

Include a `scripts/vps-setup.sh` script in the repo:

```bash
#!/bin/bash
# Run this once on a fresh VPS (Ubuntu 22.04 / Debian 12)
set -e

echo "Installing Docker..."
curl -fsSL https://get.docker.com | sh
usermod -aG docker $USER

echo "Installing Docker Compose plugin..."
apt-get install -y docker-compose-plugin

echo "Creating app directory..."
mkdir -p /opt/kanban-todo/nginx/conf.d
cd /opt/kanban-todo

echo "Done. Next steps:"
echo "1. Copy docker-compose.prod.yml, nginx/, and .env to /opt/kanban-todo/"
echo "2. Point DNS A records to this server's IP: $(curl -s ifconfig.me)"
echo "3. Wait for DNS propagation, then run: make ssl-init"
echo "4. Run: docker compose -f docker-compose.prod.yml up -d"
echo "5. Run migrations: docker compose -f docker-compose.prod.yml exec app npx prisma migrate deploy"
echo "6. Run seed: docker compose -f docker-compose.prod.yml exec app npx prisma db seed"
```

---

### Step 6 — Certificate Auto-Renewal

Let's Encrypt certificates expire every 90 days. The `certbot` service in docker-compose.prod.yml runs `certbot renew` every 12 hours automatically. It will only actually renew when the cert is within 30 days of expiry.

Also add a cron job on the VPS host as a safety net (add via `crontab -e` on the VPS):
```cron
0 3 * * * cd /opt/kanban-todo && docker compose -f docker-compose.prod.yml exec certbot certbot renew --quiet && docker compose -f docker-compose.prod.yml exec nginx nginx -s reload
```

---

## Updated File Structure (additions only)

```
/
├── docker-compose.prod.yml        ← production VPS compose file
├── nginx/
│   ├── nginx.conf                 ← main nginx config
│   └── conf.d/
│       └── app.conf               ← domain + SSL + proxy config
├── scripts/
│   └── vps-setup.sh               ← one-time VPS bootstrap script
├── Makefile                       ← updated with build/push/deploy/ssl-init targets
└── app/
    └── api/
        └── tasks/
            ├── export/route.ts    ← GET ?format=json|csv
            └── import/
                ├── preview/route.ts
                └── confirm/route.ts
```

---

## Updated Implementation Order

Replace the previous Implementation Order with this complete sequence:

1. Set up Next.js project with TypeScript, Tailwind, shadcn/ui init
2. Write `docker-compose.yml` (dev) and `Dockerfile`
3. Write Prisma schema and run initial migration
4. Write seed script and confirm DB connection
5. Implement NextAuth with credentials provider + Zod validation
6. Build TOTP setup and verification flow (pages + API routes)
7. Build middleware for route protection (including `pendingTotp` guard)
8. Build sidebar layout + bottom nav (desktop + mobile)
9. Build Task CRUD API routes (with Zod validation)
10. Build Task Creation/Editing Drawer component
11. Build Kanban Board with dnd-kit (columns + cards + drag logic)
12. Build Today View page
13. Build Analytics API + Analytics page with all charts
14. Build Settings page (including Data Management section)
15. Implement Import (JSON + CSV) — preview + confirm API routes + UI
16. Implement Export (JSON + CSV) — API routes + download buttons in Settings
17. Implement Brevo email wrapper + cron jobs + instrumentation hook
18. Dark mode toggle
19. Polish: loading skeletons, toasts, empty states, animations
20. Write `docker-compose.prod.yml`, `nginx/`, `scripts/vps-setup.sh`
21. Update Makefile with `build`, `push`, `deploy`, `ssl-init` targets
22. Write README with: quick start, DNS setup table, Docker Hub deploy steps, first-login guide, Brevo setup, env var reference

