# syntax=docker/dockerfile:1
# Build context = repo root:
#   NODE_AUTH_TOKEN=$(gh auth token) docker build -f apps/api/Dockerfile --secret id=node_auth_token,env=NODE_AUTH_TOKEN .
# Bun runs the api from source (it handles the decorators), so there is no build step. Migrations run at startup
# (src/core/db.ts runMigrations). The InconsisID SDK (@the-inconsistent/inconsisid) is a private package on GitHub
# Packages: the install reads it with a read:packages token, passed as a build secret so it never lands in a layer.

FROM oven/bun:1.3-debian AS pruner
WORKDIR /app
RUN bun install -g turbo@^2
COPY . .
RUN turbo prune @wg/api --docker

FROM oven/bun:1.3-debian
WORKDIR /app
COPY --from=pruner /app/out/json/ .
COPY .npmrc .
RUN --mount=type=secret,id=node_auth_token,env=NODE_AUTH_TOKEN bun install --no-verify --production
COPY --from=pruner /app/out/full/ .
WORKDIR /app/apps/api
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
CMD ["bun", "src/main.ts"]
