#!/usr/bin/env bash
# Tests for .githooks/pre-push — the REAL hook, not a copy of its logic.
#
# The three commands it runs are injectable (`ZONNA_TSC_CMD`, `ZONNA_RECORDS_CMD`, `ZONNA_TEST_CMD`)
# for the same reason `verify-cap-config.mjs` takes `CAP_CONFIG_PATH`: otherwise every case here costs
# four and a half minutes and the suite that proves the guard becomes the reason nobody runs it.
#
# 🔴 `run()` INJECTS ALL THREE BY DEFAULT, and that is not tidiness. Adding the records arm without
# this made the seven existing cases invoke the REAL `backlog:verify` — about 90 seconds each — and the
# suite timed out before reporting. A case that does not pin a command it does not care about is a case
# that runs the real thing.
#
# ⚠️ Case 6 exists because "an allow-by-default arm is not a check" — a hook that silently never
# invokes its runner passes every other case in this file. Cases 10 and 11 are its twins for the
# records arm.

set -uo pipefail
HOOK="$(cd "$(dirname "$0")" && pwd)/pre-push"
pass=0; fail=0
SENTINEL="$(mktemp -u)"

run() { # run <desc> <expected-exit> <env...>  — the three commands default to `true`; a case overrides what it tests
  local desc="$1" want="$2"; shift 2
  local out; out=$(env ZONNA_TSC_CMD=true ZONNA_RECORDS_CMD=true ZONNA_TEST_CMD=true "$@" bash "$HOOK" 2>&1); local got=$?
  if [ "$got" = "$want" ]; then pass=$((pass+1)); printf '  ok   %s\n' "$desc"
  else fail=$((fail+1)); printf '  FAIL %s (exit %s, wanted %s)\n%s\n' "$desc" "$got" "$want" "$out"; fi
  LAST_OUT="$out"
}

echo "pre-push hook — 12 cases"

# 1. tsc fails -> blocked
run "tsc red blocks the push" 1 ZONNA_TSC_CMD="echo 'foo.ts(1,1): error TS2322: nope'" ZONNA_TEST_CMD="true"
case "$LAST_OUT" in *"TypeScript errors detected"*) ;; *) echo "  FAIL case 1 did not name tsc"; fail=$((fail+1));; esac

# 2. tsc red must SHORT-CIRCUIT: the suite never runs
rm -f "$SENTINEL"
run "tsc red does not spend three minutes on the suite" 1 ZONNA_TSC_CMD="echo 'a.ts(1,1): error TS1 x'" ZONNA_TEST_CMD="touch $SENTINEL"
if [ -e "$SENTINEL" ]; then echo "  FAIL the suite ran after tsc had already failed"; fail=$((fail+1)); else pass=$((pass+1)); echo "  ok   the suite was not reached"; fi

# 3. suite red -> blocked
run "a red suite blocks the push" 1 ZONNA_TSC_CMD="true" ZONNA_TEST_CMD="false"
case "$LAST_OUT" in *"THE TEST SUITE IS RED"*) ;; *) echo "  FAIL case 3 did not name the suite"; fail=$((fail+1));; esac

# 4. both green -> allowed
run "both green allows the push" 0 ZONNA_TSC_CMD="true" ZONNA_TEST_CMD="true"

# 5. the override skips the SUITE and says so, loudly
run "ZONNA_SKIP_SUITE=1 allows a red suite" 0 ZONNA_SKIP_SUITE=1 ZONNA_TSC_CMD="true" ZONNA_TEST_CMD="false"
case "$LAST_OUT" in *"FULL SUITE SKIPPED"*) ;; *) echo "  FAIL the override was silent"; fail=$((fail+1));; esac

# 6. the override must NOT skip tsc — a hatch that disables everything is `--no-verify`, which exists
run "ZONNA_SKIP_SUITE=1 still blocks on tsc" 1 ZONNA_SKIP_SUITE=1 ZONNA_TSC_CMD="echo 'a.ts(1,1): error TS1 x'" ZONNA_TEST_CMD="true"

# ── the records arm (2026-11-30): six consecutive bricks shipped a dead contract path, and CI was the
#    only thing that caught it — five minutes after each push.

# 8. records red -> blocked, and it NAMES the arm
# 🔴 VIA A SCRATCH SCRIPT, AND THE REASON IS THE INJECTION CONTRACT. The hook expands `$RECORDS`
# UNQUOTED, so the shell word-splits it and does NOT re-parse quotes or `;`. My first version injected
# `"echo '...'; exit 1"` and the `exit 1` was passed to `echo` as two more words — the command exited 0
# and the case reported a green push for a red arm. Every injectable command must be a plain
# space-separated word list; anything with quoting or an operator goes in a file.
FAKE_RECORDS="$(mktemp)"; chmod +x "$FAKE_RECORDS"
printf '#!/bin/sh\necho "  x engine.md cites verifier/verifyPlan.ts"\nexit 1\n' > "$FAKE_RECORDS"
run "red record checks block the push" 1 ZONNA_RECORDS_CMD="$FAKE_RECORDS"
case "$LAST_OUT" in *"THE RECORD CHECKS FAILED"*) pass=$((pass+1)); echo "  ok   it named the records arm";; *) echo "  FAIL case 8 did not name the records arm"; fail=$((fail+1));; esac

# 9. and it PRINTS the output, or the push is blocked with no reason given — an exit code is not a reason
case "$LAST_OUT" in *"cites verifier/verifyPlan.ts"*) pass=$((pass+1)); echo "  ok   it printed what failed";; *) echo "  FAIL the hook blocked without printing why"; fail=$((fail+1));; esac

# 10. records red must SHORT-CIRCUIT: the three-minute suite never runs
rm -f "$SENTINEL"
run "red records does not spend three minutes on the suite" 1 ZONNA_RECORDS_CMD="false" ZONNA_TEST_CMD="touch $SENTINEL"
if [ -e "$SENTINEL" ]; then echo "  FAIL the suite ran after the records arm had already failed"; fail=$((fail+1)); else pass=$((pass+1)); echo "  ok   the suite was not reached"; fi

# 11. the records command is ACTUALLY INVOKED — an allow-by-default arm is not a check
rm -f "$SENTINEL"
run "the records command really runs on the happy path" 0 ZONNA_RECORDS_CMD="touch $SENTINEL"
if [ -e "$SENTINEL" ]; then pass=$((pass+1)); echo "  ok   the records command was invoked"; else echo "  FAIL the hook never invoked backlog:verify"; fail=$((fail+1)); fi
rm -f "$SENTINEL"

# 12. its own named override skips it, says so, and does NOT skip tsc or the suite
rm -f "$SENTINEL"
run "ZONNA_SKIP_RECORDS=1 allows red records but still runs the suite" 0 ZONNA_SKIP_RECORDS=1 ZONNA_RECORDS_CMD="false" ZONNA_TEST_CMD="touch $SENTINEL"
case "$LAST_OUT" in *"RECORD CHECKS SKIPPED"*) ;; *) echo "  FAIL the records override was silent"; fail=$((fail+1));; esac
if [ -e "$SENTINEL" ]; then pass=$((pass+1)); echo "  ok   the suite still ran"; else echo "  FAIL the records override also skipped the suite"; fail=$((fail+1)); fi
rm -f "$SENTINEL"

rm -f "$FAKE_RECORDS"

# 7. the runner is ACTUALLY INVOKED on the happy path
rm -f "$SENTINEL"
run "the suite really runs when both are green" 0 ZONNA_TSC_CMD="true" ZONNA_TEST_CMD="touch $SENTINEL"
if [ -e "$SENTINEL" ]; then pass=$((pass+1)); echo "  ok   the runner was invoked"; else echo "  FAIL the hook never invoked the suite"; fail=$((fail+1)); fi
rm -f "$SENTINEL"

echo ""
echo "  $pass passed, $fail failed"
[ "$fail" = 0 ] || exit 1
