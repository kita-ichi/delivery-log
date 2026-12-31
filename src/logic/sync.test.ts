import { describe, expect, it, vi } from 'vitest'
import { SAMPLE_RECORD, isSyncUrl, sendAll, sendSample, toSyncRecord, toSyncRecords } from './sync'

const settings = { url: 'https://script.google.com/macros/s/AbC_1-2/exec', secret: 'himitsu' }
const replying = (text: string) =>
  vi.fn<typeof fetch>(async () => new Response(text, { status: 200 }))

describe('toSyncRecord', () => {
  it('決めた項目だけを写し、メーター・車両は送らない。メモは設定を入れるまで送らない', () => {
    expect(Object.keys(toSyncRecord(SAMPLE_RECORD)).sort()).toEqual(
      [
        'amount', 'breakMinutes', 'count', 'date', 'distanceKm', 'endTime', 'id', 'minutes',
        'parts', 'startTime', 'tempMax', 'tempMin', 'updatedAt', 'weather',
      ].sort(),
    )
  })
  it('メモは、設定を入れたあとに作った記録の分だけ送る。空なら空の文字', () => {
    const at = '2026-12-29T10:00:00.000Z'
    const memo = '雨が強い\n「長い」日だった'
    const before = { ...SAMPLE_RECORD, memo, createdAt: '2026-12-29T09:59:59.999Z', updatedAt: '2026-12-30T00:00:00.000Z' }
    expect(toSyncRecord(before, at)).not.toHaveProperty('memo')
    expect(toSyncRecord({ ...before, createdAt: at }, at).memo).toBe(memo)
    expect(toSyncRecord({ ...before, createdAt: at, memo: undefined }, at).memo).toBe('')
    expect(toSyncRecord({ ...before, createdAt: at })).not.toHaveProperty('memo')
  })
  it('内訳や時刻の無い古い記録も送れる形になる', () => {
    const { parts: _p, startTime: _s, endTime: _e, breakMinutes: _b, weather: _w, ...old } = SAMPLE_RECORD
    const r = toSyncRecord({ ...old, service: '出前館' })
    expect(r.parts).toEqual([{ service: '出前館', amount: 300, count: 3 }])
    expect([r.startTime, r.endTime, r.breakMinutes, r.weather]).toEqual([null, null, null, []])
  })
})

describe('isSyncUrl', () => {
  it('公開した受け取り口だけを通す', () => {
    expect(isSyncUrl(settings.url)).toBe(true)
    for (const bad of [
      '',
      'https://script.google.com/macros/s/AbC/dev',
      'https://docs.google.com/spreadsheets/d/AbC/edit',
      'http://script.google.com/macros/s/AbC/exec',
      'https://example.com/?https://script.google.com/macros/s/AbC/exec',
      'https://script.google.com/macros/s/AbC/exec?secret=x',
    ]) {
      expect(isSyncUrl(bad), bad).toBe(false)
    }
  })
})

describe('sendSample', () => {
  it('見本1件だけを送り、合言葉はURLに入れない', async () => {
    const f = replying('{"ok":true,"result":"added","version":4}')
    expect(await sendSample(settings, f)).toEqual({ ok: true, result: 'added' })
    const [url, init] = f.mock.calls[0]
    const body = String(init?.body)
    expect(url).toBe(settings.url)
    expect(JSON.parse(body).records[0].memo).toBe(SAMPLE_RECORD.memo)
    expect(JSON.parse(body).secret).toBe('himitsu')
    expect(JSON.parse(body).records.map((r: { id: string }) => r.id)).toEqual(['sample-1'])
  })
  it('メモを捨てる古い受け取り口は、成功にしない', async () => {
    const f = replying('{"ok":true,"result":"updated"}')
    expect(await sendSample(settings, f)).toEqual({ ok: false, reason: 'old' })
  })
  it('「あとから入力」の印も送り、古い受け取り口なら成功にしない', async () => {
    const list = toSyncRecords([{ ...SAMPLE_RECORD, temp: undefined, enteredLater: true }])
    expect(list[0].enteredLater).toBe(true)
    expect(list[0]).not.toHaveProperty('memo')
    const reply = (v: string) => replying(`{"ok":true,"result":"updated"${v}}`)
    expect(await sendAll(settings, list, false, reply(''))).toEqual({ ok: false, reason: 'old' })
    expect((await sendAll(settings, list, false, reply(',"version":3'))).ok).toBe(true)
  })
  it('気温も送り、気温を捨てる古い受け取り口なら成功にしない', async () => {
    const list = toSyncRecords([SAMPLE_RECORD])
    expect(list[0]).toMatchObject({ tempMax: 8.5, tempMin: -1.2 })
    const reply = (v: number) => replying(`{"ok":true,"result":"updated","version":${v}}`)
    expect(await sendAll(settings, list, false, reply(3))).toEqual({ ok: false, reason: 'old' })
    expect((await sendAll(settings, list, false, reply(4))).ok).toBe(true)
    // 気温の無い記録だけなら、今までの受け取り口のままでよい
    const none = toSyncRecords([{ ...SAMPLE_RECORD, temp: undefined }])
    expect(none[0]).not.toHaveProperty('tempMax')
    expect((await sendAll(settings, none, false, reply(3))).ok).toBe(true)
  })
  it('断られた理由を返す', async () => {
    for (const reason of ['secret', 'setup', 'busy', 'shrink'] as const) {
      expect(await sendSample(settings, replying(JSON.stringify({ ok: false, reason })))).toEqual({
        ok: false,
        reason,
      })
    }
  })
  it('Googleのエラー画面や知らない返事は、成功にしない', async () => {
    for (const text of ['<html>error</html>', 'null', '{"ok":true}', '{"ok":false,"reason":"bad"}']) {
      expect(await sendSample(settings, replying(text))).toEqual({ ok: false, reason: 'rejected' })
    }
  })
  it('つながらないときは offline', async () => {
    const f = vi.fn<typeof fetch>(async () => {
      throw new TypeError('Failed to fetch')
    })
    expect(await sendSample(settings, f)).toEqual({ ok: false, reason: 'offline' })
  })
})

describe('sendAll', () => {
  const list = [
    { ...SAMPLE_RECORD, id: 'b', date: '2026-12-02' },
    { ...SAMPLE_RECORD, id: 'a', date: '2026-12-02' },
    { ...SAMPLE_RECORD, id: 'c', date: '2026-12-01' },
  ]
  it('並びが違っても同じ中身になる', () => {
    expect(toSyncRecords(list).map((r) => r.id)).toEqual(['c', 'a', 'b'])
    expect(toSyncRecords([...list].reverse())).toEqual(toSyncRecords(list))
  })
  it('全部の記録を送る。減ったことの確認は、頼んだときだけ付く', async () => {
    const f = replying('{"ok":true,"result":"same","version":4}')
    expect(await sendAll(settings, toSyncRecords(list), false, f)).toEqual({ ok: true, result: 'same' })
    await sendAll(settings, [], true, f)
    const bodies = f.mock.calls.map(([, init]) => JSON.parse(String(init?.body)))
    expect(bodies[0]).toMatchObject({ kind: 'sync', confirmShrink: false })
    expect(bodies[0].records).toHaveLength(3)
    expect(JSON.stringify(bodies[0])).not.toContain('メモ')
    expect(bodies[1]).toMatchObject({ records: [], confirmShrink: true })
  })
})
