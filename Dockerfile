FROM node:20-alpine AS base
WORKDIR /app
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

FROM base AS deps
COPY package.json package-lock.json* ./
# Skip lifecycle scripts here: `postinstall` runs `prisma generate`, but the
# schema isn't copied yet in this stage. The builder stage runs it explicitly.
RUN npm ci --ignore-scripts

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

FROM base AS runner
ENV NODE_ENV=production
COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/prisma ./prisma
# Full node_modules so the prisma CLI + tsx (and all their transitive deps)
# work for `migrate deploy` / `db seed` inside the container. The standalone
# server runs fine against this superset; copied first so the standalone
# bundle's own node_modules takes precedence for the app runtime.
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --chown=nextjs:nodejs docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh && chown -R nextjs:nodejs ./prisma ./node_modules/.prisma
USER nextjs
EXPOSE 3000
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "server.js"]
