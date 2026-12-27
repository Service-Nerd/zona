'use client'
import { useEffect, useRef, useState } from 'react'

/** Re-reads once after each phone sync (`zonna:sync-complete`), including one that ends before the app is ready.
 *  `refresh` is read through a ref: its identity changes on every render and it sets state, so as a dependency it would
 *  re-read for ever. */
export function useAfterPhoneSync(ready: boolean, refresh: () => Promise<void>, onSettled: () => void): void {
  const [syncs, setSyncs] = useState(0)
  const latest = useRef(refresh)
  latest.current = refresh
  useEffect(() => {
    const count = () => setSyncs(n => n + 1)
    window.addEventListener('zonna:sync-complete', count)
    return () => window.removeEventListener('zonna:sync-complete', count)
  }, [])
  useEffect(() => {
    if (ready && syncs > 0) void latest.current().finally(onSettled)
  }, [ready, syncs, onSettled])
}
