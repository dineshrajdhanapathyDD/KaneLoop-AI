# KaneLoop AI: API + dashboard + TaskFlow in one image.
#
#   docker build -t kaneloop .                          dashboard + API + TaskFlow (no browser: Kane runs report NOT_RUN)
#   docker build -t kaneloop-kane --build-arg WITH_KANE=true .
#                                                       adds Google Chrome + Kane CLI so REAL test runs work in the container.
#                                                       Pass LT_USERNAME and LT_ACCESS_KEY at run time (never bake them in).
#
# Runs as the non-root "node" user: Chrome will not start as root without disabling its sandbox.
FROM node:22-slim
ARG WITH_KANE=false
WORKDIR /app

COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace=backend --workspace=frontend --include-workspace-root --no-audit --no-fund

# Chrome + Kane CLI, only when asked. Install steps follow the Kane CI docs (Chrome on PATH, npm global install).
RUN if [ "$WITH_KANE" = "true" ]; then \
      apt-get update && apt-get install -y --no-install-recommends wget gnupg ca-certificates \
      && wget -qO- https://dl-ssl.google.com/linux/linux_signing_key.pub | gpg --dearmor -o /usr/share/keyrings/google.gpg \
      && echo "deb [arch=amd64 signed-by=/usr/share/keyrings/google.gpg] http://dl.google.com/linux/chrome/deb/ stable main" > /etc/apt/sources.list.d/google-chrome.list \
      && apt-get update && apt-get install -y --no-install-recommends google-chrome-stable \
      && npm install -g @testmuai/kane-cli \
      && rm -rf /var/lib/apt/lists/*; \
    fi

COPY . .
RUN npm run build -w frontend && npm run build -w backend && mkdir -p /data && chown -R node:node /app /data

ENV NODE_ENV=production \
    DATA_DIR=/data \
    KANE_HEADLESS=true \
    KANE_CLI_CHROME_PATH=/usr/bin/google-chrome-stable \
    SERVE_DASHBOARD=true \
    AUTOSTART_TASKFLOW=true
USER node
VOLUME ["/data"]
EXPOSE 4000 4100
# Compiled entry point (backend/dist), not tsx.
CMD ["npm", "run", "start:prod", "-w", "backend"]
