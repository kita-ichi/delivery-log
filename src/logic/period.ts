/** 日・週・月の期間と、その中の合計(純粋関数)。日付は 'YYYY-MM-DD'。週は月曜始まり */
import type { EarningRecord } from '../types/models'

export const PERIODS = ['day', 'week', 'month'] as const
export type Period = (typeof PERIODS)[number]

export interface DateRange {
  start: string
  /** この日を含む */
  end: string
}

const format = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const addDays = (date: string, days: number): string => {
  const [y, m, d] = date.split('-').map(Number)
  return format(new Date(y, m - 1, d + days))
}

/** date を含む期間 */
export function periodRange(period: Period, date: string): DateRange {
  if (period === 'day') return { start: date, end: date }
  const [y, m, d] = date.split('-').map(Number)
  if (period === 'month') {
    return { start: format(new Date(y, m - 1, 1)), end: format(new Date(y, m, 0)) }
  }
  const start = addDays(date, -((new Date(y, m - 1, d).getDay() + 6) % 7))
  return { start, end: addDays(start, 6) }
}

/** 1つ前(-1)・次(1)の期間の、始めの日 */
export function shiftPeriod(period: Period, date: string, delta: -1 | 1): string {
  const { start, end } = periodRange(period, date)
  return periodRange(period, addDays(delta < 0 ? start : end, delta)).start
}

export const inRange = (date: string, range: DateRange): boolean =>
  range.start <= date && date <= range.end

export const recordsIn = (
  records: readonly EarningRecord[],
  range: DateRange,
): EarningRecord[] => records.filter((r) => inRange(r.date, range))

export interface PeriodGroup {
  range: DateRange
  records: EarningRecord[]
}

/**
 * 期間の中の内訳。月は週ごと、週は日ごと。記録のあるものだけを新しい順に返す。
 * 月をまたぐ週は、その月の分だけに切る(足すと月の合計と合うように)
 */
export function breakdown(
  period: Period,
  range: DateRange,
  records: readonly EarningRecord[],
): PeriodGroup[] {
  if (period === 'day') return []
  const groups = new Map<string, PeriodGroup>()
  for (const r of recordsIn(records, range)) {
    const inner = periodRange(period === 'month' ? 'week' : 'day', r.date)
    const start = inner.start < range.start ? range.start : inner.start
    const end = inner.end > range.end ? range.end : inner.end
    const group = groups.get(start) ?? { range: { start, end }, records: [] }
    group.records.push(r)
    groups.set(start, group)
  }
  return [...groups.values()].sort((a, b) => b.range.start.localeCompare(a.range.start))
}
