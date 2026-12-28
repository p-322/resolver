#!/usr/bin/env bash
# What the image does, checked by running it the way the README says to run it.
#
#   docker build -t resolver:local . && scripts/verify-image.sh resolver:local
#
# GitHub runs this on every image before it publishes one. Every run below gets a file system it
# cannot write to, no privileges and 256 MB; only its own folder, /data, can be written to.
#
#   1. it refuses to start without settings, and says which file is missing;
#   2. it does not run as root;
#   3. it answers a visitor, from the example in this repository;
#   4. it takes a list, and still has it in a new container with the same folder;
#   5. it stops by itself when asked to, within 5 seconds;
#   6. nothing is in it that is only needed to work on it.
#
# Exit 0: every check passed. 1: a check failed, named. 2: Docker is not here, so nothing was
# checked. Needs docker, curl and openssl.
set -euo pipefail

image="${1:-resolver:local}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if ! docker info >/dev/null 2>&1; then
  echo "image check: docker is not running here, so nothing was checked" >&2
  exit 2
fi

name="resolver-check-$$"
data="$(mktemp -d)"
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  # What the container wrote belongs to its own user.
  docker run --rm --user 0 --entrypoint sh -v "$data:/data" "$image" -c "rm -rf /data/*" >/dev/null 2>&1 || true
  rm -rf "$data" 2>/dev/null || true
}
trap cleanup EXIT
fail() {
  echo "image check FAILED: $*" >&2
  docker logs "$name" 2>&1 | tail -5 >&2 || true
  exit 1
}

safely=(--read-only --cap-drop ALL --security-opt no-new-privileges --memory 256m)
start() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker run -d --name "$name" "${safely[@]}" -v "$data:/data" \
    -e RESOLVER_LISTEN=0.0.0.0:8080 -e RESOLVER_RECEIVE=0.0.0.0:8081 \
    -p 127.0.0.1::8080 -p 127.0.0.1::8081 "$image" >/dev/null || fail "$1: it cannot be run"
  visitors="http://$(docker port "$name" 8080/tcp | head -1)"
  lists="http://$(docker port "$name" 8081/tcp | head -1)"
  for _ in $(seq 1 50); do
    if curl -fsS -o /dev/null -H "Host: id.museum.example" "$visitors/_health" 2>/dev/null; then return; fi
    sleep 0.2
  done
  fail "$1: it does not answer within 10 seconds"
}
# Where a visitor who asks for this code is sent.
leads_to() {
  curl -sS -o /dev/null -w '%{redirect_url}' -H "Host: id.museum.example" "$visitors/ark:/12345/$1"
}

# 1. Without settings.
code=0
said="$(docker run --rm "${safely[@]}" -v "$data:/data" "$image" 2>&1)" || code=$?
[ "$code" -eq 1 ] || fail "1: without settings it should exit 1; it exited $code: $said"
grep -q "resolver.json" <<<"$said" || fail "1: it should name resolver.json; it said: $said"
echo "image check 1 OK: it refuses to start without settings and names the file"

# 2. Not root.
uid="$(docker run --rm --entrypoint id "$image" -u)"
[ "$uid" != 0 ] || fail "2: it runs as root"
echo "image check 2 OK: it runs as user $uid"

# 3. A visitor. The example, with a list that is sent in beside the one in its folder.
key="$(openssl rand -hex 16)"
hash="$(printf %s "$key" | openssl dgst -sha256 | sed 's/.* //')"
mkdir "$data/lists"
cp "$here/example/lists/objects.csv" "$data/lists/"
cat >"$data/resolver.json" <<JSON
{ "names": { "id.museum.example": { "ark": "12345", "languages": ["en"],
    "find": [{ "list": "objects" }, { "list": "sent" }] } },
  "receive": { "sent": { "keySha256": "$hash" } } }
JSON
chmod -R a+rwX "$data"
start 3
to="$(leads_to lamp-1)"
[ "$to" = "https://museum.example/collection/lamp-1" ] || fail "3: lamp-1 leads to '$to'"
echo "image check 3 OK: it answers a visitor"

# 4. A list, kept.
curl -fsS -o /dev/null -X PUT -H "Authorization: Bearer $key" \
  -d '{"entries":[{"code":"new-1","to":[{"address":"https://museum.example/new-1"}]}]}' \
  "$lists/lists/sent" || fail "4: it does not take a list"
start 4
to="$(leads_to new-1)"
[ "$to" = "https://museum.example/new-1" ] || fail "4: in a new container new-1 leads to '$to'"
echo "image check 4 OK: a list that was sent in is kept in its folder"

# 5. Stopping. Docker kills it after 30 seconds, which gives exit code 137.
before="$(date +%s)"
docker stop -t 30 "$name" >/dev/null
took=$(($(date +%s) - before))
code="$(docker inspect -f '{{.State.ExitCode}}' "$name")"
[ "$code" -eq 0 ] && [ "$took" -le 5 ] || fail "5: it stopped with exit code $code after $took seconds"
echo "image check 5 OK: it stops when asked to"

# 6. Nothing extra.
for extra in node_modules test .git; do
  docker run --rm --entrypoint sh "$image" -c "test ! -e $extra" || fail "6: $extra is in the image"
done
echo "image check 6 OK: only the program is in it"

echo "image check: all 6 passed for $image"
