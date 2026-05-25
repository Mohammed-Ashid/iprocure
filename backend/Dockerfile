# Playwright base image: Chromium + OS deps preinstalled, Python 3.12 on Ubuntu.
# (browsers match the pinned playwright==1.49.0 in requirements.txt)
FROM mcr.microsoft.com/playwright/python:v1.49.0-noble

ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

# Dependencies first for better layer caching.
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY tests ./tests

# pwuser ships with the Playwright image and can access the installed browsers.
RUN chown -R pwuser:pwuser /app
USER pwuser

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
