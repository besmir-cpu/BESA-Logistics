#!/bin/bash
# Prepares a blank test Postgres. Refuses anything that is not local.
set -euo pipefail
[[ "${BESA_TEST_DB:-}" =~ @(127\.0\.0\.1|localhost)[:/] ]] || { echo 'BESA_TEST_DB must be a local test database';exit 1; }
cd "$(dirname "$0")/../.."
for f in tests/database/stub.sql supabase/migrations/{003,005,20261021091328,20261021093650,20261021102842,20261225103000,20261225120000,20261225130000,20261225140000,20261225160000,20261225180000,20261225200000,20261225210000,20261225230000,20261226120000}*;do psql "$BESA_TEST_DB" -v ON_ERROR_STOP=1 -qAt -f "$f" >/dev/null;done
