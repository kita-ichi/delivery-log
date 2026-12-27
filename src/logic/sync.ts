/** 稼働の記録を、自分の表(スプレッドシート)へ送る。今は見本1件のテストだけ */
import type { EarningPart, EarningRecord } from '../types/models'
import { partsOf } from './earningParts'

export interface SyncSettings {
  url: string
  secret: string
}

/** 送る項目。ここに無いもの(メモ・メーター・車両)は送らない */
export interface SyncRecord {
  id: string
  date: string
  startTime: string | null
  endTime: string | null
  breakMinutes: number | null
  minutes: number | null
  distanceKm: number | null
  weather: string[]
  amount: number
  count: number | null
  parts: EarningPart[]
  updatedAt: string
}

/** 送る項目だけを1つずつ写す(記録に項目が増えても、勝手に送られない) */
export const toSyncRecord = (r: EarningRecord): SyncRecord => ({
  id: r.id,
  date: r.date,
  startTime: r.startTime ?? null,
  endTime: r.endTime ?? null,
  breakMinutes: r.breakMinutes ?? null,
  minutes: r.minutes,
  distanceKm: r.distanceKm,
  weather: [...(r.weather ?? [])],
  amount: r.amount,
  count: r.count,
  parts: partsOf(r).map(({ service, amount, count }) => ({ service, amount, count })),
  updatedAt: r.updatedAt,
})

/** テスト用の作りものの記録 */
export const SAMPLE_RECORD: EarningRecord = {
  id: 'sample-1',
  vehicleId: 'sample-vehicle',
  date: '2000-01-01',
  service: 'Uber Eats・出前館',
  amount: 300,
  count: 3,
  minutes: 90,
  distanceKm: 12.3,
  startOdo: 100,
  endOdo: 112.3,
  startTime: '10:00',
  endTime: '12:00',
  breakMinutes: 30,
  parts: [
    { service: 'Uber Eats', amount: 100, count: 1 },
    { service: '出前館', amount: 200, count: 2 },
  ],
  weather: ['晴れ', 'くもり'],
  memo: '送られないはずのメモ',
  createdAt: '2000-01-01T03:00:00.000Z',
  updatedAt: '2000-01-01T03:00:00.000Z',
}

/** 公開した受け取り口のURLか(作りかけ用の /dev や、表そのもののURLは不可) */
export const isSyncUrl = (url: string): boolean =>
  /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)

export type SyncResult =
  | { ok: true; result: 'added' | 'updated' }
  | { ok: false; reason: 'secret' | 'setup' | 'busy' | 'offline' | 'rejected' }

function parseReply(text: string): SyncResult {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'rejected' } // Googleのエラー画面など
  }
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>
  if (o.ok === true && (o.result === 'added' || o.result === 'updated')) {
    return { ok: true, result: o.result }
  }
  const reason = o.reason
  return {
    ok: false,
    reason: reason === 'secret' || reason === 'setup' || reason === 'busy' ? reason : 'rejected',
  }
}

/** 見本を1件送る。合言葉はURLではなく中身に入れる */
export async function sendSample(
  settings: SyncSettings,
  fetchFn: typeof fetch = fetch,
): Promise<SyncResult> {
  try {
    const res = await fetchFn(settings.url, {
      method: 'POST',
      // JSONと名乗ると、ブラウザが先に送る確認にGoogle側が答えられず止まる
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ secret: settings.secret, records: [toSyncRecord(SAMPLE_RECORD)] }),
      redirect: 'follow',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    })
    return parseReply(await res.text())
  } catch {
    return { ok: false, reason: 'offline' }
  }
}
