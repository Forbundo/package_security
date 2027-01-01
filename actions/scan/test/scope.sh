#!/usr/bin/env bash
# Which commits the secret scan searches for each kind of event.
set -euo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/secret-scope.sh"
ROOT=$(mktemp -d)
trap 'rm -rf "$ROOT"' EXIT
ZERO=0000000000000000000000000000000000000000

repo="$ROOT/repo"
git init -q "$repo"
git -C "$repo" config user.email "scope-selftest@example.com"
git -C "$repo" config user.name "scope-selftest"
commit() {
  git -C "$repo" commit -q --allow-empty -m "$1"
  git -C "$repo" rev-parse HEAD
}
OLD=$(commit old)
MAIN=$(commit main)
git -C "$repo" update-ref refs/remotes/origin/main "$MAIN"
ONE=$(commit one)
TWO=$(commit two)

failed=0
# name, expected range, then the environment
expect() {
  local name="$1" want="$2" code=0 out
  shift 2
  out=$(cd "$repo" && env SHA="$TWO" DEFAULT_BRANCH=main REF=refs/heads/feature "$@" bash "$SCRIPT" 2>/dev/null) || code=$?
  if [[ "$code" -eq 0 && "$out" == "$want" ]]; then
    echo "PASS $name"
  else
    echo "FAIL $name (exit $code): got '$out', expected '$want'" >&2
    failed=1
  fi
}

expect "pull request" "$MAIN..$TWO" EVENT_NAME=pull_request PR_BASE="$MAIN" PR_HEAD="$TWO"
expect "push to an existing branch" "$ONE..$TWO" EVENT_NAME=push BEFORE="$ONE"
expect "push to the default branch" "$OLD..$TWO" EVENT_NAME=push BEFORE="$OLD" REF=refs/heads/main
expect "new branch" "$MAIN..$TWO" EVENT_NAME=push BEFORE="$ZERO"
expect "force push, old commit is gone" "$MAIN..$TWO" EVENT_NAME=push BEFORE=1111111111111111111111111111111111111111
expect "first push to the default branch" "" EVENT_NAME=push BEFORE="$ZERO" REF=refs/heads/main
expect "default branch was not fetched" "" EVENT_NAME=push BEFORE="$ZERO" DEFAULT_BRANCH=other
expect "default branch is unknown" "" EVENT_NAME=push BEFORE="$ZERO" DEFAULT_BRANCH=
expect "new tag" "" EVENT_NAME=push BEFORE="$ZERO" REF=refs/tags/v1
expect "started by hand" "" EVENT_NAME=workflow_dispatch
exit "$failed"
