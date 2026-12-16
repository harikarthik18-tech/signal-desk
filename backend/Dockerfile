FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    libpq5 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt /app/requirements.txt
RUN pip install --upgrade pip && pip install -r /app/requirements.txt

# Install Playwright Chromium + OS deps so the production browser fallback works.
# Tradeoff: this significantly increases image size (Chromium + system libraries,
# typically several hundred MB) and build time. It is kept because the fallback
# scraper requires a real browser in production; remove ONLY if that fallback
# is dropped. Installed to a shared path so the non-root user can execute it.
RUN playwright install --with-deps chromium \
    && chmod -R a+rX /ms-playwright

COPY . /app

RUN useradd --create-home --shell /bin/bash signaldesk \
    && mkdir -p /app/storage/reports \
    && chown -R signaldesk:signaldesk /app

COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

USER signaldesk

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=15s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8000/health || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
