#!/usr/bin/env bash
# Prints the git range Gitleaks should search, or nothing for the whole history.
# What is being searched is explained on stderr.
#
# A new branch has no "before" commit. Searching everything there would let an
# old secret stop every new branch, so only commits that are not already on the
# default branch are searched. When that cannot be worked out, search it all.
set -euo pipefail

has_commit() { git rev-parse --verify --quiet --end-of-options "$1^{commit}" >/dev/null; }

if [[ "${EVENT_NAME}" == "pull_request" ]]; then
  range="${PR_BASE}..${PR_HEAD}"
  echo "Scope: PR commits ${range}" >&2
elif [[ "${EVENT_NAME}" == "push" && -n "${BEFORE:-}" ]] && has_commit "${BEFORE}"; then
  range="${BEFORE}..${SHA}"
  echo "Scope: push commits ${range}" >&2
elif [[ "${EVENT_NAME}" == "push" && -n "${DEFAULT_BRANCH:-}" && "${REF:-}" == refs/heads/* \
  && "${REF}" != "refs/heads/${DEFAULT_BRANCH}" ]] && has_commit "refs/remotes/origin/${DEFAULT_BRANCH}"; then
  # Resolved to a commit, so an unusual branch name cannot become an argument.
  range="$(git rev-parse --verify "refs/remotes/origin/${DEFAULT_BRANCH}^{commit}")..${SHA}"
  echo "Scope: commits that are not on ${DEFAULT_BRANCH} ${range}" >&2
else
  range=""
  echo "Scope: full git history (${EVENT_NAME})" >&2
fi
echo "${range}"
