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
  /** 終わった休憩の合計(ミリ秒)。休憩していなければ無い */
  breakMs?: number
  /** 休憩中だけ持つ。休憩を始めた時刻(Date.now() の値) */
  breakStartedAt?: number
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

/** 休憩を始める。すでに休憩中ならそのまま(二度押しで始めの時刻を動かさない) */
export const beginBreak = (shift: ActiveShift, now: number): ActiveShift =>
  shift.breakStartedAt === undefined ? { ...shift, breakStartedAt: now } : shift

const totalBreakMs = (shift: ActiveShift, now: number): number =>
  (shift.breakMs ?? 0) +
  (shift.breakStartedAt === undefined ? 0 : Math.max(0, now - shift.breakStartedAt))

/** 休憩を終えて、合計に足す。休憩中でなければそのまま */
export function finishBreak(shift: ActiveShift, now: number): ActiveShift {
  if (shift.breakStartedAt === undefined) return shift
  const { breakStartedAt: _, ...rest } = shift
  return { ...rest, breakMs: totalBreakMs(shift, now) }
}

/**
 * 休憩の合計(分)。休憩中なら now までを含める。
 * 秒は切り捨てる(切り上げると、分単位の稼働時間より休憩が長くなることがある)
 */
export const breakMinutesOf = (shift: ActiveShift, now: number): number =>
  Math.floor(totalBreakMs(shift, now) / 60000)

/**
 * 稼働を始めてから now までの分(休憩も含む)。
 * 始めた時刻が now より先なら、日付をまたいで前の日の時刻を入れたとみなす
 * (0:10 に「23:50」と入れた場合)。半日以上前になるなら、少し先の時刻を入れただけなので 0
 */
export function elapsedMinutes(shift: ActiveShift, now: number): number {
  const [y, m, d] = shift.date.split('-').map(Number)
  const start = new Date(y, m - 1, d, 0, toMinutes(shift.startTime) ?? 0).getTime()
  const minutes = Math.floor((now - start) / 60000)
  if (minutes >= 0) return minutes
  const wrapped = minutes + 1440
  return wrapped >= 0 && wrapped < 720 ? wrapped : 0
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
  const okMs = (n: unknown) => n === undefined || (typeof n === 'number' && n >= 0)
  return typeof v.vehicleId === 'string' &&
    typeof v.date === 'string' &&
    typeof v.startTime === 'string' &&
    typeof v.startOdo === 'number' &&
    okMs(v.breakMs) &&
    okMs(v.breakStartedAt)
    ? (v as ActiveShift)
    : null
}
