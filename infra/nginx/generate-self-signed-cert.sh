#!/usr/bin/env bash
set -euo pipefail

CERT_DIR="${1:-$(cd "$(dirname "$0")" && pwd)/certs}"
mkdir -p "$CERT_DIR"

openssl req -x509 -nodes -days 365 -newkey rsa:2048 \
  -keyout "$CERT_DIR/privkey.pem" \
  -out "$CERT_DIR/fullchain.pem" \
  -subj "/CN=localhost/O=SignalDeskAI" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"

chmod 600 "$CERT_DIR/privkey.pem"
echo "Generated self-signed TLS certificates in $CERT_DIR"
