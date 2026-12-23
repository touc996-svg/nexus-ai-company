#!/usr/bin/env bash
set -euo pipefail

# Creates only disposable PostgreSQL containers and databases. It never reads application
# and it never restores into application or account data.
command -v docker >/dev/null
container=""
cleanup() {
  if [[ -n "$container" ]]; then docker rm -f "$container" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

password="$(node -p "require('crypto').randomBytes(32).toString('hex')")"
container=$(docker run --rm -d \
  -e POSTGRES_PASSWORD="$password" \
  postgres:17)

for attempt in {1..60}; do
  if docker exec "$container" pg_isready -U postgres >/dev/null 2>&1; then break; fi
  if (( attempt == 60 )); then echo "PostgreSQL did not become ready" >&2; exit 1; fi
  sleep 1
done

docker exec "$container" createdb -U postgres nexus_restore_source
docker exec "$container" createdb -U postgres nexus_restore_target
docker exec -i "$container" psql -U postgres -d nexus_restore_source -v ON_ERROR_STOP=1 <<'SQL'
CREATE TABLE nexus_restore_check (
  id integer PRIMARY KEY,
  value text NOT NULL
);
INSERT INTO nexus_restore_check(id, value) VALUES (1, 'verified');
SQL

docker exec "$container" pg_dump -U postgres -Fc --no-owner nexus_restore_source |
  docker exec -i "$container" pg_restore -U postgres --exit-on-error --no-owner -d nexus_restore_target

source_count=$(docker exec "$container" psql -U postgres -d nexus_restore_source -At \
  -c 'SELECT count(*) FROM nexus_restore_check')
target_count=$(docker exec "$container" psql -U postgres -d nexus_restore_target -At \
  -c 'SELECT count(*) FROM nexus_restore_check')
target_value=$(docker exec "$container" psql -U postgres -d nexus_restore_target -At \
  -c 'SELECT value FROM nexus_restore_check WHERE id=1')

[[ "$source_count" == "1" ]]
[[ "$target_count" == "1" ]]
[[ "$target_value" == "verified" ]]
echo "Disposable pg_dump/pg_restore verification passed"
