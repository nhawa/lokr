FROM node:22-alpine AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app

FROM base AS native-builder
RUN apk add --no-cache build-base
COPY apps/document-parser/src/bridge.c /tmp/bridge.c
RUN cc -std=c11 -O2 -Wall -Wextra -Werror -o /parser-bridge /tmp/bridge.c

FROM base AS dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY packages/core/package.json packages/core/package.json
COPY packages/database/package.json packages/database/package.json
COPY packages/documents/package.json packages/documents/package.json
RUN pnpm install --frozen-lockfile --fetch-timeout=600000 --fetch-retries=5 --network-concurrency=1

FROM dependencies AS builder
COPY apps/web apps/web
COPY apps/worker apps/worker
COPY packages/core packages/core
COPY packages/database packages/database
COPY packages/documents packages/documents
RUN pnpm --filter @lokr/web build

FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 20002 nextjs \
  && mkdir -p /var/lib/lokr/resumes \
  && chown nextjs:nodejs /var/lib/lokr/resumes
COPY --from=builder --chown=nextjs:nodejs /app/apps/web ./apps/web
COPY --from=builder --chown=nextjs:nodejs /app/apps/worker ./apps/worker
COPY --from=builder --chown=nextjs:nodejs /app/packages/core ./packages/core
COPY --from=builder --chown=nextjs:nodejs /app/packages/database ./packages/database
COPY --from=builder --chown=nextjs:nodejs /app/packages/documents ./packages/documents
COPY --from=dependencies --chown=nextjs:nodejs /app/node_modules ./node_modules
COPY --from=dependencies --chown=nextjs:nodejs /app/package.json ./package.json
COPY --from=dependencies --chown=nextjs:nodejs /app/pnpm-workspace.yaml ./pnpm-workspace.yaml
COPY --from=native-builder /parser-bridge /usr/local/bin/parser-bridge
USER nextjs
EXPOSE 3000
CMD ["pnpm", "--filter", "@lokr/web", "exec", "next", "start", "--hostname", "0.0.0.0"]

FROM runner AS web
USER root
RUN apk add --no-cache chromium font-noto
USER nextjs
