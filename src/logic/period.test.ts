import { describe, expect, it } from 'vitest'
import type { EarningRecord } from '../types/models'
import { goalPercent, parseGoals } from './goals'
import { breakdown, periodRange, recordsIn, shiftPeriod } from './period'

const rec = (date: string, amount = 1) => ({ id: date + amount, date, amount }) as EarningRecord

describe('日・週・月', () => {
  it('期間: 週は月曜から日曜。月や年をまたぐ', () => {
    expect(periodRange('day', '2026-12-26')).toEqual({ start: '2026-12-26', end: '2026-12-26' })
    expect(periodRange('week', '2026-12-26')).toEqual({ start: '2026-12-21', end: '2026-12-27' })
    expect(periodRange('week', '2026-12-27').start).toBe('2026-12-21') // 日曜
    expect(periodRange('week', '2026-12-28').start).toBe('2026-12-28') // 月曜
    expect(periodRange('week', '2027-01-01')).toEqual({ start: '2026-12-28', end: '2027-01-03' })
    expect(periodRange('month', '2028-02-10')).toEqual({ start: '2028-02-01', end: '2028-02-29' })
  })
  it('前と次', () => {
    expect(shiftPeriod('day', '2027-01-01', -1)).toBe('2026-12-31')
    expect(shiftPeriod('week', '2026-12-26', 1)).toBe('2026-12-28')
    expect(shiftPeriod('week', '2026-12-26', -1)).toBe('2026-12-14')
    expect(shiftPeriod('month', '2026-03-31', -1)).toBe('2026-02-01')
    expect(shiftPeriod('month', '2026-12-31', 1)).toBe('2027-01-01')
  })
  it('内訳: 月は週ごと。またぐ週は月の分だけで、足すと月の合計になる', () => {
    const list = [rec('2026-11-30', 9), rec('2026-12-01', 2), rec('2026-12-06', 3), rec('2026-12-31', 5), rec('2027-01-01', 7)]
    const month = periodRange('month', '2026-12-10')
    const weeks = breakdown('month', month, list)
    expect(weeks.map((w) => w.range)).toEqual([
      { start: '2026-12-28', end: '2026-12-31' },
      { start: '2026-12-01', end: '2026-12-06' },
    ])
    const sum = (l: EarningRecord[]) => l.reduce((t, r) => t + r.amount, 0)
    expect(sum(weeks.flatMap((w) => w.records))).toBe(sum(recordsIn(list, month)))
  })
  it('内訳: 週は日ごと。同じ日の稼働はまとめる', () => {
    const list = [rec('2026-12-22', 1), rec('2026-12-22', 2), rec('2026-12-24', 3)]
    const days = breakdown('week', periodRange('week', '2026-12-22'), list)
    expect(days.map((d) => [d.range.start, d.records.length])).toEqual([['2026-12-24', 1], ['2026-12-22', 2]])
    expect(breakdown('day', periodRange('day', '2026-12-22'), list)).toEqual([])
  })
})

describe('目標', () => {
  it('おかしな値は決めていない扱い', () => {
    expect(parseGoals(undefined)).toEqual({ day: null, week: null, month: null })
    expect(parseGoals({ day: 8000, week: -1, month: '5' })).toEqual({ day: 8000, week: null, month: null })
  })
  it('届く前に100%と出さない', () => {
    expect(goalPercent(9999, 10000)).toBe(99)
    expect(goalPercent(12000, 10000)).toBe(120)
  })
})
