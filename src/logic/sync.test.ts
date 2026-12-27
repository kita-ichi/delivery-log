import { describe, expect, it, vi } from 'vitest'
import { SAMPLE_RECORD, isSyncUrl, sendSample, toSyncRecord } from './sync'

const settings = { url: 'https://script.google.com/macros/s/AbC_1-2/exec', secret: 'himitsu' }
const replying = (text: string) =>
  vi.fn<typeof fetch>(async () => new Response(text, { status: 200 }))

describe('toSyncRecord', () => {
  it('決めた項目だけを写し、メモ・メーター・車両は送らない', () => {
    expect(Object.keys(toSyncRecord(SAMPLE_RECORD)).sort()).toEqual(
      [
        'amount', 'breakMinutes', 'count', 'date', 'distanceKm', 'endTime', 'id', 'minutes',
        'parts', 'startTime', 'updatedAt', 'weather',
      ].sort(),
    )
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
  it('見本1件だけを送り、合言葉はURLに入れず、メモは中身に無い', async () => {
    const f = replying('{"ok":true,"result":"added"}')
    expect(await sendSample(settings, f)).toEqual({ ok: true, result: 'added' })
    const [url, init] = f.mock.calls[0]
    const body = String(init?.body)
    expect(url).toBe(settings.url)
    expect(body).not.toContain('メモ')
    expect(JSON.parse(body).secret).toBe('himitsu')
    expect(JSON.parse(body).records.map((r: { id: string }) => r.id)).toEqual(['sample-1'])
  })
  it('断られた理由を返す', async () => {
    for (const reason of ['secret', 'setup', 'busy'] as const) {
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
