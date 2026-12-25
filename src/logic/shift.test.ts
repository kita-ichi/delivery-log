import { describe, expect, it } from 'vitest'
import type { EarningRecord } from '../types/models'
import { latestWithEndOdo, odoDistance, parseActiveShift, shiftMinutes } from './shift'

const rec = (date: string, createdAt: string, endOdo?: number) =>
  ({ id: createdAt, date, createdAt, ...(endOdo !== undefined ? { endOdo } : {}) }) as EarningRecord

describe('稼働の開始と終了', () => {
  it('時間: 休憩を引く・日付をまたぐ', () => {
    expect(shiftMinutes('11:00', '15:30', 30)).toBe(240)
    expect(shiftMinutes('22:30', '01:15', 0)).toBe(165)
    expect(shiftMinutes('10:00', '10:00', 0)).toBe(0)
    expect(shiftMinutes('10:00', '', 0)).toBeNull()
    expect(shiftMinutes('10:00', '11:00', 90)).toBe(-30)
  })
  it('距離: 小数の誤差を出さない', () => {
    expect(odoDistance(100.1, 130.4)).toBe(30.3)
    expect(odoDistance(100, null)).toBeNull()
  })
  it('前回の終わり: 日付が新しいもの。メーターの無い記録は飛ばす', () => {
    const list = [rec('2026-12-02', '1', 200), rec('2026-12-01', '9', 150), rec('2026-12-03', '3')]
    expect(latestWithEndOdo(list)?.endOdo).toBe(200)
    expect(latestWithEndOdo([rec('2026-12-02', '1', 200), rec('2026-12-02', '2', 230)])?.endOdo).toBe(230)
    expect(latestWithEndOdo([])).toBeNull()
  })
  it('壊れた稼働中の印は無いものとして扱う', () => {
    expect(parseActiveShift({ vehicleId: 'v' })).toBeNull()
    expect(parseActiveShift(undefined)).toBeNull()
  })
})
