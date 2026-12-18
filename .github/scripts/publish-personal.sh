#!/usr/bin/env bash
set -euo pipefail

[[ "$GITHUB_REPOSITORY" == Daniel-OS01/blinko-plus && "$GITHUB_REF" == refs/heads/main ]]
version=$RELEASE_VERSION
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
run=${PREVIOUS_RUN:-$GITHUB_RUN_ID}
[[ "$run" =~ ^[0-9]+$ ]]
api="repos/$GITHUB_REPOSITORY/actions/runs/$run"
sha=$GITHUB_SHA
if [[ -n "${PREVIOUS_RUN:-}" ]]; then
  sha=$(gh api "$api" | jq -er --arg repo "$GITHUB_REPOSITORY" '
    select(.conclusion == "success" and .event == "workflow_dispatch" and
           .head_repository.full_name == $repo and .head_branch == "main" and
           .path == ".github/workflows/personal-build.yml") | .head_sha')
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]]
  git merge-base --is-ancestor "$sha" "$GITHUB_SHA"
fi

# Never replace a published version or attach an unrelated build to a draft.
for tag in "$version" "v$version"; do
  if git show-ref --verify --quiet "refs/tags/$tag"; then
    echo "::error::Tag $tag already exists. Choose a new version."
    exit 1
  fi
done
release_tag="personal-$version"
target=(--target "$sha")
if git show-ref --verify --quiet "refs/tags/$release_tag"; then
  [[ "$(git rev-parse "$release_tag^{commit}")" == "$sha" ]]
  target=(--verify-tag)
fi
if gh release view "$release_tag" >/dev/null 2>&1; then
  echo "::error::Release $release_tag already exists"
  exit 1
fi
work=$(mktemp -d)
gh api "$api/artifacts" > "$work/artifacts.json"
download() {
  local name=$1 file=$2 id digest
  read -r id digest < <(jq -er --arg name "$name" --arg sha "$sha" '
    [.artifacts[] | select(.name == $name and .workflow_run.head_sha == $sha and (.expired | not))]
    | select(length == 1) | .[0] | [.id, .digest] | @tsv' "$work/artifacts.json")
  [[ "$id" =~ ^[0-9]+$ && "$digest" =~ ^sha256:[a-f0-9]{64}$ ]]
  gh api "repos/$GITHUB_REPOSITORY/actions/artifacts/$id/zip" > "$file"
  echo "${digest#sha256:}  $file" | sha256sum -c -
}

archive="$work/blinko-arm64-$version.zip"
apk="$work/Blinko_${version}_universal.apk"
download "blinko-arm64-$version" "$archive"
download packages-Android "$work/android.zip"
unzip -p "$work/android.zip" "$(basename "$apk")" > "$apk"
test -s "$apk"
unzip -p "$archive" blinko-arm64.tar | docker load
local_image="blinko-plus:$version-arm64"
docker image inspect "$local_image" | jq -e --arg sha "$sha" --arg version "$version" '
  .[0] | .Os == "linux" and .Architecture == "arm64" and
  .Config.Labels["org.opencontainers.image.revision"] == $sha and
  .Config.Labels["org.opencontainers.image.version"] == $version'

image=ghcr.io/daniel-os01/blinko-plus
docker tag "$local_image" "$image:$version-arm64"
docker push "$image:$version-arm64"
docker pull --platform linux/arm64 "$image:$version-arm64"
[[ "$(docker image inspect -f '{{.Id}}' "$image:$version-arm64")" == "$(docker image inspect -f '{{.Id}}' "$local_image")" ]]

# Use GITHUB_TOKEN so this release does not dispatch desktop or multi-arch builds.
cat > "$work/notes.md" <<EOF
Signed Android APK and Linux ARM64 server image from commit $sha.

- Android: download and install **$(basename "$apk")**.
- Docker: \`docker pull $image:$version-arm64\` or use \`$image:personal\` for the current personal release.
- Offline: extract **$(basename "$archive")** and run \`docker load -i blinko-arm64.tar\`.
EOF
gh release create "$release_tag" "$apk" "$archive" "${target[@]}" --latest \
  --title "Blinko Plus $version" --notes-file "$work/notes.md"
docker tag "$local_image" "$image:personal"
docker push "$image:personal"
gh release view "$release_tag" --json isDraft,assets --jq 'select(.isDraft == false) | .assets[].name'
