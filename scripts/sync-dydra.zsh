#!/usr/bin/env zsh
# Upload public/japanese-texts.ttl (replace) and public/vocab.ttl (append)
# to the public Dydra SPARQL repository ut-digital-archives/japanese-texts.
#
# Prerequisites:
# - 1Password CLI (`op`) signed in with item "Dydra API Key" (vault Personal)
# - Public repository ut-digital-archives/japanese-texts created on Dydra
#
# Usage:
#   zsh scripts/sync-dydra.zsh
set -euo pipefail
cd "$(dirname "$0")/.."

ACCOUNT="${DYDRA_ACCOUNT:-ut-digital-archives}"
REPO="${DYDRA_REPO:-japanese-texts}"
SERVICE_URL="https://dydra.com/${ACCOUNT}/${REPO}/service?default"
SPARQL_URL="https://dydra.com/${ACCOUNT}/${REPO}/sparql"

TOKEN="$(op item get 'Dydra API Key' --vault Personal --fields credential --reveal | tr -d '\n')"
trap 'echo "Ensuring public read access (privacySetting=5) on ${ACCOUNT}/${REPO}"
PRIV_CODE="$(curl -sS -o /dev/null -w '%{http_code}' -u "${TOKEN}:" -X POST "https://dydra.com/${ACCOUNT}/system/sparql" -H 'Content-Type: application/sparql-update' --data-binary "DELETE { ?s <urn:dydra:privacySetting> \"3\" } INSERT { ?s <urn:dydra:privacySetting> \"5\" } WHERE { ?s <urn:dydra:privacySetting> \"3\" . FILTER(CONTAINS(STR(?s), \"/${REPO}\")) }")"
echo "Privacy update status: ${PRIV_CODE}"

unset TOKEN' EXIT

echo "Uploading public/japanese-texts.ttl (PUT replace) -> ${SERVICE_URL}"
PUT_CODE="$(curl -sS -o /dev/null -w '%{http_code}' -u "${TOKEN}:" -X PUT "${SERVICE_URL}" -H 'Content-Type: text/turtle' --data-binary '@public/japanese-texts.ttl')"
echo "PUT status: ${PUT_CODE}"
[[ "${PUT_CODE}" == 2* ]] || { echo "PUT failed" >&2; exit 1; }

echo "Uploading public/vocab.ttl (POST append) -> ${SERVICE_URL}"
POST_CODE="$(curl -sS -o /dev/null -w '%{http_code}' -u "${TOKEN}:" -X POST "${SERVICE_URL}" -H 'Content-Type: text/turtle' --data-binary '@public/vocab.ttl')"
echo "POST status: ${POST_CODE}"
[[ "${POST_CODE}" == 2* ]] || { echo "POST failed" >&2; exit 1; }

echo "Ensuring public read access (privacySetting=5) on ${ACCOUNT}/${REPO}"
PRIV_CODE="$(curl -sS -o /dev/null -w '%{http_code}' -u "${TOKEN}:" -X POST "https://dydra.com/${ACCOUNT}/system/sparql" -H 'Content-Type: application/sparql-update' --data-binary "DELETE { ?s <urn:dydra:privacySetting> \"3\" } INSERT { ?s <urn:dydra:privacySetting> \"5\" } WHERE { ?s <urn:dydra:privacySetting> \"3\" . FILTER(CONTAINS(STR(?s), \"/${REPO}\")) }")"
echo "Privacy update status: ${PRIV_CODE}"

unset TOKEN

echo "Verifying public anonymous SPARQL count at ${SPARQL_URL}"
curl -sS -G "${SPARQL_URL}" \
  -H 'Accept: application/sparql-results+json' \
  --data-urlencode 'query=SELECT (COUNT(*) AS ?triples) WHERE { ?s ?p ?o }'
echo ""
