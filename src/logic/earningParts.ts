/** 1回の稼働の中の、サービスごとの売上(純粋関数) */
import type { EarningPart, EarningRecord } from '../types/models'

export const SERVICES = ['Uber Eats', '出前館', 'ロケットナウ', 'その他']
export const WEATHERS = ['晴れ', 'くもり', '雨', '雪']

/** 内訳を持たない古い記録は、1サービスの記録として読む */
export const partsOf = (r: EarningRecord): EarningPart[] =>
  r.parts ?? [{ service: r.service, amount: r.amount, count: r.count }]

/** 内訳から合計を作る。件数は1つでも未入力なら合計も未入力(少ない件数で割らないため) */
export function totalParts(parts: readonly EarningPart[]) {
  return {
    service: parts.map((p) => p.service).join('・'),
    amount: parts.reduce((t, p) => t + p.amount, 0),
    count: parts.some((p) => p.count === null)
      ? null
      : parts.reduce((t, p) => t + (p.count ?? 0), 0),
  }
}

/** 時給(売上 ÷ 休憩を除いた稼働時間)。時間が無ければ null */
export const perHour = (amount: number, minutes: number | null): number | null =>
  minutes !== null && minutes > 0 ? amount / (minutes / 60) : null

/** 1件あたりの単価。件数が無ければ null */
export const perOrder = (amount: number, count: number | null): number | null =>
  count !== null && count > 0 ? amount / count : null

export interface EarningRates {
  hourly: number | null
  perOrder: number | null
}

const sum = (list: readonly number[]) => list.reduce((t, n) => t + n, 0)

/** 件数の入っている内訳だけで出した、1件の単価 */
function averagePerOrder(parts: readonly EarningPart[]): number | null {
  const counted = parts.filter((p) => p.count !== null)
  return perOrder(sum(counted.map((p) => p.amount)), sum(counted.map((p) => p.count ?? 0)))
}

/** まとめた時給と単価。時間・件数が未入力の記録は、その計算からだけ外す */
export function earningRates(records: readonly EarningRecord[]): EarningRates {
  const timed = records.filter((r) => r.minutes !== null)
  return {
    hourly: perHour(sum(timed.map((r) => r.amount)), sum(timed.map((r) => r.minutes ?? 0))),
    perOrder: averagePerOrder(records.flatMap(partsOf)),
  }
}

/** そのサービスの1件の単価(同時に使った稼働の分も入る) */
export const servicePerOrder = (
  records: readonly EarningRecord[],
  service: string,
): number | null => averagePerOrder(records.flatMap(partsOf).filter((p) => p.service === service))

/** サービスごとの合計。売上の多い順 */
export function sumByService(records: readonly EarningRecord[]): EarningPart[] {
  const groups = new Map<string, EarningPart[]>()
  for (const p of records.flatMap(partsOf)) {
    groups.set(p.service, [...(groups.get(p.service) ?? []), p])
  }
  return [...groups]
    .map(([service, parts]) => ({ ...totalParts(parts), service }))
    .sort((a, b) => b.amount - a.amount)
}
