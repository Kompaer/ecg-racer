# syntax=docker/dockerfile:1

FROM node:22-slim AS builder
WORKDIR /app

# Enable pnpm via corepack matching frontend/package.json
RUN corepack enable && corepack prepare pnpm@12.6.0 --activate

COPY frontend/package.json frontend/pnpm-lock.yaml frontend/pnpm-workspace.yaml frontend/nuxt.config.ts ./
RUN pnpm install --no-frozen-lockfile

COPY frontend/ ./
RUN pnpm build

FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NITRO_HOST=0.0.0.0
ENV NITRO_PORT=3700
ENV HOST=0.0.0.0
ENV PORT=3700

# Copy built Nitro/Nuxt server and seed persistent data folder
COPY --from=builder /app/.output ./.output
COPY --from=builder /app/server/data ./server/data

EXPOSE 3700

CMD ["node", ".output/server/index.mjs"]
