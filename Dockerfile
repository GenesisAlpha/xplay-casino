FROM node:24-alpine

WORKDIR /app

# Dependências (node:sqlite é built-in do Node 22+, sem dependência nativa).
COPY package*.json ./
RUN npm ci --omit=dev

COPY . .

ENV DB_PATH=/data/portal.db
ENV PORT=3000

EXPOSE 3000

CMD ["node", "server.js"]
