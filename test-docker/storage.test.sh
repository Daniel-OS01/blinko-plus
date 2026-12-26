#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
compose=(docker compose --env-file /dev/null -p storage-test)
"${compose[@]}" -f docker-compose.yml config --format json | jq -e '
  .services.postgres.volumes[0] | .type == "volume" and .source == "postgres_data" and .target == "/var/lib/postgresql/data"
' >/dev/null
for file in docker-compose.yml docker-compose.prod.yml; do
  DATABASE_URL=fixture "${compose[@]}" -f "$file" config --format json | jq -e '
    .services["blinko-website"].volumes[0] | .type == "volume" and .source == "blinko_data" and .target == "/app/.blinko"
  ' >/dev/null
done
if DATABASE_URL='' "${compose[@]}" -f docker-compose.prod.yml config --quiet 2>/dev/null; then
  exit 1
fi

scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT
cd "$scratch"
export DOCKER_HOST=unix://"$scratch"/nonexistent.sock
# Record only operation names and mount arguments, never environment values.
docker() {
  echo "$1" >> calls
  case "$1" in
    network) echo existing ;;
    ps) if [[ $existing == yes ]]; then echo existing; fi ;;
    inspect) echo "$mount_info"; return "$inspect_status" ;;
    run|create)
      while (( $# )); do
        if [[ $1 == -v ]]; then echo "$2" >> mounts; fi
        shift
      done ;;
    cp)
      if [[ $2 == blinko-website:* ]]; then mkdir -p "$3/.blinko"; else echo restore >> calls; fi ;;
  esac
}
export -f docker
export mount_info inspect_status=0
export existing=no
bash < "$root/install.sh" >/dev/null
grep -Fxq 'blinko-postgres-data:/var/lib/postgresql/data' mounts
grep -Fxq 'blinko-data:/app/.blinko' mounts
printf 'y\nlocal files\n' | bash "$root/install.sh" >/dev/null
grep -Fxq "$scratch/local files:/app/.blinko" mounts

existing=yes
for mount_info in 'volume:existing' 'bind:/path with spaces' ''; do
  : > mounts
  : > calls
  bash "$root/update.sh" >/dev/null
  if [[ -n $mount_info ]]; then
    grep -Fxq "${mount_info#*:}:/app/.blinko" mounts
  else
    test ! -s mounts
    grep -Fxq restore calls
  fi
done
for mount_info in 'tmpfs:' 'volume:' 'readonly:bind:/files' ''; do
  : > calls
  if [[ -z $mount_info ]]; then inspect_status=1; fi
  if bash "$root/update.sh" >/dev/null 2>&1; then exit 1; fi
  test "$(cat calls)" = inspect
done
