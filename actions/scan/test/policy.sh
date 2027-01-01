#!/usr/bin/env bash
# What the scan does with a result. Uses a stand-in for osv-scanner that reports
# a vulnerability when the lockfile contains VULN, so it runs anywhere.
set -euo pipefail

SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/vulnerabilities.sh"
ROOT=$(mktemp -d)
trap 'rm -rf "$ROOT"' EXIT

cat > "$ROOT/osv" <<'STUB'
#!/usr/bin/env bash
[[ -n "${BROKEN:-}" ]] && exit 127
for arg in "$@"; do [[ "$arg" == --output-file=* ]] && out="${arg#*=}"; done
if grep -q VULN package-lock.json; then
  [[ -n "${out:-}" ]] && echo '{"results":[{"packages":[{"package":{"name":"x","version":"1","ecosystem":"npm"},"vulnerabilities":[{"id":"V-1"}]}]}]}' > "$out"
  exit 1
fi
STUB
chmod +x "$ROOT/osv"

repo="$ROOT/repo"
git init -q "$repo"
git -C "$repo" config user.email "policy-selftest@example.com"
git -C "$repo" config user.name "policy-selftest"
commit() {
  echo "$1" > "$repo/package-lock.json"
  git -C "$repo" add .
  git -C "$repo" commit -qm "$1" --allow-empty
  git -C "$repo" rev-parse HEAD
}
CLEAN=$(commit clean)
VULN=$(commit VULN)
SAME=$(commit "VULN again")

failed=0
# name, expected exit, expected text, then the environment
expect() {
  local name="$1" want="$2" text="$3" code=0 out
  shift 3
  out=$(cd "$repo" && env OSV_BIN="$ROOT/osv" OUT_DIR="$ROOT" "$@" bash "$SCRIPT" 2>&1) || code=$?
  if [[ "$code" -eq "$want" && "$out" == *"$text"* ]]; then
    echo "PASS $name"
  else
    echo "FAIL $name (exit $code, expected $want): $out" >&2
    failed=1
  fi
}

git -C "$repo" checkout -q "$CLEAN"
expect "push, clean" 0 "" POLICY=warn EVENT_NAME=push
git -C "$repo" checkout -q "$VULN"
expect "push, vulnerable, warn" 0 "::warning::" POLICY=warn EVENT_NAME=push
expect "push, vulnerable, fail" 1 "::error::" POLICY=fail EVENT_NAME=push
expect "push, scanner broken" 127 "::error::" POLICY=warn EVENT_NAME=push BROKEN=1
expect "PR adds one, warn" 0 "::warning::" POLICY=warn EVENT_NAME=pull_request PR_BASE="$CLEAN" PR_HEAD="$VULN"
expect "PR adds one, fail" 1 "::error::" POLICY=fail EVENT_NAME=pull_request PR_BASE="$CLEAN" PR_HEAD="$VULN"
expect "PR keeps an old one" 0 "EXISTING: 1" POLICY=fail EVENT_NAME=pull_request PR_BASE="$VULN" PR_HEAD="$SAME"
expect "PR, scanner broken" 127 "::error::" POLICY=warn EVENT_NAME=pull_request PR_BASE="$CLEAN" PR_HEAD="$VULN" BROKEN=1
expect "unknown policy" 1 "must be warn or fail" POLICY=maybe EVENT_NAME=push
exit "$failed"
