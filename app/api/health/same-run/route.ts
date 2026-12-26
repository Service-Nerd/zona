import { NextRequest, NextResponse } from 'next/server'
import { createClient as createServiceClient } from '@supabase/supabase-js'
import { getUserFromRequest } from '@/lib/supabase/getUserFromRequest'
import { recordSameRunAnswer } from '@/lib/supabase/healthkitConsolidate'

// POST /api/health/same-run — REST-DAY-RUN-UNSEEN-01. The runner says whether a hand-logged extra run and a recorded
// run are the same one. Free. Contract: docs/contracts/api/health-same-run.md.

let _supabase: ReturnType<typeof createServiceClient> | undefined
function getSupabase(): any {
  return (_supabase ??= createServiceClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!))
}

export async function POST(req: NextRequest) {
  const user = await getUserFromRequest(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => null) as { manualUuid?: unknown; appleHealthUuid?: unknown; same?: unknown } | null
  if (typeof body?.manualUuid !== 'string' || typeof body.appleHealthUuid !== 'string' || typeof body.same !== 'boolean') {
    return NextResponse.json({ error: 'manualUuid, appleHealthUuid and same required' }, { status: 422 })
  }
  const outcome = await recordSameRunAnswer(getSupabase(), user.id, body.manualUuid, body.appleHealthUuid, body.same ? 'same' : 'two')
  if (outcome === 'ok') return NextResponse.json({ status: 'ok' })
  return outcome === 'not_found'
    ? NextResponse.json({ error: 'Run not found' }, { status: 404 })
    : NextResponse.json({ error: 'Persist failed' }, { status: 500 })
}
