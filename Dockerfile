# The hosted Lavra checker. Keys come from the host's environment, never from the image.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=8080
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
# The checker pays vet402 with the same capped payment code the agent uses.
COPY hermes-pay/package.json ./hermes-pay/
COPY hermes-pay/src ./hermes-pay/src
RUN mkdir data && chown node:node data
USER node
EXPOSE 8080
CMD ["node", "src/server.ts"]
