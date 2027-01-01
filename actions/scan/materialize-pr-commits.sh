#!/usr/bin/env bash
# Materialize pull_request base/head SHAs in the current clone.
#
# Used by actions/scan before Gitleaks log-opts and OSV base/head checkouts.
# GitHub may delete the PR head branch while the workflow is still queued; squash merges
# also leave head.sha off main. fetch-depth: 0 only fetches branch/tag refs, so the
# PR tip can remain missing until we explicitly fetch refs/pull/<n>/head.
#
# Auth (Actions only): one-shot git -c http.extraHeader=… fetch; nothing written to
# .git/config. FORBUNDO_MATERIALIZE_REMOTE_OVERRIDE is for selftests only.
set -euo pipefail

usage() {
  echo "Usage: $0 <pr_number> <base_sha> <head_sha>" >&2
}

assert_git_auth_not_persisted() {
  local cfg
  cfg="$(git config --local --list 2>/dev/null || true)"
  if grep -Eiq '(http\.extraheader|credential\.|insteadof|x-access-token)' <<<"$cfg"; then
    echo "ERROR: git auth configuration persisted after materialize" >&2
    exit 1
  fi
  if git config --local --get-regexp '^url\.' >/dev/null 2>&1; then
    echo "ERROR: git url rewrite persisted after materialize" >&2
    exit 1
  fi
}

if [[ $# -ne 3 ]]; then
  usage
  exit 2
fi

PR_NUMBER="$1"
PR_BASE="$2"
PR_HEAD="$3"

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "ERROR: not inside a git work tree" >&2
  exit 2
fi

fetch_specs=(
  "pull/${PR_NUMBER}/head:refs/forbundo/security/pr-head"
  "+${PR_BASE}:refs/forbundo/security/pr-base"
  "+${PR_HEAD}:refs/forbundo/security/pr-head-by-sha"
)

if [[ -n "${GITHUB_ACTIONS:-}" && -n "${GITHUB_TOKEN:-}" && -n "${GITHUB_REPOSITORY:-}" ]]; then
  if [[ -n "${FORBUNDO_MATERIALIZE_REMOTE_OVERRIDE:-}" ]]; then
    remote_url="${FORBUNDO_MATERIALIZE_REMOTE_OVERRIDE}"
  else
    remote_url="https://github.com/${GITHUB_REPOSITORY}.git"
  fi
  auth_basic="$(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 | tr -d '\n')"
  git -c "http.extraHeader=AUTHORIZATION: basic ${auth_basic}" \
    fetch --no-tags --prune --no-recurse-submodules \
    "$remote_url" "${fetch_specs[@]}"
  unset auth_basic
else
  git fetch --no-tags --prune --no-recurse-submodules origin "${fetch_specs[@]}"
fi

assert_git_auth_not_persisted

git rev-parse --verify --end-of-options "${PR_BASE}^{commit}" >/dev/null
git rev-parse --verify --end-of-options "${PR_HEAD}^{commit}" >/dev/null

echo "Materialized PR #${PR_NUMBER} comparison commits (base=${PR_BASE}, head=${PR_HEAD})"
