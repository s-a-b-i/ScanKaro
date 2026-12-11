# DoItAll website, production image: the built site + the download API (yt-dlp + ffmpeg) in one Node process.
#   docker build -t doitall .
#   docker run -p 8787:8787 doitall          -> http://localhost:8787
FROM node:22-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg python3 python3-pip ca-certificates \
  && pip3 install --no-cache-dir --break-system-packages yt-dlp \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /src/dist ./dist
COPY server/server.mjs ./server/server.mjs
ENV NODE_ENV=production PORT=8787 HSTS=1
EXPOSE 8787
USER node
HEALTHCHECK --interval=60s --timeout=5s CMD node -e "fetch('http://localhost:8787/api/dl/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/server.mjs"]
