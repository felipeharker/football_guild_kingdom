# The server as Cloudflare runs it, in a container: the same build and start
# as `npm run build` and `npm start`. wrangler.jsonc, at the top of the
# repository, builds this image on every deploy; the settings come from the
# Worker in cloudflare/worker.js.

# Builds the page (client/dist) and the server (dist/server.js).
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build

# What runs: the built files and the packages the server needs.
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY --from=build /app/client/dist ./client/dist
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "dist/server.js"]
