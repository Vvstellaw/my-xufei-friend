FROM node:24.22.3-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY frontend ./frontend
RUN npm run build

FROM node:24.22.3-trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 python3-venv libgomp1 ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY deployment/requirements.txt ./deployment/requirements.txt
RUN python3 -m venv /opt/python && /opt/python/bin/pip install --no-cache-dir --target /app/tmp/pipeline-runtime/site-packages -r deployment/requirements.txt
COPY mvp ./mvp
COPY scripts ./scripts
COPY deployment ./deployment
COPY --from=frontend /app/frontend/dist ./frontend/dist
ENV NODE_ENV=production XUFEI_PYTHON=/opt/python/bin/python PYTHONUTF8=1 PHONE_HOST= MVP_PORT=4174
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 CMD ["node","-e","fetch('http://127.0.0.1:4174/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","deployment/production.mjs"]
