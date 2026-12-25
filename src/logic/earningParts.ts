/** 1回の稼働の中の、サービスごとの売上(純粋関数) */
import type { EarningPart, EarningRecord } from '../types/models'

export const SERVICES = ['Uber Eats', '出前館', 'ロケットナウ', 'その他']
export const WEATHERS = ['晴れ', 'くもり', '雨', '雪', '強風']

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
