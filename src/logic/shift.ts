/** 稼働の開始・終了から、距離と時間を出す(純粋関数) */
import type { EarningRecord } from '../types/models'

/** 稼働中の記録。終わるまで settings に1件だけ持つ */
export interface ActiveShift {
  vehicleId: string
  /** 始めた日 'YYYY-MM-DD' */
  date: string
  /** 'HH:MM' */
  startTime: string
  startOdo: number
}

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/

const toMinutes = (time: string): number | null => {
  const m = TIME.exec(time)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** 'HH:MM'(ローカルタイム) */
export const timeString = (d: Date): string =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

/** 開始から終了までの分 − 休憩。終了が開始より早ければ日付をまたいだとみなす */
export function shiftMinutes(start: string, end: string, breakMinutes: number): number | null {
  const s = toMinutes(start)
  const e = toMinutes(end)
  if (s === null || e === null) return null
  return (e < s ? e + 1440 : e) - s - breakMinutes
}

/** メーターの差(0.1km単位) */
export const odoDistance = (start: number | null, end: number | null): number | null =>
  start === null || end === null ? null : Math.round((end - start) * 10) / 10

/** いちばん新しい「終わりのメーター」を持つ記録。無ければ null */
export function latestWithEndOdo(records: readonly EarningRecord[]): EarningRecord | null {
  let best: EarningRecord | null = null
  for (const r of records) {
    if (r.endOdo === undefined) continue
    if (
      best === null ||
      r.date > best.date ||
      (r.date === best.date && r.createdAt > best.createdAt)
    ) {
      best = r
    }
  }
  return best
}

export function parseActiveShift(value: unknown): ActiveShift | null {
  if (typeof value !== 'object' || value === null) return null
  const v = value as Partial<ActiveShift>
  return typeof v.vehicleId === 'string' &&
    typeof v.date === 'string' &&
    typeof v.startTime === 'string' &&
    typeof v.startOdo === 'number'
    ? (v as ActiveShift)
    : null
}
