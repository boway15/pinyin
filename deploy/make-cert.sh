#!/bin/sh
set -eu

if [ -f /certs/cert.pem ] && [ -f /certs/key.pem ]; then
  echo "certificate already exists"
  exit 0
fi

HOSTS="${CERT_HOSTS:-localhost,127.0.0.1}"
SAN=""
OLDIFS=$IFS
IFS=,
for host in $HOSTS; do
  host=$(echo "$host" | tr -d ' ')
  [ -z "$host" ] && continue
  case "$host" in
    *.*.*.*) SAN="${SAN}IP:${host}," ;;
    *) SAN="${SAN}DNS:${host}," ;;
  esac
done
IFS=$OLDIFS
SAN=${SAN%,}

openssl req -x509 -newkey rsa:2048 -sha256 -days 825 -nodes \
  -keyout /certs/key.pem \
  -out /certs/cert.pem \
  -subj "/CN=localhost" \
  -addext "subjectAltName=${SAN}"

chmod 644 /certs/cert.pem
chmod 600 /certs/key.pem
echo "certificate created for ${SAN}"
