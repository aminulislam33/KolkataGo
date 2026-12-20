# ---- Stage 1: Build React/Vite static bundle ----
FROM node:22-alpine AS builder

WORKDIR /src/frontend
RUN corepack enable

# Cache dependencies first
COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

# Build production bundle (relative /api works cleanly behind Caddy)
COPY frontend/ ./
ARG VITE_API_BASE=/api
ARG VITE_CARTO_API_KEY=
ENV VITE_API_BASE=$VITE_API_BASE
ENV VITE_CARTO_API_KEY=$VITE_CARTO_API_KEY
RUN pnpm build

# ---- Stage 2: Serve static assets + reverse proxy /api via Caddy ----
FROM caddy:2-alpine

COPY --from=builder /src/frontend/dist /srv
COPY Caddyfile /etc/caddy/Caddyfile

EXPOSE 80 443
