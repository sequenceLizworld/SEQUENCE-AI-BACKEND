FROM node:20-alpine AS builder

WORKDIR /app

RUN apk add --no-cache openssl python3 make g++ git

COPY package*.json ./
COPY prisma ./prisma/

RUN npm ci

COPY tsconfig.json ./
COPY src ./src/
COPY scripts ./scripts/

RUN npx prisma generate
RUN npm run build

FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

RUN apk add --no-cache openssl git && \
    addgroup -S seqgroup && adduser -S sequser -G seqgroup && \
    mkdir -p /tmp/sequence-ai-sandbox && \
    chown -R sequser:seqgroup /tmp/sequence-ai-sandbox /app

COPY --from=builder --chown=sequser:seqgroup /app/package*.json ./
COPY --from=builder --chown=sequser:seqgroup /app/node_modules ./node_modules
COPY --from=builder --chown=sequser:seqgroup /app/dist ./dist
COPY --from=builder --chown=sequser:seqgroup /app/prisma ./prisma

USER sequser

EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:4000/api/v1/monitoring/health || exit 1

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/server.js"]
