#!/usr/bin/env bash
# 病院側のデータベースの試験。ローカルの Postgres 16 を一時的に立てて、
# 00_stub.sql（Supabase の auth の代わり）→ migrations/*.sql → tests/[1-9]*.sql を順に流す。
# Postgres が無い環境では SKIP して合格扱いにする。
set -euo pipefail
shopt -s nullglob
cd "$(dirname "$0")/.."
BIN=/usr/lib/postgresql/16/bin
if [ ! -x "$BIN/initdb" ]; then echo "SKIP: Postgres 16 がないため、DBの試験は飛ばしました"; exit 0; fi
TMP=$(mktemp -d)
RUN=""
if [ "$(id -u)" = "0" ]; then chown postgres "$TMP"; RUN="runuser -u postgres --"; fi
cleanup() { $RUN "$BIN/pg_ctl" -D "$TMP/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$TMP"; }
trap cleanup EXIT
$RUN "$BIN/initdb" -D "$TMP/data" -U postgres -A trust -E UTF8 --no-locale >/dev/null
$RUN "$BIN/pg_ctl" -D "$TMP/data" -o "-p 54329 -k $TMP -c listen_addresses=''" -l "$TMP/log" -w start >/dev/null
export PGOPTIONS="-c client_min_messages=warning"
PSQL=(psql -h "$TMP" -p 54329 -U postgres -d postgres -v ON_ERROR_STOP=1 -q -X)
"${PSQL[@]}" -f tests/00_stub.sql
for f in migrations/*.sql; do "${PSQL[@]}" -f "$f"; done
for f in tests/[1-9]*.sql; do echo "-- $f"; "${PSQL[@]}" -f "$f"; done
echo "DB TESTS OK"
