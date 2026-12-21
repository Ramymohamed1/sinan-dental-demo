#!/usr/bin/env bash
# Fails if anything that looks like a live credential is committed.
#
# Usage: scripts/secret-scan.sh [root]      (default: the repository root)
# The root argument exists so the test suite can point the scanner at a fixture tree and
# prove it still catches a real-looking secret.
set -u
root=${1:-"$(cd "$(dirname "$0")/.." && pwd)"}
cd "$root" || exit 2

patterns=(
  'sk-[A-Za-z0-9]{16,}'
  'gh[pousr]_[A-Za-z0-9]{20,}'
  'AKIA[0-9A-Z]{16}'
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'
  'xox[baprs]-[A-Za-z0-9-]{10,}'
  '(password|passwd|secret|api[_-]?key)[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"']{12,}["'"'"']'
  '[A-Z][A-Z0-9_]*(PASSWORD|SECRET|TOKEN|APIKEY|API_KEY)[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"']{8,}["'"'"']'
)

# The allowlist. Each entry is `path|literal|why`, and it covers exactly one line: the
# file at that path, containing that literal. There is no global exclude list any more -
# the old one suppressed any line anywhere in the tree that happened to contain one of
# these words, which is how a real secret could have hidden behind them.
#
# The entries, all in the test harness:
#   1. test/helpers.js      demo-pass-1234  - the password the harness gives the seeded demo
#      staff account in a throwaway database under a temp directory. The seed prints a
#      generated password when DEMO_STAFF_PASSWORD is unset, so this is not a default in
#      src/ and it opens nothing outside the test process.
#   2. test/staff.test.js   demo-pass-1234  - the default argument of the test login helper.
#      Same account, same throwaway database.
#   3. test/helpers.js      test-webhook-secret-0123456789 - the HMAC key the tests use to
#      sign provider callbacks against their own temporary database. It is fixed so the
#      config module can be loaded once with a stable secret; it signs nothing real.
allowlist=(
  'test/helpers.js|demo-pass-1234|demo staff password for the isolated test database'
  'test/staff.test.js|demo-pass-1234|default password in the test login helper'
  'test/helpers.js|test-webhook-secret-0123456789|HMAC key for the isolated test database'
)

allow_reason() {
  local file=$1 line=$2 entry path literal why
  for entry in "${allowlist[@]}"; do
    path=${entry%%|*}
    why=${entry##*|}
    literal=${entry#*|}
    literal=${literal%|*}
    if [[ "$line" != *"$literal"* ]]; then continue; fi
    # An empty path means a history line: `git log -p` does not carry a usable path, so a
    # history hit is allowlisted on the literal alone.
    if [ -z "$file" ] || [ "$file" = "$path" ]; then
      printf '%s\n' "$why"
      return 0
    fi
  done
  return 1
}

fail=0
for p in "${patterns[@]}"; do
  while IFS= read -r hit; do
    [ -n "$hit" ] || continue
    file=${hit%%:*}
    file=${file#./}
    reason=$(allow_reason "$file" "$hit") && {
      printf 'allowlisted: %s (%s)\n' "$file" "$reason"
      continue
    }
    printf 'POSSIBLE SECRET in working tree (pattern: %s)\n  %s\n' "$p" "$hit"
    fail=1
  done < <(grep -rInE -e "$p" \
             --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=data \
             --exclude=package-lock.json --exclude='.env' --exclude='*.png' --exclude='*.jpg' \
             . 2>/dev/null | head -50)

  if git rev-parse --git-dir >/dev/null 2>&1; then
    while IFS= read -r hit; do
      [ -n "$hit" ] || continue
      reason=$(allow_reason "" "$hit") && continue
      printf 'POSSIBLE SECRET in git history (pattern: %s)\n  %s\n' "$p" "$hit"
      fail=1
    done < <(git log -p --all -- . ':!package-lock.json' 2>/dev/null | grep -nE -e "$p" | head -20)
  fi
done

if [ "$fail" -ne 0 ]; then
  echo "secret scan: FAILED"
  exit 1
fi
echo "secret scan: clean"
