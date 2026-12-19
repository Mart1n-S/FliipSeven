# syntax=docker/dockerfile:1

# The Flip 7 multiplayer server, with the page it serves.
#
# Node is an exact 24.x release, pinned by digest: a moving tag (lts,
# latest) could bring another major version. Dependabot proposes the next
# releases of the 24 line (see .github/dependabot.yml).

# ---- Build: the page and the server. Plain JavaScript, the same on every
# platform, so it is built once, on the machine running the build.
FROM --platform=$BUILDPLATFORM node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html .env.multi tsconfig*.json vite.config.ts vite.server.config.ts ./
COPY public ./public
COPY src ./src
COPY server ./server
# Types, lint and tests run in the CI before this build.
RUN npx vite build --mode multi && npm run build:server

# ---- Run: Node, the two packages the server uses, and the built files.
FROM node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6
LABEL org.opencontainers.image.source="https://github.com/Mart1n-S/FliipSeven" \
      org.opencontainers.image.description="Flip 7 : serveur multijoueur et page du jeu"
ENV NODE_ENV=production \
    PORT=3000 \
    STATIC_DIR=/app/dist
WORKDIR /app
COPY package.json package-lock.json ./
# Only what the server needs (socket.io). Then npm goes: the server never
# uses it, and it carries most of the image's known flaws.
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
 && rm -rf /root/.npm /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-server ./dist-server
# Any user but root; the cluster runs it as this one, on a read-only
# filesystem: the server writes nothing.
USER 10001:10001
EXPOSE 3000
CMD ["node", "--enable-source-maps", "dist-server/index.js"]
