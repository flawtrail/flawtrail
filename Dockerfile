# syntax=docker/dockerfile:1.7
# Flawtrail images. Build with docker compose (see docker-compose.yml):
#   web      the Nuxt server (UI, API, live collaboration, /print)
#   worker   the PDF worker (Chromium runs in its own container)
#   plugin-host   runs the code of plugins, shut in
#   tools    gets the database ready before web starts
# docker-bake.hcl builds the same ones for a release, and by itself:
#   website  flawtrail.com, which nobody needs to run Flawtrail
# scripts/scan-images.mjs looks for known vulnerabilities in the finished ones.

# ── What builds. None of it is in a finished image ──
FROM node:24-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202 AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true PUPPETEER_SKIP_DOWNLOAD=1
RUN corepack enable && corepack prepare pnpm@11.5.1 --activate
WORKDIR /app

# ── What runs: Node on Alpine with the fixes of today, and nothing to install packages with ──
FROM node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f AS node-alpine
FROM node-alpine AS runtime
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn* /opt/yarn*
ENV NODE_ENV=production

# Packages that go into a finished image as they are come from the same system.
FROM node-alpine AS packages
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@11.5.1 --activate
WORKDIR /app

# ── Dependencies, from the manifests only (cached until a manifest changes) ──
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY apps/storybook/package.json apps/storybook/
COPY apps/plugin-host/package.json apps/plugin-host/
COPY apps/website/package.json apps/website/
COPY apps/video/package.json apps/video/
COPY packages/core/package.json packages/core/
COPY packages/design/package.json packages/design/
COPY packages/db/package.json packages/db/
COPY packages/editor/package.json packages/editor/
COPY packages/i18n/package.json packages/i18n/
COPY packages/renderer/package.json packages/renderer/
COPY packages/ui/package.json packages/ui/
COPY packages/plugin-kit/package.json packages/plugin-kit/
COPY packages/telemetry/package.json packages/telemetry/
COPY plugins/package.json plugins/
# A flat node_modules: the server bundle must find every package by its bare
# name (pnpm's isolated layout makes the bundler fall back to store paths that
# don't exist in .output). The lockfile is the same either way.
RUN echo "nodeLinker: hoisted" >> pnpm-workspace.yaml
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts \
      --filter "@flawtrail/web..." --filter "@flawtrail/worker..." --filter "@flawtrail/db..." --filter "@flawtrail/plugins..." --filter flawtrail

# ── Build: Prisma client and the Nuxt server bundle ──
FROM deps AS build
COPY . .
RUN echo "nodeLinker: hoisted" >> pnpm-workspace.yaml
# prisma generate reads no database, but its config wants a URL.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN pnpm --filter @flawtrail/db generate \
 && pnpm --filter @flawtrail/plugins build \
 && pnpm --filter @flawtrail/web exec nuxt prepare \
 && pnpm --filter @flawtrail/web build \
 && node scripts/licenses.mjs apps/web apps/web/.output/THIRD-PARTY-LICENSES.txt

# ── web ──
FROM runtime AS web
ENV HOST=0.0.0.0 PORT=3000 UPLOADS_DIR=/data/uploads
# How the commands in package.json are run here, for messages that name one.
ENV COMMAND_PREFIX="docker compose run --rm tools"
# When it has to stop, it saves what people are writing after the last request has
# ended. It waits this long for that, so everything is saved within 30 seconds.
ENV NITRO_SHUTDOWN_TIMEOUT=10000
WORKDIR /app
RUN mkdir -p /data/uploads && chown node:node /data/uploads
COPY --from=build --chown=node:node /app/apps/web/.output ./.output
# Where the source of this image is, for "About Flawtrail". A release fills it in.
ARG SOURCE_URL="https://github.com/flawtrail/flawtrail"
ENV NUXT_PUBLIC_SOURCE_URL=$SOURCE_URL
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", ".output/server/index.mjs"]

# ── worker and tools, each bundled into a few files. No browser in here ──
FROM build AS bundle
RUN node scripts/bundle.mjs /bundle

FROM runtime AS worker
ENV UPLOADS_DIR=/data/uploads
RUN mkdir -p /data/uploads && chown node:node /data/uploads
WORKDIR /app/apps/worker
COPY --from=bundle /bundle/THIRD-PARTY-LICENSES.txt /app/
COPY --from=bundle /bundle/apps/worker ./
COPY locales /app/locales
# To unlock an engagement that an older version locked away.
COPY packages/db/prisma/migrations /app/packages/db/prisma/migrations
# The report themes a demo starts over with.
COPY themes /app/themes
USER node
# Node itself is PID 1, so `docker stop` reaches the worker, which hands its
# job back to the queue before exiting.
CMD ["node", "dist/main.mjs"]

# ── tools: gets the database ready before every start, and the commands an
# administrator needs (scripts/tools.mjs). Only Prisma, which runs the
# migrations, comes with packages of its own ──
FROM packages AS tools-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/core/package.json packages/core/
COPY packages/design/package.json packages/design/
COPY packages/db/package.json packages/db/
COPY packages/i18n/package.json packages/i18n/
COPY packages/telemetry/package.json packages/telemetry/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts --filter @flawtrail/db \
 && pnpm --filter @flawtrail/db rebuild @prisma/engines

FROM runtime AS tools
ENV UPLOADS_DIR=/data/uploads
ENV COMMAND_PREFIX="docker compose run --rm tools"
RUN mkdir -p /data/uploads && chown node:node /data/uploads
WORKDIR /app
COPY --from=tools-deps /app ./
COPY .env.example ./
COPY scripts/setup-env.mjs scripts/tools.mjs scripts/
COPY packages/db/prisma packages/db/prisma
COPY packages/db/prisma.config.ts packages/db/
COPY --from=bundle /bundle/THIRD-PARTY-LICENSES.txt ./
COPY --from=bundle /bundle/packages/db packages/db
COPY locales locales
# The report themes a new installation gets.
COPY themes themes
ENTRYPOINT ["node", "/app/scripts/tools.mjs"]
CMD ["db:setup"]

# ── plugin-host: runs plugins. Holds no database address and no key to Flawtrail ──
FROM packages AS plugin-host-deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/plugin-host/package.json apps/plugin-host/
COPY packages/plugin-kit/package.json packages/plugin-kit/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --ignore-scripts --filter "@flawtrail/plugin-host..."

FROM runtime AS plugin-host
ENV PLUGIN_HOST_PORT=3010
WORKDIR /app
COPY --from=plugin-host-deps /app ./
COPY packages/plugin-kit packages/plugin-kit
COPY apps/plugin-host apps/plugin-host
USER node
WORKDIR /app/apps/plugin-host
EXPOSE 3010
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3010/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/main.ts"]

# ── website: finished pages, and the small server that hands them out ──
FROM base AS website-build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@flawtrail/website..." --filter "@flawtrail/web..." --filter flawtrail
RUN pnpm --filter @flawtrail/website build \
 && node scripts/licenses.mjs apps/website apps/website/.output/THIRD-PARTY-LICENSES.txt

FROM runtime AS website
ENV HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=website-build /app/apps/website/.output ./.output
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s CMD node -e "fetch('http://127.0.0.1:3000/robots.txt').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", ".output/server/index.mjs"]
