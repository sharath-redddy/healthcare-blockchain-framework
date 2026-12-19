#!/usr/bin/env bash
# Run one command against a disposable, offline Kubo repository.
set -euo pipefail
export IPFS_PATH
IPFS_PATH=$(mktemp -d)
cleanup() {
  if [[ -n ${pid:-} ]]; then
    kill "$pid" 2>/dev/null || true
    wait "$pid" || true
  fi
  rm -rf -- "$IPFS_PATH"
}
trap cleanup EXIT
ipfs init --profile=test >/dev/null
ipfs config Addresses.API /ip4/127.0.0.1/tcp/5001
ipfs config Addresses.Gateway /ip4/127.0.0.1/tcp/8080
ipfs daemon --offline >"$IPFS_PATH/start.log" 2>&1 &
pid=$!
for attempt in {1..45}; do
  kill -0 "$pid"
  if grep -q 'Daemon is ready' "$IPFS_PATH/start.log"; then
    export KUBO_API_URL=http://127.0.0.1:5001 KUBO_GATEWAY_URL=http://127.0.0.1:8080
    "$@"
    exit 0
  fi
  sleep 1
done
echo "Kubo did not start. Check loopback ports 5001 and 8080." >&2
exit 1
