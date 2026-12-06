FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV PORT=3000 DB_FILE=/app/data/ardoise.db
VOLUME /app/data
EXPOSE 3000
CMD ["node", "src/server.js"]
