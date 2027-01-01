#!/usr/bin/env bash
# Secret-scan fixture selftest (A–E).
# Uses ONLY synthetic, non-real credentials in throwaway git repos under $TMPDIR.
# Never writes detectable secrets into this working tree.
set -euo pipefail

GITLEAKS_BIN="${GITLEAKS_BIN:-gitleaks}"
if ! command -v "$GITLEAKS_BIN" >/dev/null 2>&1 && [[ -x "$GITLEAKS_BIN" ]]; then
  :
elif ! command -v "$GITLEAKS_BIN" >/dev/null 2>&1; then
  echo "gitleaks not found on PATH (set GITLEAKS_BIN)" >&2
  exit 2
fi

# Synthetic Slack bot token shape — detectable by default rules, not a real credential.
# Assembled at runtime so this script file itself does not match gitleaks rules.
SYNTHETIC_SLACK="$(printf '%s-%s-%s-%s' xoxb 123456789012 1234567890123 AbCdEfGhIjKlMnOpQrStUvWx)"

pass=0
fail=0

assert_exit() {
  local name="$1" expected="$2" actual="$3"
  if [[ "$actual" -eq "$expected" ]]; then
    echo "PASS $name (exit=$actual)"
    pass=$((pass + 1))
  else
    echo "FAIL $name (expected exit=$expected got=$actual)" >&2
    fail=$((fail + 1))
  fi
}

init_repo() {
  local dir="$1"
  mkdir -p "$dir"
  git -C "$dir" init -q
  git -C "$dir" config user.email "secret-scan-selftest@example.com"
  git -C "$dir" config user.name "secret-scan-selftest"
}

# A. normal/clean repo → PASS
A=$(mktemp -d)
init_repo "$A"
echo "clean" > "$A/ok.txt"
git -C "$A" add ok.txt
git -C "$A" commit -qm "clean"
set +e
"$GITLEAKS_BIN" git "$A" --no-banner --redact --exit-code 1 >/dev/null 2>&1
ec=$?
set -e
assert_exit "A clean repo PASS" 0 "$ec"

# B. synthetic fake-but-detectable secret → FAIL
B=$(mktemp -d)
init_repo "$B"
printf 'SLACK_BOT_TOKEN=%s\n' "$SYNTHETIC_SLACK" > "$B/leak.txt"
git -C "$B" add leak.txt
git -C "$B" commit -qm "synthetic leak"
set +e
"$GITLEAKS_BIN" git "$B" --no-banner --redact --exit-code 1 >/dev/null 2>&1
ec=$?
set -e
assert_exit "B synthetic secret FAIL" 1 "$ec"

# C. secret only in history → FAIL on git scope, PASS on dir/tree
C=$(mktemp -d)
init_repo "$C"
echo "clean" > "$C/ok.txt"
git -C "$C" add ok.txt
git -C "$C" commit -qm "base"
printf 'SLACK_BOT_TOKEN=%s\n' "$SYNTHETIC_SLACK" > "$C/leak.txt"
git -C "$C" add leak.txt
git -C "$C" commit -qm "hist leak"
git -C "$C" rm -q leak.txt
git -C "$C" commit -qm "remove leak"
set +e
"$GITLEAKS_BIN" dir "$C" --no-banner --redact --exit-code 1 >/dev/null 2>&1
tree_ec=$?
"$GITLEAKS_BIN" git "$C" --no-banner --redact --exit-code 1 >/dev/null 2>&1
hist_ec=$?
set -e
assert_exit "C history-only: tree PASS" 0 "$tree_ec"
assert_exit "C history-only: git FAIL" 1 "$hist_ec"

# D. allowlisted exact fixture path → PASS
D=$(mktemp -d)
init_repo "$D"
mkdir -p "$D/fixtures"
printf 'SLACK_BOT_TOKEN=%s\n' "$SYNTHETIC_SLACK" > "$D/fixtures/secret-scan-allowlisted.txt"
cat > "$D/.gitleaks.toml" <<'EOF'
title = "secret-scan selftest allowlist"

[allowlist]
description = "exact synthetic fixture path only"
paths = [
  '''^fixtures/secret-scan-allowlisted\.txt$''',
]
EOF
git -C "$D" add .
git -C "$D" commit -qm "allowlisted fixture"
set +e
"$GITLEAKS_BIN" git "$D" --no-banner --redact --exit-code 1 >/dev/null 2>&1
ec=$?
set -e
assert_exit "D allowlisted exact path PASS" 0 "$ec"

# E. logs redact secret values when --redact is set
E=$(mktemp -d)
init_repo "$E"
printf 'SLACK_BOT_TOKEN=%s\n' "$SYNTHETIC_SLACK" > "$E/leak.txt"
git -C "$E" add leak.txt
git -C "$E" commit -qm "redaction probe"
set +e
out_plain=$("$GITLEAKS_BIN" git "$E" --no-banner --verbose --exit-code 1 2>&1)
out_redact=$("$GITLEAKS_BIN" git "$E" --no-banner --verbose --redact --exit-code 1 2>&1)
set -e
if [[ "$out_plain" == *"$SYNTHETIC_SLACK"* ]]; then
  echo "PASS E plain verbose can include secret (expected; proves why --redact is mandatory)"
  pass=$((pass + 1))
else
  echo "FAIL E expected plain verbose to include synthetic secret" >&2
  fail=$((fail + 1))
fi
if [[ "$out_redact" == *"$SYNTHETIC_SLACK"* ]]; then
  echo "FAIL E --redact still leaked synthetic secret into output" >&2
  fail=$((fail + 1))
else
  echo "PASS E --redact hides secret value"
  pass=$((pass + 1))
fi

echo "---"
echo "selftest summary: pass=$pass fail=$fail"
if [[ "$fail" -ne 0 ]]; then
  exit 1
fi
