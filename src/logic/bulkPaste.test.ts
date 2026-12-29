import { describe, expect, it } from 'vitest'
import { parseBulk, type BulkOptions } from './bulkPaste'

const base: BulkOptions = { year: null, service: null, today: '2026-12-29' }
const read = (text: string, o: Partial<BulkOptions> = {}) => parseBulk(text, { ...base, ...o })
const one = (text: string, o: Partial<BulkOptions> = {}) => {
  const r = read(text, o)
  expect(r.errors).toEqual([])
  expect(r.rows).toHaveLength(1)
  return r.rows[0]
}
const reason = (text: string, o: Partial<BulkOptions> = {}) => {
  const r = read(text, o)
  expect(r.rows, text).toEqual([])
  expect(r.errors, text).toHaveLength(1)
  return r.errors[0].reason
}

describe('文で書いた行', () => {
  it('単位を頼りに、順番が違っても読む', () => {
    const want = {
      date: '2026-10-05',
      parts: [{ service: '出前館', amount: 8000, count: 10 }],
      minutes: 210,
      weather: ['雨'],
    }
    for (const s of [
      '2026/10/5 出前館 3時間半 10件 8,000円 雨',
      '2026年10月5日(月) 雨 8000円 10件 3時間30分 出前館',
      '２０２６－１０－０５　出前館　３．５時間　１０件　￥８，０００　雨',
      '・2026.10.05 出前館で210分、10件、8千円。雨',
      '20261005 出前館 3.5h 10回 0.8万円 雨',
      '令和8年10月5日 出前館 報酬8,000円 件数10件 稼働時間3時間30分 雨',
    ]) {
      expect(one(s), s).toMatchObject(want)
    }
  })
  it('書いていない項目は空のまま', () => {
    expect(one('2026/10/5 出前館 8000円')).toMatchObject({
      parts: [{ service: '出前館', amount: 8000, count: null }],
      minutes: null,
      distanceKm: null,
      weather: [],
      notes: [],
    })
    expect(one('2026/10/5 出前館 8000円')).not.toHaveProperty('startTime')
  })
  it('何社も書ける。時刻・休憩・距離も読む', () => {
    expect(
      one('2026/10/5 22:00〜1時半 休憩30分 ウーバー 3,000円 4件 ロケットナウ 1万2千円 35.5km 合計15,000円'),
    ).toMatchObject({
      parts: [
        { service: 'Uber Eats', amount: 3000, count: 4 },
        { service: 'ロケットナウ', amount: 12000, count: null },
      ],
      startTime: '22:00',
      endTime: '01:30',
      breakMinutes: 30,
      minutes: 180,
      distanceKm: 35.5,
    })
  })
  it('年や月の見出しと、日付だけの行の下を読む', () => {
    const r = read('2025年12月\n5日 出前館 1000円\n6日(土)\n出前館 2000円\nUber 3000円\n\n2026年\n1/7 出前館 100円')
    expect(r.errors).toEqual([])
    expect(r.rows.map((x) => [x.line, x.date, x.parts[0].amount])).toEqual([
      [2, '2025-12-05', 1000],
      [4, '2025-12-06', 2000],
      [5, '2025-12-06', 3000],
      [8, '2026-01-07', 100],
    ])
    expect(r.rows[2].notes[0]).toContain('同じ日')
    expect(r.rows[2].doubtful).toBe(false)
  })
  it('年と会社は、選んだときだけ補う', () => {
    expect(reason('10/5 出前館 1000円')).toContain('年')
    expect(one('10/5 出前館 1000円', { year: 2025 }).date).toBe('2025-10-05')
    expect(reason('2026/10/5 1000円 3件')).toContain('会社')
    expect(one('2026/10/5 1000円 3件', { service: 'その他' }).parts).toEqual([
      { service: 'その他', amount: 1000, count: 3 },
    ])
  })
  it('あいまいな行は、推測せずに理由を出す', () => {
    const cases: [string, string][] = [
      ['2026/10/5 出前館 10 8000', '何の数字'],
      ['2026/10/5 出前館 10件', '報酬がありません'],
      ['2026/10/5 出前館 -500円', 'マイナス'],
      ['2026/10/5 3000円 Uber 2000円 出前館', 'どの会社'],
      ['2026/10/5 出前館 1000円 2000円', '2つ'],
      ['2026/10/5 出前館 1000円 2時間 3時間', '2つ'],
      ['2026/10/5 出前館 1000円 出前館 2000円', '2回'],
      ['2026/10/5 出前館 1000円 Uber 2000円 合計4000円', '合いません'],
      ['2026/2/30 出前館 1000円', 'ない日付'],
      ['2026/12/30 出前館 1000円', '先の日付'],
      ['26/10/5 出前館 1000円', '日付が読めません'],
      ['2026/10/5〜10/11 出前館 1000円', '何日分か'],
      ['出前館 1000円', '日付が読めません'],
      ['2026/10/5', '中身がありません'],
      ['2026/10/5 出前館 1000円 25:00〜26:00', '時刻'],
      ['2026/10/5 出前館 1000円 30時間', '24時間'],
      ['2026/10/5 出前館 1000円 休憩あり30', '何の数字'],
    ]
    for (const [text, why] of cases) expect(reason(text), text).toContain(why)
  })
  it('読めない日付の下の行に、前の日付を使わない', () => {
    const r = read('2026/10/5\n出前館 1000円\n2026/2/30\n出前館 2000円')
    expect(r.rows.map((x) => x.line)).toEqual([2])
    expect(r.errors.map((x) => x.line)).toEqual([3, 4])
  })
  it('余った文字は知らせる。片方だけの時刻や合わない時刻は入れない', () => {
    expect(one('2026/10/5 出前館 1000円 渋谷').notes).toEqual(['読まなかった文字: 渋谷'])
    const r = one('2026/10/5 10:00-14:00 3時間 出前館 1000円')
    expect(r.minutes).toBe(180)
    expect(r.startTime).toBeUndefined()
    expect(r.notes[0]).toContain('合わない')
  })
})

describe('見出しのある表', () => {
  it('列の順番が違っても、見出しで読む。使わない列は知らせる', () => {
    const r = read(
      '報酬\t会社\t日付\t稼働時間\t件数\t走行距離(km)\t天気\tメモ\n' +
        '"8,000"\t出前館\t2026/10/5\t3:30\t10\t35.5\t雨のちくもり\t"一行目\n二行目"\n' +
        '¥5,000\tUber Eats\t2026/10/6 0:00:00\t2.5\t\t\t\t\n' +
        '\t\t\t\t\t\t\t\n' +
        '合計\t\t\t\t\t\t\t',
    )
    expect(r.ignoredColumns).toEqual(['メモ'])
    expect(r.rows.map((x) => [x.line, x.date, x.parts, x.minutes, x.distanceKm, x.weather])).toEqual([
      [2, '2026-10-05', [{ service: '出前館', amount: 8000, count: 10 }], 210, 35.5, ['くもり', '雨']],
      [4, '2026-10-06', [{ service: 'Uber Eats', amount: 5000, count: null }], 150, null, []],
    ])
    expect(r.errors.map((e) => e.line)).toEqual([6])
    expect(JSON.stringify(r.rows.map((x) => x.notes))).not.toContain('一行目')
  })
  it('会社ごとに列が分かれた表。0円と空の会社は入れない', () => {
    const r = read(
      '日付,稼働時間(分),Uber Eats 報酬,Uber Eats 件数,出前館 報酬,出前館 件数,合計\n' +
        '2026/10/5,240,1000,5,2000,6,3000\n2026/10/6,60,0,0,2000,,2000\n2026/10/7,60,,3,2000,1,\n2026/10/8,60,1000,1,2000,1,9999',
    )
    expect(r.rows.map((x) => [x.date, x.minutes, x.parts.map((p) => [p.service, p.amount, p.count])])).toEqual([
      ['2026-10-05', 240, [['Uber Eats', 1000, 5], ['出前館', 2000, 6]]],
      ['2026-10-06', 60, [['出前館', 2000, null]]],
    ])
    expect(r.errors.map((e) => e.reason)).toEqual([
      'Uber Eatsの報酬がありません',
      '報酬の合計が、会社ごとの数字と合いません',
    ])
  })
  it('あいまいなセルは読めない行にする', () => {
    const cases: [string, string][] = [
      ['日付,会社,時間,報酬\n2026/10/5,出前館,210,1000', '時間か分か'],
      ['日付,会社,休憩,報酬\n2026/10/5,出前館,30,1000', '時間か分か'],
      ['日付,会社,報酬\n2026/10/5,Uber・出前館,1000', '2つ以上'],
      ['日付,会社,報酬\n2026/10/5,謎の会社,1000', '分かりません'],
      ['日付,会社,報酬\n2026/10/5,出前館,約1000', '読めません'],
      ['日付,会社,報酬\n2026/10/5,出前館,-100', '読めません'],
      ['日付,会社,報酬\n2026/10/5,出前館,', '報酬がありません'],
      ['日付,会社,報酬\n10/5,出前館,1000', '年'],
      ['日付,会社,報酬,件数\n2026/10/5,出前館,"1000,3', '閉じていない'],
    ]
    for (const [text, why] of cases) expect(reason(text), text).toContain(why)
  })
  it('時刻の列を読む', () => {
    expect(
      one('日付\t開始時刻\t終了時刻\t休憩(分)\t会社\t売上(円)\n2026/10/5\t9:05\t12:35\t30\t出前館\t1000'),
    ).toMatchObject({ startTime: '09:05', endTime: '12:35', breakMinutes: 30, minutes: 180 })
  })
})

describe('抜けと二重', () => {
  it('たくさんの行でも、1行ずつ必ず rows か errors のどちらかに入る', () => {
    const lines = Array.from({ length: 3000 }, (_, i) => {
      const d = new Date(Date.UTC(2018, 0, 1 + i)).toISOString().slice(0, 10)
      return i % 100 === 99 ? `${d} 出前館 ${i}` : `${d} 出前館 ${i + 1}円 ${i % 30}件`
    })
    const r = read(lines.join('\r\n'))
    expect(r.rows).toHaveLength(2970)
    expect(r.errors).toHaveLength(30)
    expect([...r.rows, ...r.errors].map((x) => x.line).sort((a, b) => a - b)).toEqual(lines.map((_, i) => i + 1))
    for (const x of r.rows) expect(x.parts[0].amount).toBe(x.line)
  })
  it('同じ内容の行は疑いの印、同じ日の別の行は知らせるだけ', () => {
    const r = read('2026/10/5 出前館 1000円\n2026/10/5 出前館 1000円\n2026/10/5 出前館 2000円')
    expect(r.rows.map((x) => x.doubtful)).toEqual([false, true, false])
    expect(r.rows[1].notes[0]).toContain('1行目と同じ')
  })
  it('空の文は何も返さない', () => {
    expect(read(' \n\n')).toEqual({ rows: [], errors: [], ignoredColumns: [] })
  })
})
