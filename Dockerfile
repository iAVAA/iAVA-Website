# syntax=docker/dockerfile:1.7
#
# Stages
#   dev      hot-reloading Astro dev server        (docker compose up dev)
#   build    lint, type-check, test and build      (used by prod)
#   dist     just the built files, for exporting   (docker build --target dist --output dist .)
#   prod     static site served by nginx           (docker compose up web)

ARG NODE_VERSION=26
ARG NGINX_VERSION=1.30

# ---------- base: Node + pnpm (Corepack is no longer bundled with Node 25+) ----------
FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG PNPM_VERSION=12.29.0
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    ASTRO_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@${PNPM_VERSION} && pnpm --version
WORKDIR /app

# ---------- deps: install once, cached on the lockfile ----------
FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ---------- dev ----------
FROM deps AS dev
ENV NODE_ENV=development
EXPOSE 4321
CMD ["pnpm", "dev", "--host", "0.0.0.0", "--port", "4321"]

# ---------- build ----------
FROM deps AS build
# Where the site will live. GitHub Pages project repo: SITE_URL=https://iavaa.github.io BASE_PATH=/iAVA-Website
ARG SITE_URL=https://iavaa.github.io
ARG BASE_PATH=/
ENV SITE_URL=${SITE_URL} BASE_PATH=${BASE_PATH}
COPY . .
ARG SKIP_CHECKS=false
RUN if [ "$SKIP_CHECKS" != "true" ]; then pnpm lint && pnpm check && pnpm test; fi
RUN pnpm build

# ---------- dist: export the static files (CI uploads these to GitHub Pages) ----------
FROM scratch AS dist
COPY --from=build /app/dist /

# ---------- prod: tiny nginx image with only the static files ----------
FROM nginx:${NGINX_VERSION}-alpine AS prod
# Run as the unprivileged nginx user: pid file in /tmp, cache owned by nginx.
RUN sed -i -e 's,^pid .*;,pid /tmp/nginx.pid;,' -e '/^user /d' /etc/nginx/nginx.conf \
 && chown -R nginx:nginx /var/cache/nginx
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
USER nginx
CMD ["nginx", "-g", "daemon off;"]
