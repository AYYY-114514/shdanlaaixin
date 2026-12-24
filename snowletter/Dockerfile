FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DATA_DIR=/app/var

COPY package.json ./
COPY server.js ./
COPY lib ./lib
COPY public ./public
COPY data/default-content.json ./data/default-content.json

RUN mkdir -p /app/var && chown -R node:node /app/var
USER node

EXPOSE 3000
VOLUME ["/app/var"]
CMD ["node", "server.js"]
