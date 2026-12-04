# ===== Build stage =====
FROM node:22-slim AS build
WORKDIR /app

# openssl cần cho Prisma
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# Sao chép tài nguyên tĩnh (portal) vào dist để chạy production
RUN cp -r src/server/public dist/server/public

# ===== Runtime stage =====
FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Prisma client + schema (cần cho migrate lúc chạy)
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY prisma ./prisma
COPY --from=build /app/dist ./dist

# Cloud Run cấp PORT qua env; app đã đọc process.env.PORT
EXPOSE 8080
ENV PORT=8080

CMD ["node", "dist/index.js"]
