/** 配達の売上と、車両費の目安のリポジトリ(試作で追加) */
import { db, type AppDatabase } from '../database'
import type { DayTemp, EarningRecord, VehicleCostItem } from '../../types/models'
import { beginBreak, finishBreak, parseActiveShift, type ActiveShift } from '../../logic/shift'
import { parseGoals, type Goals } from '../../logic/goals'
import { assertNumber, newId, nowIso } from './helpers'

export type EarningInput = Omit<EarningRecord, 'id' | 'createdAt' | 'updatedAt'>
export type CostItemInput = Omit<VehicleCostItem, 'id' | 'createdAt' | 'updatedAt'>

export interface EarningBatch {
  id: string
  /** 入れた日時(ISO) */
  at: string
  count: number
  from: string
  to: string
}

function checkEarning(v: EarningInput): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.date)) throw new Error('日付が正しくありません')
  assertNumber('amount', v.amount, { min: 0 })
  assertNumber('count', v.count, { min: 0, nullable: true })
  assertNumber('minutes', v.minutes, { min: 0, nullable: true })
  assertNumber('distanceKm', v.distanceKm, { min: 0, nullable: true })
  if (v.temp) {
    assertNumber('tempMin', v.temp.min, { min: -60 })
    assertNumber('tempMax', v.temp.max, { min: v.temp.min })
  }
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
          // 直しても、まとめて入れた分の番号は残す
          ...(old?.batchId ? { batchId: old.batchId } : {}),
        })
        if (endShift) await database.settings.delete(KEY_ACTIVE_SHIFT)
      })
    },
    /**
     * その日の記録に、観測した気温を入れる。手で入れたものと、1日分がそろったものは変えない。
     * 本人が直したのではないので、更新日時は変えない
     */
    fillTemp: (date: string, temp: DayTemp): Promise<number> =>
      database.earnings
        .filter((r) => r.date === date && (!r.temp || r.temp.state === 'sofar'))
        .modify({ temp }),
    removeEarning: (id: string) => database.earnings.delete(id),

    /** 日付ごとの、今ある記録(車両は問わない) */
    async earningsByDate(): Promise<Map<string, EarningRecord[]>> {
      const map = new Map<string, EarningRecord[]>()
      await database.earnings.each((r) => {
        map.set(r.date, [...(map.get(r.date) ?? []), r])
      })
      return map
    },
    /** まとめて足す。1つでもだめなら、1件も入れない。取り消しに使う番号を返す */
    async addBatch(list: readonly EarningInput[]): Promise<string> {
      list.forEach(checkEarning)
      const batchId = newId()
      const now = nowIso()
      await database.transaction('rw', database.earnings, async () => {
        const before = await database.earnings.count()
        await database.earnings.bulkAdd(
          list.map((v) => ({ ...v, batchId, id: newId(), createdAt: now, updatedAt: now })),
        )
        if ((await database.earnings.count()) !== before + list.length) {
          throw new Error('保存した件数が合いません')
        }
      })
      return batchId
    },
    /** まとめて入れた分の一覧。新しい順 */
    async listBatches(): Promise<EarningBatch[]> {
      const map = new Map<string, EarningBatch>()
      await database.earnings.each((r) => {
        if (!r.batchId) return
        const b = map.get(r.batchId)
        if (!b) {
          map.set(r.batchId, { id: r.batchId, at: r.createdAt, count: 1, from: r.date, to: r.date })
          return
        }
        b.count++
        if (r.date < b.from) b.from = r.date
        if (r.date > b.to) b.to = r.date
      })
      return [...map.values()].sort((a, b) => b.at.localeCompare(a.at))
    },
    /** まとめて入れた分だけを消す */
    removeBatch: (batchId: string): Promise<number> =>
      database.earnings.filter((r) => r.batchId === batchId).delete(),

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
