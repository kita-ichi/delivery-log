import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { AppDatabase } from '../database'
import { createDeliveryBackup, parseBackup } from '../deliveryBackup'
import { createDeliveryRepository, type EarningInput } from './deliveryRepository'
import { createVehicleRepository } from './index'

let db: AppDatabase
let repo: ReturnType<typeof createDeliveryRepository>
let vehicleId: string
let n = 0
const input = (date: string, amount: number): EarningInput => ({
  vehicleId, date, service: '出前館', amount, count: null, minutes: null, distanceKm: null,
  parts: [{ service: '出前館', amount, count: null }], enteredLater: true,
})
beforeEach(async () => {
  db = new AppDatabase(`bulk-${n++}`)
  repo = createDeliveryRepository(db)
  vehicleId = (await createVehicleRepository(db).create({ vehicleType: 'motorcycle', name: '見本車' })).id
})

describe('まとめて入れる・取り消す', () => {
  it('入れた分だけを消し、ほかの記録と別の回の分は残す', async () => {
    await repo.saveEarning(input('2026-10-01', 1))
    const a = await repo.addBatch([input('2026-10-02', 2), input('2026-10-04', 3)])
    await repo.addBatch([input('2026-10-02', 4)])
    const batches = await repo.listBatches()
    expect(batches.find((b) => b.id === a)).toMatchObject({ count: 2, from: '2026-10-02', to: '2026-10-04' })
    expect((await repo.earningsByDate()).get('2026-10-02')).toHaveLength(2)
    // あとから直しても、番号は残る
    const target = (await db.earnings.toArray()).find((r) => r.amount === 2)!
    await repo.saveEarning(input('2026-10-03', 5), target.id)
    expect(await repo.removeBatch(a)).toBe(2)
    expect((await db.earnings.toArray()).map((r) => r.amount).sort()).toEqual([1, 4])
    expect(await repo.removeBatch(a)).toBe(0)
  })
  it('1つでもおかしければ、1件も入れない', async () => {
    await expect(repo.addBatch([input('2026-10-02', 2), input('2026-10-03', -1)])).rejects.toThrow()
    await expect(repo.addBatch([input('2026-10-02', 2), input('10/3', 1)])).rejects.toThrow()
    expect(await db.earnings.count()).toBe(0)
  })
  it('バックアップから戻しても、取り消せる', async () => {
    const a = await repo.addBatch(Array.from({ length: 500 }, (_, i) => input('2026-10-02', i)))
    const svc = createDeliveryBackup(db)
    const file = await svc.exportJson(false)
    await db.earnings.clear()
    await svc.restore(parseBackup(file.content))
    expect(await repo.removeBatch(a)).toBe(500)
  })
})
