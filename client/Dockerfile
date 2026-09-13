# Build context is the repo root — the client imports @creator/shared, and npm
# resolves the whole workspace tree at once.
# Development target; the production build is served as static files later.
FROM node:24-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json* ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm install

COPY shared/ shared/
COPY client/ client/

RUN npm run --workspace @creator/shared build

EXPOSE 5173
CMD ["npm", "run", "--workspace", "@creator/client", "dev"]
