FROM node:24-bookworm-slim AS ui
WORKDIR /ui
COPY package*.json ./
RUN npm ci
COPY ui.jsx ./
RUN npm run build
FROM python:3.12-slim-bookworm
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY models.sha256 fetch_models.py ./
RUN python fetch_models.py && useradd --create-home runner
COPY --from=ui /ui/bundle.js .
COPY app.py demo.py engine.py index.html design.css validate.py ./
USER runner
CMD ["sh","-c","python app.py && exec uvicorn app:app --host 0.0.0.0 --port 7860 --no-proxy-headers"]
