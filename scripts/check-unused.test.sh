#!/usr/bin/env bash
# Tests: 19 cases. Falsification suite for scripts/check-unused.mjs (GUARD-UNUSED-DECL-01).
#
# ⚠️ IT RUNS THE REAL SCRIPT, not a copy of its logic — the `.githooks/pre-commit.test.sh` rule. The
# COMPILER is injected (ZONNA_TSC_CMD) so a case can produce an exact diagnostic set in milliseconds
# instead of waiting 14s for `tsc`; the parsing, grouping, ratchet and refusal arms are the real ones.
#
# 🔴 AND EVERY CASE ASSERTS *WHICH ARM* FIRED, NOT JUST THE EXIT CODE. `.githooks/pre-commit.test.sh`
# read the exit code only, and a hook crippled to die on every input scored 5 of 11 passing. An exit
# code is not a reason.
set -uo pipefail
cd "$(dirname "$0")/.."
SCRIPT=scripts/check-unused.mjs
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
pass=0; fail=0

# $1 name · $2 expected exit · $3 regex the OUTPUT must match · $4 fake tsc output · $5 baseline json
#   ($5 = the literal ABSENT deletes the baseline instead of writing one; $6.. are extra argv)
check() {
  local name="$1" want="$2" want_re="$3" out_file="$TMP/out.txt" bl="$TMP/bl.json"
  printf '%s' "$4" > "$TMP/tsc.txt"
  if [ "$5" = "ABSENT" ]; then rm -f "$bl"; else printf '%s' "$5" > "$bl"; fi
  shift 5
  ZONNA_TSC_CMD="${CHECK_CMD:-cat $TMP/tsc.txt}" ZONNA_UNUSED_BASELINE="$bl" node "$SCRIPT" "$@" > "$out_file" 2>&1
  local got=$?
  if [ "$got" != "$want" ]; then
    echo "  ✗ $name — exit $got, wanted $want"; sed 's/^/      /' "$out_file"; fail=$((fail+1)); return
  fi
  if ! grep -qE "$want_re" "$out_file"; then
    echo "  ✗ $name — exit was right but no arm said why (wanted /$want_re/)"; sed 's/^/      /' "$out_file"; fail=$((fail+1)); return
  fi
  echo "  ✓ $name"; pass=$((pass+1))
}

BL_ONE='{"files":{"lib/a.ts":1}}'
BL_TWO='{"files":{"lib/a.ts":1,"lib/b.ts":2}}'
D_A1="lib/a.ts(3,7): error TS6133: 'x' is declared but its value is never read."
D_A2="$D_A1
lib/a.ts(4,7): error TS6133: 'y' is declared but its value is never read."
# ⚠️ Scratch scripts, not inline commands: see the pre-push suite's own note — an injected command is
# word-split without re-parsing quotes or operators, so anything beyond a word list goes in a file.
printf '#!/bin/sh\nprintf "%%s\\n" "lib/a.ts(3,7): error TS6133: '"'"'x'"'"' is declared but its value is never read."\nexit 2\n' > "$TMP/exit2.sh"
printf '#!/bin/sh\necho "error TS6053: File not found."\nexit 3\n' > "$TMP/exit3.sh"
chmod +x "$TMP/exit2.sh" "$TMP/exit3.sh"
ROOT_A="lib/brand.ts"
ROOT_B="lib/trial.ts"
D_B2="lib/b.ts(1,1): error TS6192: All imports in import declaration are unused.
lib/b.ts(9,3): error TS6138: Property 'p' is declared but its value is never read."

echo "── check-unused.mjs ──"

# ── the ratchet, both directions
check "at baseline, passes"                 0 'no new unused declarations'        "$D_A1" "$BL_ONE"
check "a RISE in a baselined file fails"     1 'lib/a\.ts: 2, was 1'               "$D_A2" "$BL_ONE"
check "a file NOT in the baseline fails"     1 'lib/b\.ts: 2, not in the baseline' "$D_A1
$D_B2" "$BL_ONE"
check "a FALL passes and asks to re-baseline" 0 'improved'                         "$D_A1" "$BL_TWO"
# 🔴 THIS CASE WAS BYTE-IDENTICAL TO THE ONE ABOVE IT — 11 distinct cases behind a claim of 12, found
# by code review. A duplicated case is a count that is not a measurement, which is the thing this
# whole suite's subject exists to refuse.
check "a fall to ZERO for one file still passes" 0 'lib/b\.ts: 2 → 0'               "$D_A1" "$BL_TWO"

# ── per-file, not a total: the whole reason the baseline is a map
check "a rise HIDDEN behind a fall still fails" 1 'lib/a\.ts: 2, was 1' "$D_A2" '{"files":{"lib/a.ts":1,"lib/b.ts":2}}'

# ── refusals: unverified is never a pass
# ⚠️ THE CASE I FIRST WROTE USED TS6999 AND PASSED THE WRONG ARM. 6999 is not TS61xx, so the generic
# "the tree does not compile" refusal caught it — right exit code, wrong reason, and the exit-code-only
# version of this suite would have scored it green. A case must name its arm.
check "an unknown TS61xx code REFUSES, naming the list" 2 'does not know' "lib/a.ts(1,1): error TS6205: All type parameters are unused.
lib/z.ts(1,1): error TS6134: 'q' is declared but never used." "$BL_ONE"
check "a real type error REFUSES"            2 'non-unused type errors' "lib/a.ts(1,1): error TS2322: Type 'string' is not assignable." "$BL_ONE"
check "ZERO diagnostics against a non-empty baseline REFUSES" 2 'did not run as expected' "" "$BL_ONE"
check "an unparseable diagnostic line REFUSES" 2 "could not parse" "error TS6133: 'x' is declared but its value is never read." "$BL_ONE"

# ── the arms code review added, each falsified before it was trusted
# ⚠️ THE FIRST VERSION OF THIS CASE PASSED AN ARGV FLAG THE SCRIPT IGNORES, so the injected compiler
# still exited 0 and the ZERO-DIAGNOSTIC arm caught it — right exit code, wrong arm, exactly the
# TS6999 mistake again two cases later. The command itself has to die.
# 🔴 THE THRESHOLD IS 3, NOT 2, AND THE FIRST VERSION OF THIS CASE ENCODED THE WRONG PREMISE.
# `tsc` returns BOTH 1 and 2 for an ordinary diagnostic run depending on the flags — measured on this
# tree, same program, same day: with `--noUnusedParameters --listFiles` it is 1, with
# `--noUnusedLocals` alone it is 2. So an exit of 2 is NOT evidence of a dead compile, and gating on
# it refused a correct census. Only 3+ (InvalidProject, ProjectReferenceCycle) is refused on the code.
CHECK_CMD="$TMP/exit2.sh" check "exit 2 with ordinary diagnostics is NOT a refusal" 0 'no new unused declarations' "" "$BL_ONE"
CHECK_CMD="$TMP/exit3.sh" check "exit 3 REFUSES — there is no program to census" 2 'no program to census' "" "$BL_ONE"
check "an ABSENT baseline REFUSES"           2 'an absent register is not an empty one' "$D_A1" ABSENT
check "an absent baseline is CREATED by --write" 0 'baseline written' "$D_A1" ABSENT --write

# ── the POPULATION arm: a baselined file that was not compiled is an ABSENCE, not a zero
# ⚠️ Uses two REAL repo files, because the arm deliberately only fires for a baselined path that still
# exists on disk — a deleted file's disappearance from the list is correct, not a narrowed compile.
check "a baselined file missing from --listFiles REFUSES" 2 'were not compiled' "$ROOT_A
lib/brand.ts(1,1): error TS6133: 'x' is declared but its value is never read." '{"files":{"lib/brand.ts":1,"lib/trial.ts":2}}'
check "a full file list passes the population arm"        0 'no new unused declarations' "$ROOT_A
$ROOT_B
lib/brand.ts(1,1): error TS6133: 'x' is declared but its value is never read." '{"files":{"lib/brand.ts":1}}'

# ── --write, the one path that can LOWER declared debt
check "--write lowers the register"          0 'baseline written — 1 unused' "$D_A1" "$BL_TWO" --write

# ── the two arms that are about honesty rather than counting
check "the unused-EXPORT limit is printed every run" 0 'WILL NOT CHECK: an unused EXPORT' "$D_A1" "$BL_ONE"
check "an empty tree with an empty baseline is a legitimate pass" 0 'no new unused declarations' "" '{"files":{}}'

echo
echo "  $pass passed, $fail failed"
[ "$fail" -eq 0 ]
