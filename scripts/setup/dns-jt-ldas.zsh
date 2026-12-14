#!/usr/bin/env zsh
# Point jt.ldas.jp at GitHub Pages (CNAME jt -> nakamura196.github.io, DNS only).
#
# Requires: op (1Password CLI) with the item "Cloudflare DNS jt ldas.jp"
# (zone ldas.jp, DNS Edit only), curl, jq.
# Usage:    zsh scripts/setup/dns-jt-ldas.zsh
# Safe to run twice: it updates the record if it exists, creates it if not.
set -euo pipefail

ZONE_NAME=ldas.jp
RECORD=jt.ldas.jp
TARGET=nakamura196.github.io
API=https://api.cloudflare.com/client/v4

TOKEN=$(op item get "Cloudflare DNS jt ldas.jp" --vault Personal --fields credential --reveal | tr -d '\n')
auth=(-H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json")

ZONE_ID=$(curl -fsS "${auth[@]}" "$API/zones?name=$ZONE_NAME" | jq -r '.result[0].id')
[[ -n "$ZONE_ID" && "$ZONE_ID" != null ]] || { echo "zone $ZONE_NAME not found" >&2; exit 1; }

body=$(jq -n --arg n "$RECORD" --arg c "$TARGET" '{type:"CNAME", name:$n, content:$c, proxied:false, ttl:1, comment:"GitHub Pages for nakamura196/japanese-texts"}')

existing=$(curl -fsS "${auth[@]}" "$API/zones/$ZONE_ID/dns_records?name=$RECORD" | jq -r '.result[0].id // empty')
if [[ -n "$existing" ]]; then
  curl -fsS -X PUT "${auth[@]}" "$API/zones/$ZONE_ID/dns_records/$existing" -d "$body" | jq '{success, name: .result.name, type: .result.type, content: .result.content, proxied: .result.proxied}'
else
  curl -fsS -X POST "${auth[@]}" "$API/zones/$ZONE_ID/dns_records" -d "$body" | jq '{success, name: .result.name, type: .result.type, content: .result.content, proxied: .result.proxied}'
fi

unset TOKEN auth
echo "Public DNS (may take a minute):"
dig +short "$RECORD" @1.1.1.1 || true
