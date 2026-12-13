FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN --mount=type=secret,id=proxy_ca if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi && npm ci --no-audit
COPY . .
RUN --mount=type=secret,id=proxy_ca if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi && node --use-env-proxy server/font-build.js && npm run build && npm prune --omit=dev --offline --no-audit

FROM node:24-bookworm-slim AS web
ENV NODE_ENV=production DATA_DIR=/data HOST=0.0.0.0 XDG_CACHE_HOME=/tmp
WORKDIR /app
RUN mkdir /data && chown node:node /data
COPY --chmod=0644 --from=build /app/NotoSansCJKsc-Regular.otf /app/server/OFL.txt /usr/local/share/fonts/
COPY --from=build /app/node_modules ./node_modules
COPY --chown=node:node --from=build /app/dist ./dist
COPY --chown=node:node package.json ./
COPY --chown=node:node server ./server
# The slim image has no system fontconfig defaults. Use the bundled font and writable cache.
RUN mkdir -p /etc/fonts && printf '%s\n' '<fontconfig><dir>/usr/local/share/fonts</dir><cachedir>/tmp/fontconfig</cachedir></fontconfig>' > /etc/fonts/fonts.conf
USER node
CMD ["node","server/web.js"]
