# The Lavra checker. No key or token is ever in the image: Compose mounts them as files under /run/secrets.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8787 LAVRA_DATA_DIR=/data
# Fixed non-root user, so host secret files can be owned by the same UID (10001).
RUN groupadd --system --gid 10001 lavra \
 && useradd --system --uid 10001 --gid 10001 --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin lavra
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
# The checker pays vet402 with the same capped payment code the agent uses.
COPY hermes-pay/package.json ./hermes-pay/
COPY hermes-pay/src ./hermes-pay/src
# Created and owned before VOLUME, so a new named volume starts out owned by 10001:10001.
RUN mkdir -p /data && chown 10001:10001 /data && chmod 700 /data
VOLUME /data
USER 10001:10001
EXPOSE 8787
CMD ["node", "src/server.ts"]
