import { describe, expect, it } from 'vitest'
import type { EarningRecord } from '../types/models'
import { partsOf, sumByService, totalParts } from './earningParts'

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
  it('月のサービス別', () => {
    expect(sumByService([old, both])).toEqual([
      { service: 'Uber Eats', amount: 3600, count: 6 },
      { service: '出前館', amount: 3500, count: null },
    ])
  })
})
