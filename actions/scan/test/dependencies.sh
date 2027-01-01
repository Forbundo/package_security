#!/usr/bin/env bash
# Dependency-scan fixture selftest (A–F).
# Uses ONLY throwaway lockfile fixtures under $TMPDIR — does not modify repo deps.
set -euo pipefail

OSV_BIN="${OSV_BIN:-osv-scanner}"
COMPARE="${COMPARE:-}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [[ -z "$COMPARE" ]]; then
  COMPARE="$SCRIPT_DIR/../compare.py"
fi

if ! command -v "$OSV_BIN" >/dev/null 2>&1 && [[ ! -x "$OSV_BIN" ]]; then
  echo "osv-scanner not found (set OSV_BIN)" >&2
  exit 2
fi
if [[ ! -f "$COMPARE" ]]; then
  echo "compare.py not found at $COMPARE" >&2
  exit 2
fi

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

# Minimal npm lockfile v3 (no npm install required).
# Filename MUST be package-lock.json — OSV picks extractor by basename.
write_lock() {
  local dir="$1" name="$2" version="$3"
  mkdir -p "$dir"
  cat > "$dir/package-lock.json" <<EOF
{
  "name": "osv-selftest-fixture",
  "version": "1.0.0",
  "lockfileVersion": 3,
  "requires": true,
  "packages": {
    "": {
      "name": "osv-selftest-fixture",
      "version": "1.0.0",
      "dependencies": {
        "${name}": "${version}"
      }
    },
    "node_modules/${name}": {
      "version": "${version}",
      "resolved": "https://registry.npmjs.org/${name}/-/${name}-${version}.tgz",
      "integrity": "sha512-selftest-placeholder"
    }
  },
  "dependencies": {
    "${name}": {
      "version": "${version}",
      "resolved": "https://registry.npmjs.org/${name}/-/${name}-${version}.tgz",
      "integrity": "sha512-selftest-placeholder"
    }
  }
}
EOF
}

scan_lock() {
  local lock="$1" out="$2"
  # Lockfile-only plugins; no package-manager execution; no SBOM/image.
  "$OSV_BIN" scan source \
    --experimental-no-default-plugins \
    --experimental-plugins=lockfile \
    --no-resolve \
    -L "$lock" \
    --format=json \
    --verbosity=error \
    --output-file="$out" \
    >/dev/null 2>&1
}

ROOT=$(mktemp -d)
trap 'rm -rf "$ROOT"' EXIT

# Publicly known old vulnerable lodash; fully clean at 4.18.1 (as of OSV scan, Dec 2026;
# GHSA-f23m-r3pf-42rh was widened to 4.18.0).
VULN_PKG=lodash
VULN_VER=4.17.19
FIXED_VER=4.18.1
CLEAN_PKG=ms
CLEAN_VER=2.1.3

# A. clean lockfile → PASS
A="$ROOT/A"
write_lock "$A" "$CLEAN_PKG" "$CLEAN_VER"
set +e
scan_lock "$A/package-lock.json" "$A/out.json"
ec=$?
set -e
assert_exit "A clean lockfile PASS" 0 "$ec"

# B. known vulnerable package → FAIL
B="$ROOT/B"
write_lock "$B" "$VULN_PKG" "$VULN_VER"
set +e
scan_lock "$B/package-lock.json" "$B/out.json"
ec=$?
set -e
assert_exit "B vulnerable lockfile FAIL" 1 "$ec"

# C. upgraded / fixed version → PASS
C="$ROOT/C"
write_lock "$C" "$VULN_PKG" "$FIXED_VER"
set +e
scan_lock "$C/package-lock.json" "$C/out.json"
ec=$?
set -e
assert_exit "C fixed lockfile PASS" 0 "$ec"

# D. base clean → head vulnerable → NEW (compare exit 1)
D="$ROOT/D"
write_lock "$D/base" "$CLEAN_PKG" "$CLEAN_VER"
write_lock "$D/head" "$VULN_PKG" "$VULN_VER"
scan_lock "$D/base/package-lock.json" "$D/base.json" || true
scan_lock "$D/head/package-lock.json" "$D/head.json" || true
set +e
python3 "$COMPARE" "$D/base.json" "$D/head.json" >/dev/null
ec=$?
set -e
assert_exit "D base clean / head vuln → NEW" 1 "$ec"

# E. base vulnerable → head same vulnerable → EXISTING (compare exit 0)
E="$ROOT/E"
write_lock "$E/base" "$VULN_PKG" "$VULN_VER"
write_lock "$E/head" "$VULN_PKG" "$VULN_VER"
scan_lock "$E/base/package-lock.json" "$E/base.json" || true
scan_lock "$E/head/package-lock.json" "$E/head.json" || true
set +e
python3 "$COMPARE" "$E/base.json" "$E/head.json" >/dev/null
ec=$?
set -e
assert_exit "E base vuln / head same → EXISTING" 0 "$ec"

# F. base vulnerable → head fixed → REMOVED (compare exit 0)
F="$ROOT/F"
write_lock "$F/base" "$VULN_PKG" "$VULN_VER"
write_lock "$F/head" "$VULN_PKG" "$FIXED_VER"
scan_lock "$F/base/package-lock.json" "$F/base.json" || true
scan_lock "$F/head/package-lock.json" "$F/head.json" || true
set +e
python3 "$COMPARE" "$F/base.json" "$F/head.json" >/dev/null
ec=$?
set -e
assert_exit "F base vuln / head fixed → REMOVED" 0 "$ec"

echo "---"
echo "selftest summary: pass=$pass fail=$fail"
if [[ "$fail" -ne 0 ]]; then
  exit 1
fi
