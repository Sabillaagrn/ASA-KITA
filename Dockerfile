# syntax=docker/dockerfile:1
# Image multi-stage ASA KITA backend: API (default), worker, dan migrasi memakai image yang sama.
#   API     : docker run … asa-kita-backend
#   Worker  : docker run … asa-kita-backend node dist/src/worker/main.js
#   Migrasi : docker run … asa-kita-backend node dist/scripts/migrate.js latest
# CATATAN: validasi env menolak NODE_ENV=production selama WhatsApp masih mock (PD-04) dan storage lokal (PD-05).

ARG NODE_IMAGE=node:22-bookworm-slim

# ---- 1. dependensi lengkap (untuk build) ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---- 2. build TypeScript ----
FROM deps AS build
COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
COPY scripts ./scripts
COPY database ./database
RUN npm run build

# ---- 3. dependensi produksi saja ----
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# ---- 4. runtime ----
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    APP_PORT=3000
WORKDIR /app
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node database ./database
COPY --chown=node:node package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.APP_PORT||3000)+'/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/src/main.js"]
