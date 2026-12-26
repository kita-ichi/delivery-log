import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { AppDatabase } from '../database'
import { createDeliveryRepository } from './deliveryRepository'
import { createFuelRecordRepository } from './fuelRecordRepository'
import { createReminderRepository } from './reminderRepository'
import { createVehicleRepository } from './vehicleRepository'

it('稼働を終えると印が消え、整備のお知らせが終わりのメーターを使う', async () => {
  const db = new AppDatabase('shift-test')
  const v = await createVehicleRepository(db).create({ vehicleType: 'motorcycle', name: 'x' })
  await createFuelRecordRepository(db).create({ vehicleId: v.id, date: '2026-12-01', odo: 1000, fuelAmount: 5 })
  const d = createDeliveryRepository(db)
  const odo = async () => (await createReminderRepository(db).evaluateForVehicle(v.id)).currentOdo
  await d.startShift({ vehicleId: v.id, date: '2026-12-02', startTime: '11:00', startOdo: 1000 })
  expect((await d.getActiveShift())?.startOdo).toBe(1000)
  await d.setBreak(true, 0)
  expect((await d.getActiveShift())?.breakStartedAt).toBe(0)
  await d.setBreak(false, 600000)
  expect(await d.getActiveShift()).toMatchObject({ startOdo: 1000, breakMs: 600000 })
  const base = { vehicleId: v.id, service: 'x', amount: 1, count: null, minutes: null, distanceKm: 40 }
  await expect(d.saveEarning({ ...base, date: '2026-12-02', amount: -1 }, undefined, true)).rejects.toThrow()
  expect(await d.getActiveShift()).not.toBeNull()
  await d.saveEarning({ ...base, date: '2026-12-02', startOdo: 1000, endOdo: 1040 }, undefined, true)
  expect(await d.getActiveShift()).toBeNull()
  expect(await d.setBreak(true)).toBeNull() // 稼働中でなければ何も残さない
  expect(await d.getActiveShift()).toBeNull()
  expect(await odo()).toBe(1040)
  await createFuelRecordRepository(db).create({ vehicleId: v.id, date: '2026-12-03', odo: 1050, fuelAmount: 5 })
  expect(await odo()).toBe(1050)
  await db.delete()
})
