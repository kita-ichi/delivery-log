/**
 * その日の最高・最低気温を、気象庁のアメダスの観測データから取る。
 * 送るのは観測所の番号と日付だけ。データは約10日分しか残っていないので、それより前は手で入れる
 */
import type { DayTemp, EarningRecord } from '../types/models'

const BASE = 'https://www.jma.go.jp/bosai/amedas/'
/** 何日前まで取りに行くか */
export const TEMP_DAYS = 9

export interface TempPlace {
  code: string
  name: string
}

const DAY_MS = 86_400_000
/** 日本時間の '2026-12-31T13:10' */
const jst = (now: number): string => new Date(now + 9 * 3_600_000).toISOString().slice(0, 16)
const addDays = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)

/** 1日分がそろったか。日付が変わった直後は、まだ公開されていないので20分待つ */
const dayEnded = (date: string, now: number): boolean => jst(now) >= `${addDays(date, 1)}T00:20`

/** 気温を取りに行く記録か。手で入れたものと、1日分がそろったものは変えない */
export function needsTemp(r: Pick<EarningRecord, 'date' | 'temp'>, now: number): boolean {
  const today = jst(now).slice(0, 10)
  if (r.date > today || r.date < addDays(today, -TEMP_DAYS)) return false
  if (dayEnded(r.date, now)) return !r.temp || r.temp.state === 'sofar'
  return !r.temp && r.date === today
}

type Entries = Record<string, { maxTemp?: unknown; minTemp?: unknown }>

/** [値, 品質の印]。印が0(正常)のときだけ使う */
const valueOf = (v: unknown): number | null =>
  Array.isArray(v) && typeof v[0] === 'number' && Number.isFinite(v[0]) && v[1] === 0 ? v[0] : null

function tempOf(entry: Entries[string] | undefined, state: DayTemp['state']): DayTemp | null {
  const max = valueOf(entry?.maxTemp)
  const min = valueOf(entry?.minTemp)
  return max === null || min === null ? null : { max, min, state }
}

async function getJson<T>(path: string, fetchFn: typeof fetch): Promise<T | null> {
  const res = await fetchFn(BASE + path, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(20_000),
  })
  if (res.status === 404) return null // まだ公開されていない・もう消えた
  if (!res.ok) throw new Error(`気象庁のデータを読めません: ${res.status}`)
  return (await res.json()) as T
}

/** 取れなければ null。通信の失敗は例外 */
export async function fetchDayTemp(
  code: string,
  date: string,
  now: number,
  fetchFn: typeof fetch = fetch,
): Promise<DayTemp | null> {
  const compact = (d: string) => d.replaceAll('-', '')
  const read = (day: string, hour: number) =>
    getJson<Entries>(
      `data/point/${code}/${compact(day)}_${String(hour).padStart(2, '0')}.json`,
      fetchFn,
    )
  if (dayEnded(date, now)) {
    // 次の日の0時0分の行に、前の日の1日分が入っている
    const next = addDays(date, 1)
    return tempOf((await read(next, 0))?.[`${compact(next)}000000`], 'day')
  }
  if (jst(now).slice(0, 10) !== date) return null
  // 今日のこれまで。3時間ごとのファイルなので、始まったばかりなら1つ前も見る
  const block = Math.floor(Number(jst(now).slice(11, 13)) / 3) * 3
  for (const hour of block > 0 ? [block, block - 3] : [block]) {
    const entries = (await read(date, hour)) ?? {}
    for (const key of Object.keys(entries).sort().reverse()) {
      if (key <= `${compact(date)}000000`) continue // 0時0分の行は、前の日の分
      const temp = tempOf(entries[key], 'sofar')
      if (temp) return temp
    }
  }
  return null
}

/** 観測所の番号の頭2けた → 都道府県 */
const PREFS: Record<string, string> = {
  31: '青森', 32: '秋田', 33: '岩手', 34: '宮城', 35: '山形', 36: '福島', 40: '茨城', 41: '栃木',
  42: '群馬', 43: '埼玉', 44: '東京', 45: '千葉', 46: '神奈川', 48: '長野', 49: '山梨', 50: '静岡',
  51: '愛知', 52: '岐阜', 53: '三重', 54: '新潟', 55: '富山', 56: '石川', 57: '福井', 60: '滋賀',
  61: '京都', 62: '大阪', 63: '兵庫', 64: '奈良', 65: '和歌山', 66: '岡山', 67: '広島', 68: '島根',
  69: '鳥取', 71: '徳島', 72: '香川', 73: '愛媛', 74: '高知', 81: '山口', 82: '福岡', 83: '大分',
  84: '長崎', 85: '佐賀', 86: '熊本', 87: '宮崎', 88: '鹿児島',
}
export const prefOf = (code: string): string => {
  const head = code.slice(0, 2)
  return PREFS[head] ?? (head < '30' ? '北海道' : '沖縄')
}

/** 気温を測っている観測所だけを、都道府県ごとに */
export async function fetchPlaces(
  fetchFn: typeof fetch = fetch,
): Promise<{ pref: string; places: TempPlace[] }[]> {
  const table = await getJson<Record<string, { elems?: string; kjName?: string }>>(
    'const/amedastable.json',
    fetchFn,
  )
  const map = new Map<string, TempPlace[]>()
  for (const [code, v] of Object.entries(table ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    if (v.elems?.[0] !== '1' || !v.kjName) continue
    const pref = prefOf(code)
    map.set(pref, [...(map.get(pref) ?? []), { code, name: v.kjName }])
  }
  return [...map].map(([pref, places]) => ({ pref, places }))
}

export const fmtTemp = (t: Pick<DayTemp, 'max' | 'min'>): string =>
  `最高${t.max.toFixed(1)}℃ ・ 最低${t.min.toFixed(1)}℃`
