# StageSync — production image
FROM node:24-bookworm-slim

# LibreOffice (headless) enables .ppt/.key/.odp import + .odp export. Remove this layer for a ~600 MB smaller image.
ARG WITH_LIBREOFFICE=true
RUN if [ "$WITH_LIBREOFFICE" = "true" ]; then \
      apt-get update && apt-get install -y --no-install-recommends libreoffice-impress fonts-dejavu && rm -rf /var/lib/apt/lists/*; \
    fi

WORKDIR /app
ENV NODE_ENV=production PORT=3018 DATA_DIR=/app/stagesync-data
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
RUN mkdir -p /app/stagesync-data && chown -R node:node /app/stagesync-data
USER node
EXPOSE 3018
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD node -e "fetch('http://127.0.0.1:3018/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
