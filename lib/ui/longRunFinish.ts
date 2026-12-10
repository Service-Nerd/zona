// MP-LONGRUN-HEADER-01: a long run with a race-pace finish (§25 MP/HM, §24b HM) states that pace in its header,
// not only in the coach note. Both producers (`lib/engine/planner/longRunPlace.ts`) run the segment as the
// FINAL portion ("Final N% at …"), so "Finish at" is what the runner does. `lr_segment_pace` is baked `/km`,
// so it is converted to the reader's units here, the same as `pace_target`.
import { convertPaceString, type DistanceUnits } from '@/lib/format'

export function longRunFinishLine(lrSegmentPace: string | null | undefined, units: DistanceUnits): string | null {
  const pace = convertPaceString(lrSegmentPace, units)
  return pace ? `Finish at ${pace}` : null
}
