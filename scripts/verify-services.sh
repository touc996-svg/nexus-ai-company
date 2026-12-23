#!/usr/bin/env bash
# All databases and host ports come from the containers started here.
set -euo pipefail
unset DATABASE_URL REDIS_URL LOAD_POSTGRES TEST_POSTGRES TEST_REDIS NEXUS_DELIVERY
pg=''
redis=''
cleanup() {
  if [[ -n "$pg" ]]; then docker stop "$pg" >/dev/null; fi
  if [[ -n "$redis" ]]; then docker stop "$redis" >/dev/null; fi
}
trap cleanup EXIT
export POSTGRES_PASSWORD="$(node -p "require('crypto').randomBytes(32).toString('hex')")"
pg=$(docker run --rm -d -e POSTGRES_PASSWORD -p 127.0.0.1::5432 postgres:17)
redis=$(docker run --rm -d -p 127.0.0.1::6379 redis:7-alpine)
for attempt in {1..60}; do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
pgaddr=$(docker port "$pg" 5432/tcp)
redisaddr=$(docker port "$redis" 6379/tcp)
[[ "$pgaddr" == 127.0.0.1:* && "$redisaddr" == 127.0.0.1:* ]]
for db in checks capacity restored; do docker exec "$pg" createdb -U postgres "$db"; done
base="postgresql://postgres:$POSTGRES_PASSWORD@$pgaddr"
TEST_POSTGRES="$base/checks" TEST_REDIS="redis://$redisaddr" node --import tsx --test tests/server.test.ts
docker exec "$pg" pg_dump -U postgres -Fc --no-owner checks |
  docker exec -i "$pg" pg_restore -U postgres --exit-on-error --no-owner -d restored
counts() {
  docker exec "$pg" psql -U postgres -d "$1" -At -v ON_ERROR_STOP=1 -c 'SELECT count(*),max(id) FROM people'
}
original=$(counts checks)
[[ "$original" != '0|' && "$original" == "$(counts restored)" ]]
docker exec "$pg" psql -U postgres -d restored -v ON_ERROR_STOP=1 -c 'SET ROLE nexus_client; SELECT count(*) FROM organizations'
echo 'Disposable database restore verified'
LOAD_POSTGRES="$base/capacity" npm run load
