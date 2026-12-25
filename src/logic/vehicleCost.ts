/**
 * 車両費の計算(純粋関数)
 * - 1kmあたり = ガソリン代 + 距離で減る消耗品
 * - 月ごと = 保険など、走らなくてもかかるもの(月のまとめでだけ引く)
 */
import type { EarningRecord, FuelRecord, VehicleCostItem } from '../types/models'
import { calculateFuelStats } from './fuelEconomy'

/** 1kmあたりのガソリン代。金額のある給油と、確定した燃費の両方がそろうまで null */
export function fuelCostPerKm(records: readonly FuelRecord[]): number | null {
  const economy = calculateFuelStats(records).averageEconomy
  if (economy === null || economy <= 0) return null
  let yen = 0
  let liters = 0
  for (const r of records) {
    if (r.totalPrice === null || r.totalPrice === undefined) continue
    yen += r.totalPrice
    liters += r.fuelAmount
  }
  return liters > 0 ? yen / liters / economy : null
}

export interface CostRates {
  /** null = まだ計算できない(合計では0円として扱い、画面で知らせる) */
  fuelPerKm: number | null
  partsPerKm: number
  perKm: number
  perMonth: number
}

export function costRates(
  fuels: readonly FuelRecord[],
  items: readonly VehicleCostItem[],
): CostRates {
  const fuelPerKm = fuelCostPerKm(fuels)
  const sum = (basis: VehicleCostItem['basis']) =>
    items.filter((i) => i.basis === basis).reduce((t, i) => t + i.cost / i.interval, 0)
  const partsPerKm = sum('km')
  return { fuelPerKm, partsPerKm, perKm: (fuelPerKm ?? 0) + partsPerKm, perMonth: sum('month') }
}

/** 1件の稼働で距離に応じてかかった車両費。距離が未入力なら null */
export const distanceCost = (r: EarningRecord, rates: CostRates): number | null =>
  r.distanceKm === null ? null : r.distanceKm * rates.perKm

export interface EarningSummary {
  recordCount: number
  amount: number
  distanceKm: number
  /** 距離に応じた車両費 */
  runningCost: number
  /** 月ごとの費用(記録が無い月は0) */
  fixedCost: number
  /** 売上 − 車両費 */
  net: number
  /** 距離が未入力の件数(車両費に入っていない) */
  noDistanceCount: number
  /** 配達1件あたりの車両費。件数の無い記録が混ざると正しく割れないので null */
  costPerOrder: number | null
  /** 1時間あたりの残り。稼働時間の無い記録が混ざると null */
  netPerHour: number | null
}

/** 1か月分のまとめ。records はその月・その車両だけを渡す */
export function summarizeMonth(
  records: readonly EarningRecord[],
  rates: CostRates,
): EarningSummary {
  let amount = 0
  let distanceKm = 0
  let count = 0
  let minutes = 0
  for (const r of records) {
    amount += r.amount
    distanceKm += r.distanceKm ?? 0
    count += r.count ?? 0
    minutes += r.minutes ?? 0
  }
  const noDistanceCount = records.filter((r) => r.distanceKm === null).length
  const runningCost = distanceKm * rates.perKm
  const fixedCost = records.length > 0 ? rates.perMonth : 0
  const cost = runningCost + fixedCost
  const net = amount - cost
  const complete = records.length > 0 && noDistanceCount === 0
  return {
    recordCount: records.length,
    amount,
    distanceKm,
    runningCost,
    fixedCost,
    net,
    noDistanceCount,
    costPerOrder:
      complete && count > 0 && records.every((r) => r.count !== null) ? cost / count : null,
    netPerHour:
      complete && minutes > 0 && records.every((r) => r.minutes !== null)
        ? net / (minutes / 60)
        : null,
  }
}

/** 'YYYY-MM' を delta か月ずらす */
export function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number)
  const n = y * 12 + (m - 1) + delta
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}`
}
