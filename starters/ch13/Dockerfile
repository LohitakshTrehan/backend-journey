# The notes app as a container image. Build it from notes-app/ with: docker build -t notes-app .
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
# TODO: copy package.json and package-lock.json, then RUN npm ci --omit=dev. Doing that before you copy
#   the code puts the dependencies in a layer of their own, which Docker reuses until package*.json change.
# TODO: copy the rest of the code. .dockerignore keeps node_modules, tests and secrets out.
# TODO: switch to the unprivileged user that the node image provides: USER node.
EXPOSE 8080
# TODO: use the exec form, a JSON array, so that node is the main process and receives SIGTERM itself.
CMD node server.mjs
