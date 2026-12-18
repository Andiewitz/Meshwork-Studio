FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY client/package.json ./client/
COPY server/services/ai/package.json ./server/services/ai/
COPY server/services/canvas/package.json ./server/services/canvas/
COPY server/services/connector/package.json ./server/services/connector/
COPY server/services/metrics/package.json ./server/services/metrics/
COPY server/services/team/package.json ./server/services/team/
COPY server/services/workspace/package.json ./server/services/workspace/
RUN npm ci --ignore-scripts
COPY tsconfig.json ./
COPY client/src ./client/src
COPY diagram ./diagram
COPY server/shared ./server/shared
COPY server/services/connector ./server/services/connector
RUN npm run build -w @meshwork/connector-service
RUN npm ci --ignore-scripts --omit=dev -w @meshwork/connector-service

FROM node:22-bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/server/services/connector/node_modules ./server/services/connector/node_modules
COPY --from=build --chown=node:node /app/server/services/connector/dist ./server/services/connector/dist
WORKDIR /app/server/services/connector
ENV NODE_ENV=production CONNECTOR_BIND=0.0.0.0
USER node
EXPOSE 5011
HEALTHCHECK --interval=30s CMD node -e "fetch('http://127.0.0.1:5011/ready').then(r=>process.exit(r.ok?0:1))"
CMD ["node","dist/index.mjs"]
