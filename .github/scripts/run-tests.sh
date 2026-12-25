#!/usr/bin/env bash
# Runs unit and browser tests from the repository root. The frontend must be built first.
# Each file gets its own process, because Bun module mocks are process-wide.
set -uo pipefail
export DATABASE_URL="${DATABASE_URL:-postgresql://127.0.0.1:1/unused}"
failed=()
run() {
  echo "::group::$1"
  "${@:2}" || failed+=("$1")
  echo "::endgroup::"
}

while read -r file; do
  run "$file" bun test "./$file"
done < <(git ls-files 'server/__tests__/unit/*.test.ts' 'server/__tests__/integration/*.test.ts' \
  'server/aiServer/*.test.ts' 'shared/*.test.ts' 'app/tests/*.test.mjs')

while read -r file; do
  # Files that import TypeScript sources or bun: modules directly need Bun.
  if grep -qE "from ['\"](bun|\.\./src/)|import\(['\"]\.\./src/" "$file"; then
    run "$file" bun "$file"
  else
    run "$file" node "$file"
  fi
done < <(git ls-files 'app/tests/*.mjs' ':!app/tests/*.test.mjs')

if ((${#failed[@]})); then
  printf 'Failed: %s\n' "${failed[@]}"
  exit 1
fi
echo "All unit and browser tests passed"
