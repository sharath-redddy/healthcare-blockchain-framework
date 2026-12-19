#!/usr/bin/env bash
# Requires one matching set of PostgreSQL server and client binaries in PATH.
set -euo pipefail
dir=$(mktemp -d)
cleanup() {
  if [[ -e "$dir/data/postmaster.pid" ]]; then pg_ctl -D "$dir/data" stop -m fast; fi
  rm -rf -- "$dir"
}
trap cleanup EXIT
password=$(openssl rand -hex 24)
initdb -D "$dir/data" -U runner -A scram-sha-256 --pwfile=<(printf '%s\n' "$password") >/dev/null
pg_ctl -D "$dir/data" -l "$dir/server.log" -o "-k $dir -p 56436 -h 127.0.0.1" start
export PG_TEST_ADMIN="postgresql://runner:$password@127.0.0.1:56436/postgres?sslmode=disable"
"$@"
