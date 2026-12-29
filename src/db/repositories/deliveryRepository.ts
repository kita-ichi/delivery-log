/** 配達の売上と、車両費の目安のリポジトリ(試作で追加) */
import { db, type AppDatabase } from '../database'
import type { EarningRecord, VehicleCostItem } from '../../types/models'
import { beginBreak, finishBreak, parseActiveShift, type ActiveShift } from '../../logic/shift'
import { parseGoals, type Goals } from '../../logic/goals'
import { assertNumber, newId, nowIso } from './helpers'

export type EarningInput = Omit<EarningRecord, 'id' | 'createdAt' | 'updatedAt'>
export type CostItemInput = Omit<VehicleCostItem, 'id' | 'createdAt' | 'updatedAt'>

function checkEarning(v: EarningInput): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) throw new Error('日付が正しくありません')
  assertNumber('amount', v.amount, { min: 0 })
  assertNumber('count', v.count, { min: 0, nullable: true })
  assertNumber('minutes', v.minutes, { min: 0, nullable: true })
  assertNumber('distanceKm', v.distanceKm, { min: 0, nullable: true })
  for (const p of v.parts ?? []) {
    assertNumber('amount', p.amount, { min: 0 })
    assertNumber('count', p.count, { min: 0, nullable: true })
  }
}

function checkCost(v: CostItemInput): void {
  if (v.name.trim() === '') throw new Error('項目名がありません')
  assertNumber('cost', v.cost, { min: 0 })
  assertNumber('interval', v.interval, { greaterThan: 0 })
}

const KEY_ACTIVE_SHIFT = 'activeShift'
export const KEY_GOALS = 'earningGoals'

export function createDeliveryRepository(database: AppDatabase) {
  return {
    async getActiveShift(): Promise<ActiveShift | null> {
      return parseActiveShift((await database.settings.get(KEY_ACTIVE_SHIFT))?.value)
    },
    async startShift(shift: ActiveShift): Promise<void> {
      assertNumber('startOdo', shift.startOdo, { min: 0 })
      await database.settings.put({ key: KEY_ACTIVE_SHIFT, value: shift })
    },
    /** 休憩を始める(on)・終える(off)。更新後の稼働を返す。稼働中でなければ null */
    async setBreak(on: boolean, now = Date.now()): Promise<ActiveShift | null> {
      return database.transaction('rw', database.settings, async () => {
        const shift = parseActiveShift((await database.settings.get(KEY_ACTIVE_SHIFT))?.value)
        if (!shift) return null
        const next = on ? beginBreak(shift, now) : finishBreak(shift, now)
        await database.settings.put({ key: KEY_ACTIVE_SHIFT, value: next })
        return next
      })
    },
    async getGoals(): Promise<Goals> {
      return parseGoals((await database.settings.get(KEY_GOALS))?.value)
    },
    async saveGoals(goals: Goals): Promise<void> {
      await database.settings.put({ key: KEY_GOALS, value: parseGoals(goals) })
    },
    cancelShift: () => database.settings.delete(KEY_ACTIVE_SHIFT),

    /** 新しい順 */
    async listEarnings(vehicleId: string): Promise<EarningRecord[]> {
      const list = await database.earnings.where('vehicleId').equals(vehicleId).toArray()
      return list.sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
      )
    },
    /** その日の記録(車両は問わない)。二重に入れないための確認に使う */
    earningsOn: (date: string): Promise<EarningRecord[]> =>
      database.earnings.filter((r) => r.date === date).toArray(),
    getEarning: (id: string) => database.earnings.get(id),
    /** id を渡すと上書き、省略すると追加。endShift なら稼働中の印も同時に消す */
    async saveEarning(input: EarningInput, id?: string, endShift = false): Promise<void> {
      checkEarning(input)
      const old = id ? await database.earnings.get(id) : undefined
      if (id && !old) throw new Error(`売上の記録が見つかりません: ${id}`)
      const now = nowIso()
      await database.transaction('rw', database.earnings, database.settings, async () => {
        await database.earnings.put({
          ...input,
          id: old?.id ?? newId(),
          createdAt: old?.createdAt ?? now,
          updatedAt: now,
        })
        if (endShift) await database.settings.delete(KEY_ACTIVE_SHIFT)
      })
    },
    removeEarning: (id: string) => database.earnings.delete(id),

    async listCosts(vehicleId: string): Promise<VehicleCostItem[]> {
      const list = await database.costItems.where('vehicleId').equals(vehicleId).toArray()
      return list.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    },
    async saveCost(input: CostItemInput, id?: string): Promise<void> {
      checkCost(input)
      const old = id ? await database.costItems.get(id) : undefined
      if (id && !old) throw new Error(`費用の項目が見つかりません: ${id}`)
      const now = nowIso()
      await database.costItems.put({
        ...input,
        name: input.name.trim(),
        id: old?.id ?? newId(),
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
      })
    },
    removeCost: (id: string) => database.costItems.delete(id),
  }
}

export const deliveryRepository = createDeliveryRepository(db)
