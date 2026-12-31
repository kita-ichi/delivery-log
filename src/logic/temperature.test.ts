import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { AppDatabase } from '../db/database'
import { createDeliveryRepository } from '../db/repositories/deliveryRepository'
import { fetchDayTemp, fetchPlaces, needsTemp, prefOf } from './temperature'

/** 日本時間で書いた時刻 */
const at = (s: string) => Date.parse(`${s}:00+09:00`)
const row = (max: unknown, min: unknown) => ({ maxTemp: [max, 0], minTemp: [min, 0] })
const serving = (files: Record<string, unknown>) =>
  vi.fn<typeof fetch>(async (url) => {
    const key = Object.keys(files).find((k) => String(url).endsWith(k))
    return key ? new Response(JSON.stringify(files[key])) : new Response('', { status: 404 })
  })

describe('needsTemp', () => {
  const auto = { max: 1, min: 0, state: 'sofar' } as const
  it('今日の分と、9日前までの分だけ取る', () => {
    const now = at('2026-12-31T22:00')
    const need = (date: string) => needsTemp({ date }, now)
    expect([need('2026-12-31'), need('2026-12-22'), need('2026-12-21'), need('2027-01-01')]).toEqual([true, true, false, false])
  })
  it('途中までの分は、日付が変わって20分たったら取り直す', () => {
    const r = { date: '2026-12-31', temp: auto }
    expect(needsTemp(r, at('2026-12-31T23:59'))).toBe(false)
    expect(needsTemp(r, at('2027-01-01T00:19'))).toBe(false)
    expect(needsTemp(r, at('2027-01-01T00:20'))).toBe(true)
    expect(needsTemp({ date: '2026-12-31' }, at('2027-01-01T00:10'))).toBe(false)
  })
  it('手で入れた分と、1日分がそろった分は変えない', () => {
    for (const state of ['hand', 'day'] as const) {
      expect(needsTemp({ date: '2026-12-30', temp: { ...auto, state } }, at('2026-12-31T12:00'))).toBe(false)
    }
  })
})

describe('fetchDayTemp', () => {
  it('終わった日は、次の日の0時0分の行を使う(年をまたいでも)', async () => {
    const f = serving({ '44132/20270101_00.json': { '20270101000000': row(7.4, -1.2), '20270101001000': row(3, 2) } })
    expect(await fetchDayTemp('44132', '2026-12-31', at('2027-01-01T09:00'), f)).toEqual({ max: 7.4, min: -1.2, state: 'day' })
  })
  it('今日は、いちばん新しい行を使う。0時0分の行(前の日の分)は使わない', async () => {
    const f = serving({
      '20261231_12.json': { '20261231120000': row(6.8, 4.1), '20261231131000': row(7.4, 4.1), '20261231132000': row(null, null) },
      '20261231_00.json': { '20261231000000': row(11.4, 2.3) },
    })
    expect(await fetchDayTemp('44132', '2026-12-31', at('2026-12-31T13:25'), f)).toEqual({ max: 7.4, min: 4.1, state: 'sofar' })
    expect(await fetchDayTemp('44132', '2026-12-31', at('2026-12-31T15:02'), f)).toMatchObject({ max: 7.4 })
    expect(await fetchDayTemp('44132', '2026-12-31', at('2026-12-31T00:05'), f)).toBeNull()
  })
  it('無いとき・印が正常でないときは null、通信の失敗は例外', async () => {
    const now = at('2026-12-31T09:00')
    expect(await fetchDayTemp('44132', '2026-12-30', now, serving({}))).toBeNull()
    const bad = serving({ '20261231_00.json': { '20261231000000': { maxTemp: [11, 4], minTemp: [2, 0] } } })
    expect(await fetchDayTemp('44132', '2026-12-30', now, bad)).toBeNull()
    const down = vi.fn<typeof fetch>(async () => new Response('', { status: 503 }))
    await expect(fetchDayTemp('44132', '2026-12-30', now, down)).rejects.toThrow()
  })
})

it('観測所は、気温を測っている所だけを都道府県ごとに出す', async () => {
  const f = serving({
    'amedastable.json': {
      '44126': { elems: '01000000', kjName: '雨だけ' },
      '44132': { elems: '11111111', kjName: '東京' },
      '11016': { elems: '11111111', kjName: '稚内' },
    },
  })
  expect(await fetchPlaces(f)).toEqual([
    { pref: '北海道', places: [{ code: '11016', name: '稚内' }] },
    { pref: '東京', places: [{ code: '44132', name: '東京' }] },
  ])
  expect(prefOf('91197')).toBe('沖縄')
})

it('気温を入れても、手で入れた分・ほかの日・更新日時は変わらない', async () => {
  const db = new AppDatabase('temp-test')
  const d = createDeliveryRepository(db)
  const base = { vehicleId: 'v', service: 'x', amount: 1, count: null, minutes: null, distanceKm: null }
  await d.saveEarning({ ...base, date: '2026-12-30' })
  await d.saveEarning({ ...base, date: '2026-12-30', temp: { max: 9, min: 1, state: 'hand' } })
  await d.saveEarning({ ...base, date: '2026-12-29' })
  const before = await db.earnings.toArray()
  expect(await d.fillTemp('2026-12-30', { max: 11.4, min: 2.3, state: 'sofar' })).toBe(1)
  expect(await d.fillTemp('2026-12-30', { max: 11.5, min: 2, state: 'day' })).toBe(1)
  expect(await d.fillTemp('2026-12-30', { max: 0, min: 0, state: 'day' })).toBe(0)
  const target = before.find((r) => r.date === '2026-12-30' && !r.temp)!
  expect(await db.earnings.toArray()).toEqual(
    before.map((r) => (r.id === target.id ? { ...r, temp: { max: 11.5, min: 2, state: 'day' } } : r)),
  )
  await expect(d.saveEarning({ ...base, date: '2026-12-30', temp: { max: 1, min: 2, state: 'hand' } })).rejects.toThrow()
  await db.delete()
})
