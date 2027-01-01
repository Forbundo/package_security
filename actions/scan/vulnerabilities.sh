#!/usr/bin/env bash
# Scan lockfiles with osv-scanner. Lockfiles are read as data; no package code runs.
#
# Pull request: only vulnerabilities the change adds. Otherwise: all of them.
# POLICY=warn reports them and passes; POLICY=fail stops. A scan that could not
# run always fails: "no problems" must never mean "we could not check".
set -euo pipefail

: "${POLICY:?}" "${EVENT_NAME:?}" "${OSV_BIN:?}" "${OUT_DIR:?}"
COMPARE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/compare.py"

if [[ "$POLICY" != "warn" && "$POLICY" != "fail" ]]; then
  echo "::error::known-vulnerabilities must be warn or fail, not '${POLICY}'"
  exit 1
fi

# Exit 0 = clean, 1 = vulnerabilities found, anything else = could not scan.
osv() {
  local code=0
  "$OSV_BIN" scan source \
    --experimental-no-default-plugins \
    --experimental-plugins=lockfile \
    --no-resolve \
    --recursive \
    --verbosity=warn \
    "$@" . || code=$?
  if [[ "$code" -gt 1 ]]; then
    echo "::error::osv-scanner failed with exit ${code}"
    exit "$code"
  fi
  return "$code"
}

snapshot() {
  git checkout --quiet --force "$1"
  rm -f "$2"
  osv --format=json --output-file="$2" || true
  if [[ ! -f "$2" ]]; then
    echo '{"results":[]}' > "$2"
  fi
}

found=0
if [[ "$EVENT_NAME" == "pull_request" ]]; then
  snapshot "$PR_BASE" "${OUT_DIR}/osv-base.json"
  snapshot "$PR_HEAD" "${OUT_DIR}/osv-head.json"
  python3 "$COMPARE" "${OUT_DIR}/osv-base.json" "${OUT_DIR}/osv-head.json" || found=$?
  if [[ "$found" -gt 1 ]]; then
    echo "::error::could not compare the two scans"
    exit "$found"
  fi
else
  osv --format=table || found=$?
fi

if [[ "$found" -eq 0 ]]; then
  exit 0
fi
if [[ "$POLICY" == "fail" ]]; then
  echo "::error::Packages with known vulnerabilities were found. See the list above."
  exit 1
fi
echo "::warning::Packages with known vulnerabilities were found. See the log for the list."
