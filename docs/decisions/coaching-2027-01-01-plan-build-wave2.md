# Wave 2: weekly build-up and recovery weeks (Coaching Board 2027-01-01, Design Board on the marks)

Founder: *"Just prepare and build wave 2."* Five items, each ruled on its own against fresh old-versus-new measurement,
runner by runner. Two built, three closed.

| Item | Ruling |
|---|---|
| `DELOAD-LR-CUT-YIELD-01` | **CORRECT WITH AMENDMENT, built (§3 Am. 3).** In a recovery week the easy runs yield, not the long run |
| `RAMP-SILENT-BAND-INJURY-01` | **CORRECT WITH AMENDMENT, built (§90 Am. 4, §94 Am. 9).** The ten-point slack becomes what rounding can move |
| `SHALLOW-AGE-LOAD-01` (proposal A) | **INCORRECT, closed** |
| `DELOAD-ULTRA-PEAK-GROWS-01` | **INCORRECT, closed.** The masters loading bound stays road-only |
| `LONGRUN-FIT-DELOAD-EXEMPTION-LATENT-01` | **No exemption. Comment corrected, closed** |

**Conflict scan.** §2 Am. 2 to 4, §3 Am. 1 and 2, §7, §9, §45, §47, §52, §79 Am. 3, §81, §87, §90, §94 Am. 3, 5 and 6,
§114, and the 2026-10-06 recovery-week ruling (trimming easy runs to their floor took long-run share 36% to 56%).

## 1. Recovery weeks: the easy runs yield

The target is the long run's own cut, held between 15% and §3's 30%. Willy's amendment: it runs after every pass that
sets a long run, because before §3 Am. 1's raise 84 of 13,248 plans lose peak volume. Trimming to a flat 30% was rejected: the same
recovery weeks stayed shallow and long-run share rose 1.9 points.

Old engine against new, every figure from the built code:

| Plans | Recovery week cut | Recovery weeks no lighter than the week before | Long-run share |
|---|---|---|---|
| Standard grid, 19,872 | 20.2% → 22.2% | 1,676 → 1,012 | 39.5% → 40.4% |
| Targeted, 6,164 | 17.9% → 19.1% | 326 → 4 | 37.6% → 38.2% |
| Under two years' running, 5,676 | 20.9% → 22.7% | 387 → 206 | 38.7% → 39.7% |
| Injury histories, 6,165 | 19.1% → 20.1% | 243 → 7 | 37.3% → 37.8% |
| Masters, 9,936 | 20.1% → 22.0% | 894 → 528 | 39.7% → 40.7% |
| Ultras, 15,482 | 22.8% → 24.1% | 274 → 144 | 43.3% → 44.0% |

On all 63,295: no peak week, longest run, profile or refusal moved.

**Two things that read as worse, and what they are.** 512 plans newly carry a recovery week cut by less than 10%; every
one of the 512 had a recovery week that **grew** before. Two plans under two years' running gain a heavier-week mark for a
42 to 50 km rise that did not change; the week before it used to be oversized.

## 2. Injury marks say what they hid

Measured on 6,165 plans with an injury history: marked plans 1,881 → 1,949, marked weeks 2,885 → 3,215. No session moves.
This corrects §94 Am. 5, which said knee and shin plans never rise past the cap. They do: by 16% to 18% on the grid it
used, and by more than 20% on 127 of 1,728 standard-grid plans, unchanged by this wave. Two thirds of those weeks are the
long run growing, which is Wave 3's question (`LR-STEP-SIZE-01`).

**Design Board, volume of marks: SHIP.** The same suffix on each row, no cap, no grouping (`RAMP-SILENT-BAND-01`). Plans
with three marked weeks in a row 153 → 229; tune-ups 6,011 → 6,111. Veto: none.

## 3. Runners under two years: proposal A, closed

Starting these runners lower: of 5,676 plans, 796 lose peak volume and 642 lose long run, 160 are newly warned, and hard
sessions longer than the long run go 291 → 399. Opening the re-entry window alone: early hard sessions 5,149 → 5,161, so
it does not do what it was for. The cause it was filed for shipped as `DELOAD-SECOND-STEP-01`.

## 4. Masters ultras: the bound, closed

On 15,482 ultra plans it removes a six-week loading run from 138, and costs 78 plans peak volume, 72 their longest run,
and adds 24 loading blocks of one week. The item's "up to seven weeks" is out of date: none run seven.

## 5. §114's recovery-week exemption: closed

Exempting recovery weeks changed 0 of 19,412 plans; exempting every week changed 110 of 1,326, so the switch worked. The
1,488 lighter weeks over 60% are made by later passes that shrink the week around the long run, which is why the check
exempts them and the builder does not need to.

## Code review

Two rounds, six findings, all fixed. Two changed a result: the recovery-week target was read before the long-run hold, and the injury
check counted whole-kilometre rounding as load. One removed a false claim from this note (*"never past 20%"*). The second round
found a hard session set in minutes priced at its work pace throughout by the injury check.

## What this does not prove

Every figure is from generated plans. Nothing measures injuries or results. Existing plans do not change.
