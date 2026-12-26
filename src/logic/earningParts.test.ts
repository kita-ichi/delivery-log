import { describe, expect, it } from 'vitest'
import type { EarningRecord } from '../types/models'
import { earningRates, partsOf, perHour, perOrder, sumByService, totalParts } from './earningParts'

const old = { service: '出前館', amount: 2000, count: 4 } as EarningRecord
const both = {
  service: 'Uber Eats・出前館', amount: 5100, count: null,
  parts: [{ service: 'Uber Eats', amount: 3600, count: 6 }, { service: '出前館', amount: 1500, count: null }],
} as EarningRecord

describe('サービスごとの売上', () => {
  it('内訳の無い古い記録も読める', () => {
    expect(partsOf(old)).toEqual([{ service: '出前館', amount: 2000, count: 4 }])
  })
  it('合計。件数が欠けたら合計の件数も出さない', () => {
    expect(totalParts(both.parts!)).toEqual({ service: 'Uber Eats・出前館', amount: 5100, count: null })
    expect(totalParts([{ service: 'a', amount: 1, count: 2 }, { service: 'b', amount: 2, count: 3 }]).count).toBe(5)
  })
  it('時給と単価', () => {
    expect(perHour(4500, 180)).toBe(1500)
    expect(perHour(4500, 0)).toBeNull()
    expect(perHour(4500, null)).toBeNull()
    expect(perOrder(4500, 9)).toBe(500)
    expect(perOrder(4500, 0)).toBeNull()
  })
  it('まとめた時給と単価: 平均の平均にしない・欠けた記録はその計算からだけ外す', () => {
    const rec = (amount: number, count: number | null, minutes: number | null) =>
      ({ service: '出前館', amount, count, minutes }) as EarningRecord
    expect(earningRates([rec(1000, 1, 60), rec(5000, 9, 180)])).toEqual({ hourly: 1500, perOrder: 600 })
    expect(earningRates([rec(3000, 5, 120), rec(9999, null, 60), rec(1000, 3, null)])).toEqual({
      hourly: 12999 / 3,
      perOrder: 500,
    })
    expect(earningRates([])).toEqual({ hourly: null, perOrder: null })
  })
  it('サービス別: 時給は1つだけ使った記録から。単価は全部の記録から', () => {
    const single = { ...old, minutes: 60 } as EarningRecord
    const mixed = { ...both, minutes: 120 } as EarningRecord
    expect(earningRates([single, mixed], '出前館')).toEqual({ hourly: 2000, perOrder: 500 })
    expect(earningRates([single, mixed], 'Uber Eats')).toEqual({ hourly: null, perOrder: 600 })
  })
  it('月のサービス別', () => {
    expect(sumByService([old, both])).toEqual([
      { service: 'Uber Eats', amount: 3600, count: 6 },
      { service: '出前館', amount: 3500, count: null },
    ])
  })
})
