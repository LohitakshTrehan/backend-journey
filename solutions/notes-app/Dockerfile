# The notes app as a container image. Build it from notes-app/ with: docker build -t notes-app .
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
# Dependencies first, in their own layer: Docker rebuilds it only when package*.json change.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
# Then the code, which changes on every commit.
COPY . .
# Run as the unprivileged user the node image provides, not as root.
USER node
EXPOSE 8080
# Exec form: node is the main process and receives SIGTERM itself, so graceful shutdown works.
CMD ["node", "server.mjs"]
