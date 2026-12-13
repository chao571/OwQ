FROM node:24-bookworm-slim AS build
# The context is read-only. Keep the install cache and optional proxy CA out of the image.
RUN --mount=type=bind,target=/source --mount=type=secret,id=proxy_ca --mount=type=cache,target=/root/.npm \
    set -eu; mkdir /build; cd /build; cp -R /source/. .; \
    if [ -f /run/secrets/proxy_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/proxy_ca; fi; \
    npm ci --no-audit; node --use-env-proxy server/font-build.js; npm run build; \
    npm prune --omit=dev --offline --no-audit

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production DATA_DIR=/data
RUN --mount=type=bind,from=build,source=/build,target=/source \
    mkdir -p /data /app/server && chown node:node /data && \
    cp -R /source/node_modules /source/package.json /app/ && \
    cp /source/server/common.js /source/server/allocation.js /app/server/ && chmod -R a+rX /app
WORKDIR /app
USER node

FROM runtime AS payments
ENV PAY_HOST=0.0.0.0
COPY --chmod=0644 server/payments.js server/review.js server/pay-notify.js ./server/
CMD ["node","server/payments.js"]

FROM runtime AS web
USER root
ENV HOST=0.0.0.0 XDG_CACHE_HOME=/tmp
RUN --mount=type=bind,from=build,source=/build,target=/source \
    set -eu; cp -R /source/dist ./; \
    for module in auth automation community connect discovery escrow import messages models moderate notify public seed storage store stream trust web; do cp "/source/server/$module.js" server/; done; \
    cp /source/server/lake.jpg server/; chmod -R a+rX dist server; \
    mkdir -p /usr/local/share/fonts /etc/fonts; \
    install -m 644 /source/NotoSansCJKsc-Regular.otf /source/server/OFL.txt /usr/local/share/fonts/; \
    printf '%s\n' '<fontconfig><dir>/usr/local/share/fonts</dir><cachedir>/tmp/fontconfig</cachedir></fontconfig>' > /etc/fonts/fonts.conf
USER node
CMD ["node","server/web.js"]
