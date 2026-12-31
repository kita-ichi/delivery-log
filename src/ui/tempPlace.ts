/** 気温を取る観測所。この端末の中だけに置き、バックアップのファイルには入れない */
import { useMemo, useSyncExternalStore } from 'react'
import type { TempPlace } from '../logic/temperature'

const KEY = 'delivery-log-temp-place'
const listeners = new Set<() => void>()
const read = (): string => {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

function parse(raw: string): TempPlace | null {
  try {
    const v = JSON.parse(raw || 'null') as Partial<TempPlace> | null
    return typeof v?.code === 'string' && /^\d{5}$/.test(v.code) && typeof v.name === 'string'
      ? { code: v.code, name: v.name }
      : null
  } catch {
    return null
  }
}

export function saveTempPlace(place: TempPlace | null): void {
  if (place) localStorage.setItem(KEY, JSON.stringify(place))
  else localStorage.removeItem(KEY)
  listeners.forEach((f) => f())
}

/** 選んでいなければ null(気温は取りに行かない) */
export function useTempPlace(): TempPlace | null {
  const raw = useSyncExternalStore((f) => {
    listeners.add(f)
    return () => listeners.delete(f)
  }, read)
  return useMemo(() => parse(raw), [raw])
}
