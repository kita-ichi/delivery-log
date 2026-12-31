import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { AppDatabase } from './database'
import { createDeliveryBackup, parseBackup } from './deliveryBackup'
import { createExportService } from './exportService'
import * as repo from './repositories'

let db: AppDatabase
let n = 0
beforeEach(() => {
  db = new AppDatabase(`delivery-backup-test-${n++}`)
})
afterEach(async () => {
  await db.delete()
})

async function seed() {
  const v = await repo.createVehicleRepository(db).create({ vehicleType: 'motorcycle', name: 'テスト車' })
  await repo.createFuelRecordRepository(db).create({ vehicleId: v.id, date: '2026-12-01', odo: 100, fuelAmount: 5 })
  const d = repo.createDeliveryRepository(db)
  await d.saveEarning({ vehicleId: v.id, date: '2026-12-02', service: '出前館', amount: 4000, count: 8, minutes: null, distanceKm: 30.5, weather: ['雨'], temp: { max: 8.5, min: -1.2, state: 'day' }, parts: [{ service: '出前館', amount: 4000, count: 8 }] })
  await d.saveGoals({ day: 8000, week: null, month: 100000 })
  await d.saveCost({ vehicleId: v.id, name: ' 任意保険 ', cost: 45000, basis: 'month', interval: 12 })
  return v
}
const dump = async () => Object.fromEntries(await Promise.all(db.tables.map(async (t) => [t.name, await t.toArray()])))

describe('試作のバックアップ', () => {
  it('書き出して読み込むと同じ中身に戻る', async () => {
    const v = await seed()
    const svc = createDeliveryBackup(db)
    const file = await svc.exportJson(true)
    const before = await dump()
    await db.earnings.clear()
    await db.vehicles.update(v.id, { name: '変えた名前' })
    await repo.createDeliveryRepository(db).saveGoals({ day: 1, week: 1, month: 1 })
    await svc.restore(parseBackup(file.content))
    const after = await dump()
    for (const t of ['vehicles', 'fuelRecords', 'earnings', 'costItems', 'reminderRules', 'maintenanceItems']) {
      expect(after[t]).toEqual(before[t])
    }
    expect(after.costItems[0].name).toBe('任意保険')
    expect(await repo.createDeliveryRepository(db).getGoals()).toEqual({ day: 8000, week: null, month: 100000 })
  })

  it('目標の無い、前の版のファイルも読める', async () => {
    await seed()
    const { goals: _, ...before } = JSON.parse((await createDeliveryBackup(db).exportJson(false)).content)
    const parsed = parseBackup(JSON.stringify(before))
    expect(parsed.earnings).toHaveLength(1)
    expect(parsed.goals).toEqual({ day: null, week: null, month: null })
  })

  it('元のカーメンテのファイルも読める(売上は空)', async () => {
    await seed()
    const original = createExportService({
      vehicles: repo.createVehicleRepository(db),
      fuelRecords: repo.createFuelRecordRepository(db),
      maintenance: repo.createMaintenanceRepository(db),
      maintenanceItems: repo.createMaintenanceItemRepository(db),
      reminders: repo.createReminderRepository(db),
      settings: repo.createSettingsRepository(db),
    })
    const parsed = parseBackup((await original.exportBackupJson()).content)
    expect(parsed.data.fuelRecords).toHaveLength(1)
    expect(parsed.earnings).toEqual([])
  })

  it('おかしなファイルは読まない', async () => {
    await seed()
    const good = JSON.parse((await createDeliveryBackup(db).exportJson(false)).content)
    expect(() => parseBackup('x')).toThrow()
    expect(() => parseBackup('{}')).toThrow()
    expect(() => parseBackup(JSON.stringify({ ...good, schemaVersion: 99 }))).toThrow('新しい版')
    expect(() => parseBackup(JSON.stringify({ ...good, earnings: [{ ...good.earnings[0], amount: 'a' }] }))).toThrow('売上')
    expect(() => parseBackup(JSON.stringify({ ...good, costItems: [{ ...good.costItems[0], interval: 0 }] }))).toThrow('車両費')
  })

  it('途中で失敗したら元のまま残る', async () => {
    await seed()
    const svc = createDeliveryBackup(db)
    const parsed = parseBackup((await svc.exportJson(false)).content)
    const before = await dump()
    await expect(svc.restore({ ...parsed, earnings: [parsed.earnings[0], parsed.earnings[0]] })).rejects.toThrow()
    expect(await dump()).toEqual(before)
  })
})
