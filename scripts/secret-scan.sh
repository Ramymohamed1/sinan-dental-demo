#!/usr/bin/env bash
# Fails if anything that looks like a live credential is committed.
set -u
cd "$(dirname "$0")/.."

patterns=(
  'sk-[A-Za-z0-9]{16,}'
  'gh[pousr]_[A-Za-z0-9]{20,}'
  'AKIA[0-9A-Z]{16}'
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'
  'xox[baprs]-[A-Za-z0-9-]{10,}'
  '(password|passwd|secret|api[_-]?key)[[:space:]]*[:=][[:space:]]*["'"'"'][^"'"'"']{12,}["'"'"']'
)
# demo-pass-1234 is the seeded demo staff password: it exists only so the test suite and
# the demo walkthrough can sign in to the fictional clinic. It is not a credential for
# anything real, and the seed prints a generated password when this is not set.
exclude='secret-scan\.sh|package-lock\.json|node_modules|\.env\.example|test/fixtures|demo-pass-1234|test-webhook-secret|demo-webhook-secret'

fail=0
for p in "${patterns[@]}"; do
  hits=$(grep -rInE -e "$p" --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=data --exclude='*.md' . 2>/dev/null | grep -vE "$exclude" || true)
  if [ -n "$hits" ]; then
    echo "POSSIBLE SECRET in working tree (pattern: $p)"
    echo "$hits" | head -20
    fail=1
  fi
  if git rev-parse --git-dir >/dev/null 2>&1; then
    hist=$(git log -p --all -- . ':!package-lock.json' ':!*.md' 2>/dev/null | grep -nE -e "$p" | grep -vE "$exclude" || true)
    if [ -n "$hist" ]; then
      echo "POSSIBLE SECRET in git history (pattern: $p)"
      echo "$hist" | head -20
      fail=1
    fi
  fi
done

if [ "$fail" -ne 0 ]; then
  echo "secret scan: FAILED"
  exit 1
fi
echo "secret scan: clean"
