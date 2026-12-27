FROM node:22-bookworm-slim
WORKDIR /app
COPY contracts ./contracts
RUN cd contracts && npm install --include=optional --no-audit --no-fund
COPY web ./web
COPY devnet ./devnet
RUN cd devnet && npm install --omit=dev --no-audit --no-fund
ENV NODE_ENV=production
EXPOSE 10000
CMD ["node","devnet/server.js"]
