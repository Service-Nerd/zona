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
  local out; out=$(env ZONNA_TSC_CMD=true ZONNA_RECORDS_CMD=true ZONNA_TEST_CMD=true ZONNA_REALITY_CMD=true ZONNA_PUSH_FILES="" "$@" bash "$HOOK" 2>&1 </dev/null); local got=$?
  if [ "$got" = "$want" ]; then pass=$((pass+1)); printf '  ok   %s\n' "$desc"
  else fail=$((fail+1)); printf '  FAIL %s (exit %s, wanted %s)\n%s\n' "$desc" "$got" "$want" "$out"; fi
  LAST_OUT="$out"
}

echo "pre-push hook — 29 checks"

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

# ── the data-reality arm (DATA-CONTRACT-RUNS-01, 2026-12-20): production run data against the run-record contract.
FAKE_REALITY="$(mktemp)"; ARGS_OUT="$(mktemp -u)"
printf '#!/usr/bin/env bash\necho "$@" > %s\nexit 0\n' "$ARGS_OUT" > "$FAKE_REALITY"; chmod +x "$FAKE_REALITY"

# 13. reality red -> blocked, and it NAMES the arm
run "a red data-reality check blocks the push" 1 ZONNA_REALITY_CMD="false"
case "$LAST_OUT" in *"DATA REALITY FAILED"*) ;; *) echo "  FAIL case 13 did not name the data-reality arm"; fail=$((fail+1));; esac

# 14. exit 2 (could not measure) also blocks: unverified is never a pass
FAKE2="$(mktemp)"; printf '#!/usr/bin/env bash\nexit 2\n' > "$FAKE2"; chmod +x "$FAKE2"
run "a data-reality check that cannot measure blocks the push" 1 ZONNA_REALITY_CMD="$FAKE2"
case "$LAST_OUT" in *"exit 2"*) ;; *) echo "  FAIL case 14 did not report exit 2"; fail=$((fail+1));; esac
rm -f "$FAKE2"

# 15. reality red short-circuits the three-minute suite
rm -f "$SENTINEL"
run "red data reality does not spend three minutes on the suite" 1 ZONNA_REALITY_CMD="false" ZONNA_TEST_CMD="touch $SENTINEL"
if [ -e "$SENTINEL" ]; then echo "  FAIL the suite ran after data reality had already failed"; fail=$((fail+1)); else pass=$((pass+1)); echo "  ok   the suite was not reached"; fi

# 16. the reality command is ACTUALLY INVOKED, and handed the pushed files
rm -f "$ARGS_OUT"
run "the data-reality command really runs and receives the pushed files" 0 ZONNA_REALITY_CMD="$FAKE_REALITY" ZONNA_PUSH_FILES="lib/health/clientSync.ts app/x.ts"
if grep -q -- "--files lib/health/clientSync.ts app/x.ts" "$ARGS_OUT" 2>/dev/null; then pass=$((pass+1)); echo "  ok   it was handed --files and the list"; else echo "  FAIL it was not handed the pushed files: $(cat "$ARGS_OUT" 2>/dev/null)"; fail=$((fail+1)); fi

# 17. the pushed files come from git's stdin when not injected (a real range in this repo)
rm -f "$ARGS_OUT"
HEAD_SHA=$(git -C "$(dirname "$HOOK")/.." rev-parse HEAD); PREV_SHA=$(git -C "$(dirname "$HOOK")/.." rev-parse HEAD~1)
WANT=$(git -C "$(dirname "$HOOK")/.." diff --name-only "$PREV_SHA" "$HEAD_SHA" | head -1)
out=$(cd "$(dirname "$HOOK")/.." && echo "refs/heads/main $HEAD_SHA refs/heads/main $PREV_SHA" | env ZONNA_TSC_CMD=true ZONNA_RECORDS_CMD=true ZONNA_TEST_CMD=true ZONNA_REALITY_CMD="$FAKE_REALITY" bash "$HOOK" 2>&1); got=$?
if [ "$got" = 0 ] && grep -qF -- "$WANT" "$ARGS_OUT" 2>/dev/null; then pass=$((pass+1)); echo "  ok   the push range was read from stdin"; else fail=$((fail+1)); echo "  FAIL stdin range not passed (exit $got, wanted a list containing $WANT): $(cat "$ARGS_OUT" 2>/dev/null)"; fi

# 19. a delete-only push changes no code: the check is handed an empty list, never run unscoped
rm -f "$ARGS_OUT"
out=$(cd "$(dirname "$HOOK")/.." && echo "(delete) 0000000000000000000000000000000000000000 refs/heads/old $HEAD_SHA" | env ZONNA_TSC_CMD=true ZONNA_RECORDS_CMD=true ZONNA_TEST_CMD=true ZONNA_REALITY_CMD="$FAKE_REALITY" bash "$HOOK" 2>&1); got=$?
if [ "$got" = 0 ] && [ "$(tr -d ' \n' < "$ARGS_OUT" 2>/dev/null)" = "--files" ]; then pass=$((pass+1)); echo "  ok   a delete-only push is scoped to no files"; else fail=$((fail+1)); echo "  FAIL a delete-only push ran unscoped (exit $got): $(cat "$ARGS_OUT" 2>/dev/null)"; fi

# 20. two refs, one unresolvable: the check runs UNSCOPED (no --files), never on the other ref's files alone
rm -f "$ARGS_OUT"
out=$(cd "$(dirname "$HOOK")/.." && printf 'refs/heads/main %s refs/heads/main %s\nrefs/heads/x %s refs/heads/x deadbeefdeadbeefdeadbeefdeadbeefdeadbeef\n' "$HEAD_SHA" "$PREV_SHA" "$HEAD_SHA" | env ZONNA_TSC_CMD=true ZONNA_RECORDS_CMD=true ZONNA_TEST_CMD=true ZONNA_REALITY_CMD="$FAKE_REALITY" bash "$HOOK" 2>&1); got=$?
if [ "$got" = 0 ] && [ -f "$ARGS_OUT" ] && ! grep -q -- "--files" "$ARGS_OUT"; then pass=$((pass+1)); echo "  ok   an unresolvable ref makes the push unscoped"; else fail=$((fail+1)); echo "  FAIL an unresolvable ref was dropped (exit $got): $(cat "$ARGS_OUT" 2>/dev/null)"; fi

# 18. its named override skips it, says so, and still runs the suite
rm -f "$SENTINEL"
run "ZONNA_SKIP_DATA_REALITY=1 allows a red check but still runs the suite" 0 ZONNA_SKIP_DATA_REALITY=1 ZONNA_REALITY_CMD="false" ZONNA_TEST_CMD="touch $SENTINEL"
case "$LAST_OUT" in *"DATA REALITY SKIPPED"*) ;; *) echo "  FAIL the data-reality override was silent"; fail=$((fail+1));; esac
if [ -e "$SENTINEL" ]; then pass=$((pass+1)); echo "  ok   the suite still ran"; else echo "  FAIL the override also skipped the suite"; fail=$((fail+1)); fi
rm -f "$SENTINEL" "$FAKE_REALITY" "$ARGS_OUT"

echo ""
echo "  $pass passed, $fail failed"
[ "$fail" = 0 ] || exit 1
