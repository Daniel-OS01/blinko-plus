#!/usr/bin/env bash
set -euo pipefail
case "$TARGET" in
  ghcr) exit 0 ;;
  dockerhub|both) ;;
  *) echo "::error::Choose dockerhub, ghcr, or both for the registry."; exit 1 ;;
esac
missing=0
if [[ -z "${HUB_USER//[[:space:]]/}" ]]; then
  echo "::error::DOCKER_USERNAME is missing or blank. Set it to the Docker ID, not an email address, in Settings > Environments > main > Environment secrets."
  missing=1
fi
if [[ -z "${HUB_TOKEN//[[:space:]]/}" ]]; then
  echo "::error::DOCKER_PASSWORD is missing or blank. Set it to a Docker Hub personal access token with Read & Write access in Settings > Environments > main > Environment secrets."
  missing=1
fi
if (( missing )); then
  echo "::error::The main environment overrides repository secrets. Use Secrets, not Variables. Start a new run after saving, or select ghcr to skip Docker Hub."
  exit 1
fi
