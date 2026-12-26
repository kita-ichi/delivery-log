import { describe, expect, it } from 'vitest'
import type { EarningRecord } from '../types/models'
import {
  beginBreak,
  breakMinutesOf,
  elapsedMinutes,
  finishBreak,
  latestWithEndOdo,
  odoDistance,
  parseActiveShift,
  shiftMinutes,
} from './shift'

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
  it('開始からの時間: 秒は切り捨て・日付をまたぐ・先の時刻', () => {
    const s = { vehicleId: 'v', date: '2026-12-26', startTime: '11:00', startOdo: 100 }
    const at = (d: number, h: number, m: number, sec = 0) => new Date(2026, 11, d, h, m, sec).getTime()
    expect(elapsedMinutes(s, at(26, 11, 0, 59))).toBe(0)
    expect(elapsedMinutes(s, at(26, 13, 45, 30))).toBe(165)
    expect(elapsedMinutes(s, at(27, 1, 0))).toBe(840)
    expect(elapsedMinutes(s, at(26, 10, 55))).toBe(0)
    expect(elapsedMinutes({ ...s, startTime: '23:50' }, at(26, 0, 10))).toBe(20)
  })
  it('休憩: 何回でも足せる・休憩中は今までを含む・二度押しで動かない', () => {
    const min = 60000
    const s0 = { vehicleId: 'v', date: '2026-12-26', startTime: '11:00', startOdo: 100 }
    expect(parseActiveShift(s0)).toEqual(s0) // 休憩の無い、前の版の印も読める
    expect(breakMinutesOf(s0, 5 * min)).toBe(0)
    expect(finishBreak(s0, 5 * min)).toEqual(s0)
    const s1 = beginBreak(s0, 10 * min)
    expect(beginBreak(s1, 20 * min)).toEqual(s1)
    expect(breakMinutesOf(s1, 25 * min)).toBe(15)
    const s2 = finishBreak(s1, 40.5 * min)
    expect(s2.breakStartedAt).toBeUndefined()
    expect(breakMinutesOf(s2, 999 * min)).toBe(30)
    const s3 = finishBreak(beginBreak(s2, 100 * min), 110.5 * min)
    expect(breakMinutesOf(s3, 0)).toBe(41) // 秒は合計してから切り捨てる
    expect(breakMinutesOf(beginBreak(s2, 100 * min), 90 * min)).toBe(30) // 時計が戻っても減らない
    expect(parseActiveShift({ ...s0, breakMs: 'x' })).toBeNull()
  })
})
