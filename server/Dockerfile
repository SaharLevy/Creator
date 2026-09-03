# One image, two entrypoints: index.ts serves HTTP, worker.ts drains the queue.
# Compose picks between them with `command`, so the worker is never a separate
# service to build, version or deploy.
#
# Build context is the repo root — the server workspace cannot install without
# shared/ next to it, and npm resolves the whole workspace tree at once.
#
# Development target. A slim production stage comes with the first deploy.
FROM node:24-bookworm-slim

# The finalize step draws overlays and pulls a poster frame.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package.json package-lock.json* ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm install

COPY shared/ shared/
COPY server/ server/

RUN npm run --workspace @stealth/shared build

EXPOSE 4000
CMD ["npm", "run", "--workspace", "@stealth/server", "dev"]
