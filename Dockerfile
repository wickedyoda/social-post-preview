# syntax=docker/dockerfile:1
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# The slim image lags the Debian point release; take the pending security
# updates at build time rather than shipping known-open advisories.
RUN apt-get update \
 && apt-get -y upgrade --no-install-recommends \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
# Install, then take the package manager back out: pip vendors its own urllib3
# and setuptools, which a runtime image has no use for and scanners rightly flag.
RUN pip install --no-cache-dir --upgrade pip \
 && pip install --no-cache-dir -r requirements.txt \
 && pip uninstall -y pip setuptools wheel \
 && rm -rf /root/.cache /tmp/*

COPY app ./app

# Unprivileged: nothing here binds a low port or writes to disk.
RUN useradd --uid 10001 --user-group --create-home preview \
 && chown -R preview:preview /app
USER 10001:10001

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD python -c "import sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/healthz', timeout=2).status == 200 else 1)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
