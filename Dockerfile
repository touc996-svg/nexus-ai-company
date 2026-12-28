FROM caddy:2 AS proxy
FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=proxy /usr/bin/caddy /usr/local/bin/caddy
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node app app
COPY --chown=node:node backend backend
COPY --chown=node:node lib lib
COPY --chown=node:node public public
COPY --chown=node:node migrations migrations
COPY --chown=node:node deploy deploy
COPY --chown=node:node server.ts schema.sql tsconfig.json ./
ENV NODE_ENV=production PORT=3000 XDG_DATA_HOME=/tmp/caddy XDG_CONFIG_HOME=/tmp/caddy-config
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD node -e "fetch('http://127.0.0.1:3000/health/ready').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"
CMD ["node","deploy/entrypoint.mjs"]
