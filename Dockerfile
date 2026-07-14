# --- build stage ---
FROM node:20-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY tsconfig.server.json vite.config.ts ./
COPY src ./src
COPY web ./web
RUN pnpm run build
RUN pnpm prune --prod

# --- runtime stage ---
FROM node:20-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json ./
EXPOSE 8787
USER node
CMD ["node", "dist/server/server.js"]
