FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN --mount=type=secret,id=proxy_ca if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi && npm ci --no-audit
COPY . .
RUN --mount=type=secret,id=proxy_ca if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi && node --use-env-proxy server/font-build.js && npm run build && npm prune --omit=dev --offline --no-audit

FROM node:24-bookworm-slim AS base
ENV NODE_ENV=production DATA_DIR=/data
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY --chown=node:node --from=build /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node server/common.js ./server/
USER node

FROM base AS payments
COPY --chown=node:node server/payments.js server/allocation.js server/review.js server/pay-notify.js ./server/
ENV PAY_HOST=0.0.0.0
CMD ["node","server/payments.js"]

FROM base AS web
ENV XDG_CACHE_HOME=/tmp
COPY --from=build /app/NotoSansCJKsc-Regular.otf /app/server/OFL.txt /usr/local/share/fonts/
COPY --chown=node:node server/web.js server/updates.js server/database-name.js server/import.js server/trust.js server/messages.js server/jobs.js server/models.js server/discovery.js server/allocation.js server/connect.js server/store.js server/seed.js server/public.js server/storage.js server/automation.js server/moderate.js server/showcase.js server/lake.jpg ./server/
COPY --chown=node:node --from=build /app/dist ./dist
ENV HOST=0.0.0.0
CMD ["node","server/web.js"]
