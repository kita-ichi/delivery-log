/** 稼働の記録を、自分の表(スプレッドシート)へ送る。毎回すべての記録を送り、表の側で見比べてそろえる */
import type { EarningPart, EarningRecord } from '../types/models'
import { partsOf } from './earningParts'

export interface SyncSettings {
  url: string
  secret: string
}

/** 送る項目。ここに無いもの(メーター・車両)は送らない */
export interface SyncRecord {
  id: string
  date: string
  startTime: string | null
  endTime: string | null
  breakMinutes: number | null
  minutes: number | null
  distanceKm: number | null
  weather: string[]
  /** 気温が無い記録では、項目ごと無い(表は空になる) */
  tempMax?: number
  tempMin?: number
  amount: number
  count: number | null
  parts: EarningPart[]
  /** 項目が無いとき、表の側は前に入ったメモをそのまま残す。空の文字なら消す */
  memo?: string
  enteredLater?: true
  updatedAt: string
}

/** この記録のメモを送るか。メモを送る設定を入れる前からある記録のメモは送らない */
export const sendsMemo = (r: Pick<EarningRecord, 'createdAt'>, memoFrom: string): boolean =>
  memoFrom !== '' && r.createdAt >= memoFrom

/**
 * 送る項目だけを1つずつ写す(記録に項目が増えても、勝手に送られない)。
 * memoFrom = メモを送る設定を入れた日時(ISO)。空ならメモは送らない
 */
export const toSyncRecord = (r: EarningRecord, memoFrom = ''): SyncRecord => ({
  id: r.id,
  date: r.date,
  startTime: r.startTime ?? null,
  endTime: r.endTime ?? null,
  breakMinutes: r.breakMinutes ?? null,
  minutes: r.minutes,
  distanceKm: r.distanceKm,
  weather: [...(r.weather ?? [])],
  ...(r.temp ? { tempMax: r.temp.max, tempMin: r.temp.min } : {}),
  amount: r.amount,
  count: r.count,
  parts: partsOf(r).map(({ service, amount, count }) => ({ service, amount, count })),
  ...(sendsMemo(r, memoFrom) ? { memo: r.memo ?? '' } : {}),
  ...(r.enteredLater ? { enteredLater: true } : {}),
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
  temp: { max: 8.5, min: -1.2, state: 'day' },
  memo: '=1+1 見本のメモの1行目\n2行目',
  createdAt: '2000-01-01T03:00:00.000Z',
  updatedAt: '2000-01-01T03:00:00.000Z',
}

/** 公開した受け取り口のURLか(作りかけ用の /dev や、表そのもののURLは不可) */
export const isSyncUrl = (url: string): boolean =>
  /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)

/** shrink = 記録が急に減ったので、表の側が止めた / old = 受け取り口が古く、メモや気温などを入れられない */
export type SyncFailure = 'old' | 'secret' | 'setup' | 'busy' | 'shrink' | 'offline' | 'rejected'

export type SyncResult =
  | { ok: true; result: 'added' | 'updated' | 'same' }
  | { ok: false; reason: SyncFailure }

/** 送る中身を全部入れられる、受け取り口の版。古い版は、知らない項目を黙って捨てる */
const neededVersion = (records: readonly SyncRecord[]): number =>
  records.some((r) => r.tempMax !== undefined)
    ? 4
    : records.some((r) => r.memo !== undefined || r.enteredLater)
      ? 3
      : 0

function parseReply(text: string, needed: number): SyncResult {
  let v: unknown
  try {
    v = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'rejected' } // Googleのエラー画面など
  }
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>
  if (o.ok === true && (o.result === 'added' || o.result === 'updated' || o.result === 'same')) {
    if (needed > (typeof o.version === 'number' ? o.version : 0)) return { ok: false, reason: 'old' }
    return { ok: true, result: o.result }
  }
  const reason = o.reason
  return {
    ok: false,
    reason:
      reason === 'secret' || reason === 'setup' || reason === 'busy' || reason === 'shrink'
        ? reason
        : 'rejected',
  }
}

/** 合言葉はURLではなく中身に入れる */
async function post(
  settings: SyncSettings,
  content: { kind: string; records: readonly SyncRecord[]; confirmShrink?: boolean },
  fetchFn: typeof fetch,
): Promise<SyncResult> {
  try {
    const res = await fetchFn(settings.url, {
      method: 'POST',
      // JSONと名乗ると、ブラウザが先に送る確認にGoogle側が答えられず止まる
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ ...content, secret: settings.secret }),
      redirect: 'follow',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      signal: AbortSignal.timeout(60_000),
    })
    return parseReply(await res.text(), neededVersion(content.records))
  } catch {
    return { ok: false, reason: 'offline' }
  }
}

/** 見本を1件送る。メモも入れる */
export const sendSample = (settings: SyncSettings, fetchFn: typeof fetch = fetch) =>
  post(settings, { kind: 'sample', records: [toSyncRecord(SAMPLE_RECORD, SAMPLE_RECORD.createdAt)] }, fetchFn)

/** 送る形にそろえた全部の記録。並びは日付順で決まる(同じ中身なら同じ文字になる) */
export const toSyncRecords = (records: readonly EarningRecord[], memoFrom = ''): SyncRecord[] =>
  records
    .map((r) => toSyncRecord(r, memoFrom))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))

/** 全部の記録を送る。confirmShrink は「記録が減ったのは正しい」と本人が確かめたときだけ */
export const sendAll = (
  settings: SyncSettings,
  records: readonly SyncRecord[],
  confirmShrink = false,
  fetchFn: typeof fetch = fetch,
) => post(settings, { kind: 'sync', records, confirmShrink }, fetchFn)
