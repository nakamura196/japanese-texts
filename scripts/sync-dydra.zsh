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
trap 'unset TOKEN' EXIT

echo "Uploading public/japanese-texts.ttl (PUT replace) -> ${SERVICE_URL}"
PUT_CODE="$(curl -sS -o /dev/null -w '%{http_code}' -u "${TOKEN}:" -X PUT "${SERVICE_URL}" -H 'Content-Type: text/turtle' --data-binary '@public/japanese-texts.ttl')"
echo "PUT status: ${PUT_CODE}"
[[ "${PUT_CODE}" == 2* ]] || { echo "PUT failed" >&2; exit 1; }

echo "Uploading public/vocab.ttl (POST append) -> ${SERVICE_URL}"
POST_CODE="$(curl -sS -o /dev/null -w '%{http_code}' -u "${TOKEN}:" -X POST "${SERVICE_URL}" -H 'Content-Type: text/turtle' --data-binary '@public/vocab.ttl')"
echo "POST status: ${POST_CODE}"
[[ "${POST_CODE}" == 2* ]] || { echo "POST failed" >&2; exit 1; }

echo "Ensuring public anonymous acl:Read on ${ACCOUNT}/${REPO}"
ACL_TTL="@prefix acl: <http://www.w3.org/ns/auth/acl#> . @prefix foaf: <http://xmlns.com/foaf/0.1/> . [ acl:accessTo <http://dydra.com/accounts/${ACCOUNT}/repositories/${REPO}>, <http://dydra.com/${ACCOUNT}/${REPO}>, <http://dydra.com/${ACCOUNT}/repositories/${REPO}> ; acl:agent foaf:Agent ; acl:mode acl:Read ] ."
ACL_CODE="$(curl -sS -o /dev/null -w '%{http_code}' -u "${TOKEN}:" -X POST "https://dydra.com/${ACCOUNT}/system/service" -H 'Content-Type: text/turtle' --data-raw "${ACL_TTL}")"
echo "ACL update status: ${ACL_CODE}"

unset TOKEN

echo "Verifying public anonymous SPARQL count at ${SPARQL_URL}"
curl -sS -G "${SPARQL_URL}" \
  -H 'Accept: application/sparql-results+json' \
  --data-urlencode 'query=SELECT (COUNT(*) AS ?triples) WHERE { ?s ?p ?o }'
echo ""
