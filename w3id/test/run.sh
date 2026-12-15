#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
W3ID_DIR=$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)
CONTAINER_NAME="japanese-texts-w3id-test"
PORT="${PORT:-18080}"
BASE_URL="http://127.0.0.1:${PORT}"

cleanup() {
  docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM

# Remove any leftover container with the same name before starting.
docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true

# Start official httpd:2.4 with mod_rewrite and AllowOverride All enabled,
# mounting w3id/ at /usr/local/apache2/htdocs/japanese-texts/.
docker run -d \
  --name "$CONTAINER_NAME" \
  -p "127.0.0.1:${PORT}:80" \
  -v "${W3ID_DIR}:/usr/local/apache2/htdocs/japanese-texts:ro" \
  httpd:2.4 \
  sh -c 'sed -i "s/^#LoadModule rewrite_module/LoadModule rewrite_module/" conf/httpd.conf && printf "\n<Directory \"/usr/local/apache2/htdocs\">\n    AllowOverride All\n</Directory>\n" >> conf/httpd.conf && exec httpd-foreground' \
  >/dev/null

# Wait until Apache accepts HTTP requests (bounded wait).
i=0
while [ "$i" -lt 30 ]; do
  if curl -sS -o /dev/null "${BASE_URL}/japanese-texts/" 2>/dev/null; then
    break
  fi
  sleep 1
  i=$((i + 1))
done

if [ "$i" -ge 30 ]; then
  echo "FAIL  Apache did not become ready within 30s"
  docker logs "$CONTAINER_NAME" >&2 || true
  exit 1
fi

FAILURES=0

check() {
  req_path="$1"
  accept="$2"
  want_status="$3"
  want_location="$4"

  headers=$(curl -sS -D - -o /dev/null -H "Accept: ${accept}" "${BASE_URL}${req_path}")
  got_status=$(printf '%s\n' "$headers" | awk 'NR==1 { print $2 }' | tr -d '\r')
  got_location=$(printf '%s\n' "$headers" | awk 'tolower($1)=="location:" { print $2 }' | tr -d '\r')

  if [ "$got_status" = "$want_status" ] && [ "$got_location" = "$want_location" ]; then
    printf 'PASS  %-38s Accept=%-11s -> %s %s\n' "$req_path" "$accept" "$got_status" "$got_location"
  else
    printf 'FAIL  %-38s Accept=%-11s -> got %s %s (expected %s %s)\n' \
      "$req_path" "$accept" "$got_status" "$got_location" "$want_status" "$want_location"
    FAILURES=$((FAILURES + 1))
  fi
}

check "/japanese-texts/"                     "text/html"   "302" "https://jt.ldas.jp/"
check "/japanese-texts"                      "text/html"   "301" "${BASE_URL}/japanese-texts/"
check "/japanese-texts/vocab"                "text/html"   "303" "https://jt.ldas.jp/vocab.ttl"
check "/japanese-texts/vocab"                "text/turtle" "303" "https://jt.ldas.jp/vocab.ttl"
check "/japanese-texts/dump"                 "text/turtle" "302" "https://jt.ldas.jp/japanese-texts.ttl"
check "/japanese-texts/japanese-texts.ttl"   "text/turtle" "302" "https://jt.ldas.jp/japanese-texts.ttl"
check "/japanese-texts/kokin/poem/406"       "text/html"   "303" "https://jt.ldas.jp/kokin/poem/406"
check "/japanese-texts/kokin/poem/406"       "text/turtle" "303" "https://jt.ldas.jp/kokin/poem/406.ttl"
check "/japanese-texts/kokin/preface/kana"   "text/turtle" "303" "https://jt.ldas.jp/kokin/preface/kana.ttl"
check "/japanese-texts/ogura-hyakunin/poem/7" "text/html"  "303" "https://jt.ldas.jp/ogura-hyakunin/poem/7"
check "/japanese-texts/kokin"                "text/html"   "303" "https://jt.ldas.jp/kokin/"
check "/japanese-texts/kokin"                "text/turtle" "303" "https://jt.ldas.jp/japanese-texts.ttl"
check "/japanese-texts/ogura-hyakunin"       "text/html"   "303" "https://jt.ldas.jp/ogura-hyakunin/"
check "/japanese-texts/ogura-hyakunin"       "text/turtle" "303" "https://jt.ldas.jp/japanese-texts.ttl"
check "/japanese-texts/genji"                "text/html"   "303" "https://jt.ldas.jp/genji/"
check "/japanese-texts/genji/"               "text/html"   "303" "https://jt.ldas.jp/genji/"
check "/japanese-texts/genji"                "text/turtle" "303" "https://jt.ldas.jp/japanese-texts.ttl"
check "/japanese-texts/genji/chapter/12"     "text/html"   "303" "https://jt.ldas.jp/genji/chapter/12"
check "/japanese-texts/genji/chapter/12"     "text/turtle" "303" "https://jt.ldas.jp/genji/chapter/12.ttl"
check "/japanese-texts/genji/poem/1"         "text/html"   "303" "https://jt.ldas.jp/genji/poem/1"
check "/japanese-texts/genji/poem/1"         "text/turtle" "303" "https://jt.ldas.jp/genji/poem/1.ttl"
check "/japanese-texts/genji/poem/1.ttl"     "text/turtle" "302" "https://jt.ldas.jp/genji/poem/1.ttl"
check "/japanese-texts/relation/rd5a928efe0" "text/turtle" "303" "https://jt.ldas.jp/japanese-texts.ttl"
check "/japanese-texts/relation/rd5a928efe0" "text/html"   "303" "https://jt.ldas.jp/"
check "/japanese-texts/relation/rd5a928efe0/" "text/turtle" "303" "https://jt.ldas.jp/japanese-texts.ttl"
check "/japanese-texts/kokin/poem/406/"      "text/turtle" "303" "https://jt.ldas.jp/kokin/poem/406.ttl"
check "/japanese-texts/kokin/poem/406.ttl"   "text/turtle" "302" "https://jt.ldas.jp/kokin/poem/406.ttl"
check "/japanese-texts/kokin/poem/406"       "text/html,application/xhtml+xml,*/*;q=0.8" "303" "https://jt.ldas.jp/kokin/poem/406"

if [ "$FAILURES" -ne 0 ]; then
  exit 1
fi
