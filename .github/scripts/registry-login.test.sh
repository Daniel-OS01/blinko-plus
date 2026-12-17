#!/usr/bin/env bash
set -euo pipefail

check=.github/actions/registry-login/check.sh
TARGET=ghcr HUB_USER='' HUB_TOKEN='' bash "$check"
for registry in both dockerhub; do
  TARGET="$registry" HUB_USER=sample-id HUB_TOKEN=sample-token bash "$check"
done

expect_error() {
  local output
  if output=$(TARGET="$1" HUB_USER="$2" HUB_TOKEN="$3" bash "$check" 2>&1); then
    echo "Expected registry validation to fail for $1"
    exit 1
  fi
  [[ "$output" == *"$4"* && "$output" != *sample-id* && "$output" != *sample-token* ]]
}

expect_error dockerhub '' sample-token DOCKER_USERNAME
expect_error both sample-id '   ' DOCKER_PASSWORD
expect_error dockerhub '' '' DOCKER_USERNAME
expect_error dockerhub '' '' DOCKER_PASSWORD
expect_error unknown sample-id sample-token 'Choose dockerhub'
