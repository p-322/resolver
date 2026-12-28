# Node runs the TypeScript in src/ as it is, and there are no packages to install. What the image
# must do is checked by running it: scripts/verify-image.sh.
FROM node:26-slim

ENV NODE_ENV=production
WORKDIR /app
COPY package.json LICENSE ./
COPY src ./src

# The user that the Node image comes with. Nothing here needs root.
USER node

# The folder with resolver.json and lists/. Lists that are sent in are written to received/ in it,
# which this user must be able to write to.
CMD ["node", "src/main.ts", "/data"]
