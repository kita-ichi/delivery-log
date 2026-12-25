import { describe, expect, it } from 'vitest'
import type { EarningRecord, FuelRecord, VehicleCostItem } from '../types/models'
import { costRates, distanceCost, fuelCostPerKm, shiftMonth, summarizeMonth } from './vehicleCost'

const base = { createdAt: '', updatedAt: '', vehicleId: 'v' }
const fuel = (id: string, odo: number, fuelAmount: number, totalPrice: number | null): FuelRecord => ({
  ...base, id, date: `2026-12-0${id}`, odo, fuelAmount, totalPrice, unitPrice: null, isFullTank: true, fuelEconomy: null,
})
const cost = (c: number, basis: 'km' | 'month', interval: number): VehicleCostItem => ({
  ...base, id: String(c), name: 'x', cost: c, basis, interval,
})
const earn = (p: Partial<EarningRecord>): EarningRecord => ({
  ...base, id: 'e', date: '2026-12-01', service: 'その他', amount: 5000, count: 10, minutes: 300, distanceKm: 50, ...p,
})
// 200km を 5L = 40km/L、170円/L → 4.25円/km
const fuels = [fuel('1', 1000, 5, 850), fuel('2', 1200, 5, 850)]
const items = [cost(10000, 'km', 10000), cost(1200, 'km', 3000), cost(48000, 'month', 12)]

describe('車両費', () => {
  it('ガソリン代は平均単価 ÷ 平均燃費', () => {
    expect(fuelCostPerKm(fuels)).toBeCloseTo(4.25)
    expect(fuelCostPerKm([fuels[0]])).toBeNull()
    expect(fuelCostPerKm([fuel('1', 1000, 5, null), fuel('2', 1200, 5, null)])).toBeNull()
  })
  it('距離ごとと月ごとを分ける', () => {
    const r = costRates(fuels, items)
    expect(r.partsPerKm).toBeCloseTo(1.4)
    expect(r.perKm).toBeCloseTo(5.65)
    expect(r.perMonth).toBe(4000)
    expect(distanceCost(earn({}), r)).toBeCloseTo(282.5)
    expect(distanceCost(earn({ distanceKm: null }), r)).toBeNull()
  })
  it('月のまとめ', () => {
    const s = summarizeMonth([earn({}), earn({ amount: 3000 })], costRates(fuels, items))
    expect(s.amount).toBe(8000)
    expect(s.runningCost).toBeCloseTo(565)
    expect(s.net).toBeCloseTo(3435)
    expect(s.costPerOrder).toBeCloseTo(228.25)
    expect(s.netPerHour).toBeCloseTo(343.5)
  })
  it('欠けた記録が混ざるときは割り算の数字を出さない', () => {
    const r = costRates(fuels, items)
    const s = summarizeMonth([earn({}), earn({ distanceKm: null })], r)
    expect(s.noDistanceCount).toBe(1)
    expect(s.costPerOrder).toBeNull()
    expect(s.netPerHour).toBeNull()
    expect(summarizeMonth([earn({ count: null })], r).costPerOrder).toBeNull()
    expect(summarizeMonth([earn({ minutes: null })], r).netPerHour).toBeNull()
  })
  it('記録の無い月は固定の費用も引かない', () => {
    expect(summarizeMonth([], costRates(fuels, items)).net).toBe(0)
  })
  it('月の移動', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
  })
})
