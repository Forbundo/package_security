#!/usr/bin/env bash
# Regression: PR head branch deleted before dependency comparison.
# Proves materialize-pr-commits.sh does not rely on the consumer feature branch ref.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MATERIALIZE="${MATERIALIZE:-$SCRIPT_DIR/../materialize-pr-commits.sh}"

if [[ ! -x "$MATERIALIZE" ]]; then
  echo "materialize script not found or not executable: $MATERIALIZE" >&2
  exit 2
fi

ROOT=$(mktemp -d)
trap 'rm -rf "$ROOT"' EXIT

bare="$ROOT/origin.git"
work="$ROOT/work"
clone="$ROOT/clone"

git init -q "$bare" --bare
git -C "$bare" symbolic-ref HEAD refs/heads/main

git clone -q "$bare" "$work"
git -C "$work" config user.email "pr-ref-selftest@example.com"
git -C "$work" config user.name "pr-ref-selftest"

echo base > "$work/README.md"
git -C "$work" add README.md
git -C "$work" commit -qm "base on main"
BASE_SHA="$(git -C "$work" rev-parse HEAD)"
git -C "$work" push -q origin main

git -C "$work" checkout -q -b feature
echo feature > "$work/change.txt"
git -C "$work" add change.txt
git -C "$work" commit -qm "feature commit"
HEAD_SHA="$(git -C "$work" rev-parse HEAD)"
git -C "$work" push -q origin feature

# GitHub keeps refs/pull/<n>/head after the head branch is deleted.
git -C "$bare" update-ref "refs/pull/1/head" "$HEAD_SHA"

# Squash-style main: merged content without retaining feature tip on main.
git -C "$work" checkout -q main
echo feature > "$work/change.txt"
git -C "$work" add change.txt
git -C "$work" commit -qm "squash merge PR #1"
git -C "$work" push -q origin main

git -C "$bare" update-ref -d refs/heads/feature

# Clone like checkout with branch/tag refs only (no pull/*, no feature branch).
git init -q "$clone"
git -C "$clone" remote add origin "$bare"
git -C "$clone" fetch -q origin main:refs/remotes/origin/main
git -C "$clone" checkout -q -b main --track origin/main

if git -C "$clone" rev-parse --verify --end-of-options "${HEAD_SHA}^{commit}" >/dev/null 2>&1; then
  echo "FAIL: head commit should not be reachable before materialize" >&2
  exit 1
fi

if ! git -C "$clone" checkout --force "$HEAD_SHA" >/dev/null 2>&1; then
  :
else
  echo "FAIL: ordinary checkout of head SHA should fail before materialize" >&2
  exit 1
fi

(
  cd "$clone"
  export GITHUB_ACTIONS=true
  export GITHUB_TOKEN='selftest-not-a-real-token'
  export GITHUB_REPOSITORY='example/repo'
  export FORBUNDO_MATERIALIZE_REMOTE_OVERRIDE="$bare"
  bash "$MATERIALIZE" 1 "$BASE_SHA" "$HEAD_SHA"
)

git -C "$clone" rev-parse --verify --end-of-options "${HEAD_SHA}^{commit}" >/dev/null
git -C "$clone" checkout --force "$HEAD_SHA"
git -C "$clone" checkout --force "$BASE_SHA"

if git -C "$clone" config --local --list 2>/dev/null | grep -Eiq '(http\.extraheader|credential\.|insteadof|x-access-token)'; then
  echo "FAIL: persistent git auth config after materialize" >&2
  exit 1
fi

echo "PASS PR head branch deleted before dependency comparison"
