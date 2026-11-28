FROM node:22-bookworm-slim AS browser
RUN apt-get update && apt-get install -y --no-install-recommends chromium && rm -rf /var/lib/apt/lists/*
ENV CHROME_PATH=/usr/bin/chromium PDF_NO_SANDBOX=true

FROM browser AS tools
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN DIRECT_DATABASE_URL=postgresql://unused:unused@localhost:5432/unused npx prisma generate
RUN mkdir -p /app/.data/uploads && chown -R node:node /app/.data

FROM tools AS build
ENV NEXT_TELEMETRY_DISABLED=1
RUN DIRECT_DATABASE_URL=postgresql://unused:unused@localhost:5432/unused npm run build

FROM browser AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/assets ./assets
RUN mkdir -p /app/.data/uploads && chown -R node:node /app/.data
ENV CHROME_PATH=/usr/bin/chromium PDF_NO_SANDBOX=true
USER node
EXPOSE 3000
CMD ["node", "server.js"]
