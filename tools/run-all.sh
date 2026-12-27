#!/bin/bash
# Every test, judged by its exit code.
#
# This used to be a grep over the output for "FAIL", and a grep cannot see a
# test that dies before it prints one: update-button had been crashing on a
# navigation timeout through several "all green" runs, because the traceback
# says "TimeoutError" and never says "FAIL". A suite that reports a crash as
# a pass is worse than no suite.
#
# Exit code, then. Each test already ends with process.exit(bad ? 1 : 0), and
# a crash exits non-zero by itself.
cd "$(dirname "$0")/.." || exit 1
pass=0; fail=0; failed=()
for f in tools/*.mjs; do
  t=$(basename "$f" .mjs)
  # browser is a helper, release is a check run by hand at release time, and
  # make-* writes a fixture rather than testing one.
  case "$t" in browser|release|make-*) continue;; esac
  if out=$(node "$f" 2>&1); then
    pass=$((pass+1))
  else
    fail=$((fail+1)); failed+=("$t")
    echo "### $t"
    printf '%s\n' "$out" | grep -E "^FAIL|Error|error:" | head -4
  fi
done
echo "---"
echo "passed $pass, failed $fail"
[ $fail -gt 0 ] && echo "failed: ${failed[*]}"
echo ALLDONE
