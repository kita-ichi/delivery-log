/**
 * 過去の稼働を、貼り付けた文からまとめて読み取る(純粋関数)。1行 = 1回の稼働。
 * 1行目に見出しのある表と、「12/1 出前館 3時間 10件 8,000円」のような文の両方を読む。
 * 推測で埋めない。はっきり読めない行は、理由を付けて errors に入れる(黙って捨てない)
 */
import type { EarningPart } from '../types/models'
import { shiftMinutes } from './shift'

export interface BulkRow {
  /** 貼った文の何行目か(1から) */
  line: number
  source: string
  date: string
  parts: EarningPart[]
  minutes: number | null
  distanceKm: number | null
  startTime?: string
  endTime?: string
  breakMinutes?: number
  weather: string[]
  /** 保存の前に見てほしいこと */
  notes: string[]
  /** 二重などの疑いがあり、最初はチェックを外しておく */
  doubtful: boolean
}

export interface BulkError {
  line: number
  source: string
  reason: string
}

export interface BulkResult {
  rows: BulkRow[]
  errors: BulkError[]
  /** 表の中で、使わない列の見出し */
  ignoredColumns: string[]
}

export interface BulkOptions {
  /** 年が書いていない日付の年。null なら、その行は読めない扱い */
  year: number | null
  /** 会社が書いていない行の会社。null なら、その行は読めない扱い */
  service: string | null
  /** 'YYYY-MM-DD'。これより先の日付は読めない扱い */
  today: string
}

class Unreadable extends Error {}

const COMPANIES: [RegExp, string][] = [
  [/^(?:uber\s*eats|ubereats|uber|ウーバー\s*イーツ|ウーバー)/i, 'Uber Eats'],
  [/^出前館/, '出前館'],
  [/^(?:ロケット\s*ナウ|ロケナウ|rocket\s*now)/i, 'ロケットナウ'],
  [/^(?:その他|menu|メニュー|wolt|ウォルト)/i, 'その他'],
]
const WEATHER: [RegExp, string][] = [
  [/^(?:晴れ|晴)/, '晴れ'],
  [/^(?:くもり|曇り|曇)/, 'くもり'],
  [/^雨/, '雨'],
  [/^雪/, '雪'],
]
const NUM = String.raw`(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+(?:\.\d+)?)`
const TIME = String.raw`(\d{1,2})(?::(\d{2})(?::\d{2})?|時(?:(半)|(\d{1,2})分)?(?!間))`
const RANGE = new RegExp(`^${TIME}\\s*(?:-|~|〜|–|ー|から)\\s*${TIME}(?:まで)?`)
const HOURS = /^(\d+(?:\.\d+)?)\s*(?:時間|h(?![a-z]))\s*(?:(半)|(\d{1,2})\s*分)?/i
const MINUTES = /^(\d+)\s*分/
const MONEY = new RegExp(
  `^(?:¥\\s*(${NUM})\\s*円?|(?=\\d)(?:(\\d+(?:\\.\\d+)?)万)?(?:(\\d+)千)?(${NUM})?\\s*円)`,
)

const toNum = (s: string) => Number(s.replace(/,/g, ''))
const pad = (n: number) => String(n).padStart(2, '0')
/** 全角の数字や記号を半角にそろえる。円記号の代わりの \ もそろえる */
const normalize = (s: string) => s.normalize('NFKC').replace(/\\/g, '¥').replace(/−/g, '-').trim()

function makeDate(y: number, m: number, d: number, today: string): string {
  const t = new Date(Date.UTC(y, m - 1, d))
  if (y < 2000 || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) {
    throw new Unreadable('ない日付です')
  }
  const date = `${y}-${pad(m)}-${pad(d)}`
  if (date > today) throw new Unreadable('今日より先の日付です。年を確かめてください')
  return date
}

interface Heading {
  year: number | null
  month: number | null
}

/** 行の頭の日付を読む。無ければ null */
function takeDate(s: string, head: Heading, o: BulkOptions): { date: string; rest: string } | null {
  let m: RegExpExecArray | null
  let ymd: [number, number, number] | null = null
  const year = () => {
    const y = head.year ?? o.year
    if (y === null) throw new Unreadable('年が書いてありません。上で年を選んでください')
    return y
  }
  if ((m = /^(\d{4})\s*[/\-.年]\s*(\d{1,2})\s*[/\-.月]\s*(\d{1,2})(?!\d)日?/.exec(s))) {
    ymd = [+m[1], +m[2], +m[3]]
  } else if ((m = /^令和\s*(\d+|元)年\s*(\d{1,2})月\s*(\d{1,2})日/.exec(s))) {
    ymd = [2018 + (m[1] === '元' ? 1 : +m[1]), +m[2], +m[3]]
  } else if ((m = /^(20\d{2})(\d{2})(\d{2})(?![\d,.円件分]|\s*円)/.exec(s))) {
    ymd = [+m[1], +m[2], +m[3]]
  } else if ((m = /^(\d{1,2})(?:\/(\d{1,2})(?![\d/])|月\s*(\d{1,2})日)/.exec(s))) {
    ymd = [year(), +m[1], +(m[2] ?? m[3])]
  } else if (head.month !== null && (m = /^(\d{1,2})日(?!間)/.exec(s))) {
    ymd = [year(), head.month, +m[1]]
  }
  if (!m || !ymd) return null
  const rest = s
    .slice(m[0].length)
    // 曜日と、表から来た 0:00:00
    .replace(/^\s*0?0:00(?::00)?(?=\s|$)/, '')
    .replace(/^\s*(?:\([月火水木金土日祝・]+\)|[月火水木金土日]曜日?|[月火水木金土日](?=\s|$))/, '')
    .trim()
  if (/^(?:-|~|〜|–|から)\s*\d{1,4}(?:[/月.]|日)/.test(rest)) {
    throw new Unreadable('何日分かをまとめた行は入れられません。1日ずつに分けてください')
  }
  return { date: makeDate(...ymd, o.today), rest }
}

const timeOf = (h: string, m?: string, half?: string, min?: string): string => {
  const hour = Number(h)
  const minute = half ? 30 : Number(m ?? min ?? 0)
  if (hour > 23 || minute > 59) throw new Unreadable('時刻が読めません(0:00〜23:59で書いてください)')
  return `${pad(hour)}:${pad(minute)}`
}

/** 文の頭にある長さ(分)。無ければ null */
function takeDuration(s: string): { minutes: number; length: number } | null {
  const h = HOURS.exec(s)
  if (h) {
    return {
      minutes: Math.round(Number(h[1]) * 60) + (h[2] ? 30 : Number(h[3] ?? 0)),
      length: h[0].length,
    }
  }
  const m = MINUTES.exec(s)
  return m ? { minutes: Number(m[1]), length: m[0].length } : null
}

const companyAt = (s: string) => {
  for (const [re, name] of COMPANIES) {
    const m = re.exec(s)
    if (m) return { name, length: m[0].length }
  }
  return null
}

interface Draft {
  parts: { service: string; amount: number | null; count: number | null }[]
  minutes: number | null
  start: string | null
  end: string | null
  rest: number | null
  distanceKm: number | null
  weather: string[]
  notes: string[]
  doubtful: boolean
}
const newDraft = (): Draft => ({
  parts: [],
  minutes: null,
  start: null,
  end: null,
  rest: null,
  distanceKm: null,
  weather: [],
  notes: [],
  doubtful: false,
})

/** 集めた項目を確かめて、1行の記録にする */
function build(d: Draft, line: number, source: string, date: string): BulkRow {
  if (d.parts.length === 0) throw new Unreadable('会社が書いてありません')
  if (new Set(d.parts.map((p) => p.service)).size !== d.parts.length) {
    throw new Unreadable('同じ会社が2回出てきます。行を分けてください')
  }
  const parts = d.parts.map((p): EarningPart => {
    if (p.amount === null) throw new Unreadable(`${p.service}の報酬がありません`)
    if (!Number.isInteger(p.amount)) throw new Unreadable('報酬が円の単位で読めません')
    if (p.count !== null && !Number.isInteger(p.count)) throw new Unreadable('件数が読めません')
    return { service: p.service, amount: p.amount, count: p.count }
  })
  const notes = [...d.notes]
  let times: Pick<BulkRow, 'startTime' | 'endTime' | 'breakMinutes'> = {}
  let minutes = d.minutes
  if (d.start !== null && d.end !== null) {
    const auto = shiftMinutes(d.start, d.end, d.rest ?? 0)
    if (minutes === null || auto === minutes) {
      minutes = auto
      times = { startTime: d.start, endTime: d.end, ...(d.rest ? { breakMinutes: d.rest } : {}) }
    } else notes.push('時刻と稼働時間が合わないので、稼働時間だけ入れます')
  } else {
    if (d.start !== null || d.end !== null) notes.push('時刻が片方だけなので、時刻は入れません')
    if (d.rest) notes.push('時刻がないので、休憩は入れません')
  }
  if (minutes !== null && (minutes <= 0 || minutes > 1440)) {
    throw new Unreadable('稼働時間が0分以下か、24時間を超えています')
  }
  const weather = WEATHER.map(([, w]) => w).filter((w) => d.weather.includes(w))
  return { line, source, date, parts, minutes, distanceKm: d.distanceKm, ...times, weather, notes, doubtful: d.doubtful }
}

const once = (old: unknown, what: string) => {
  if (old !== null) throw new Unreadable(`${what}が2つあります。行を分けてください`)
}

/** 日付のあとの文を読む */
function readText(text: string, o: BulkOptions): Draft {
  const d = newDraft()
  /** 会社の名前より前に出てきた金額と件数 */
  const early: { amount: number | null; count: number | null } = { amount: null, count: null }
  const total: { amount: number | null; count: number | null } = { amount: null, count: null }
  let unread = ''
  let isTotal = false
  let s = text
  const put = (key: 'amount' | 'count', value: number) => {
    const target = isTotal ? total : (d.parts[d.parts.length - 1] ?? early)
    once(target[key], key === 'amount' ? '金額' : '件数')
    target[key] = value
  }
  while (s !== '') {
    let m: RegExpExecArray | null
    let used: number
    const company = companyAt(s)
    const weather = WEATHER.find(([re]) => re.test(s))
    if ((m = /^[\s,、。・:;|/+&()[\]「」]+/.exec(s))) used = m[0].length
    else if ((m = /^休憩(?:時間)?\s*[:は]?\s*(?=\d)/.exec(s))) {
      const t = takeDuration(s.slice(m[0].length))
      if (!t) throw new Unreadable('休憩の時間が読めません(「休憩30分」のように書いてください)')
      once(d.rest, '休憩')
      d.rest = t.minutes
      used = m[0].length + t.length
    } else if ((m = RANGE.exec(s))) {
      once(d.start, '時刻')
      d.start = timeOf(m[1], m[2], m[3], m[4])
      d.end = timeOf(m[5], m[6], m[7], m[8])
      used = m[0].length
    } else if ((m = MONEY.exec(s))) {
      put(
        'amount',
        m[1] !== undefined
          ? toNum(m[1])
          : Math.round(Number(m[2] ?? 0) * 10000) + Number(m[3] ?? 0) * 1000 + toNum(m[4] ?? '0'),
      )
      used = m[0].length
    } else if ((m = /^(\d+)\s*[件回]/.exec(s))) {
      put('count', Number(m[1]))
      used = m[0].length
    } else if ((m = /^(\d+(?:\.\d+)?)\s*(?:km|キロ(?:メートル)?)/i.exec(s))) {
      once(d.distanceKm, '距離')
      d.distanceKm = Number(m[1])
      used = m[0].length
    } else if (takeDuration(s)) {
      const t = takeDuration(s)!
      once(d.minutes, '稼働時間')
      d.minutes = t.minutes
      used = t.length
    } else if (company) {
      d.parts.push({ service: company.name, amount: null, count: null })
      isTotal = false
      used = company.length
    } else if (weather) {
      d.weather.push(weather[1])
      used = weather[0].exec(s)![0].length
    } else if ((m = /^(?:合計|総額|全部で)/.exec(s))) {
      isTotal = true
      used = m[0].length
    } else if (
      (m = /^(?:稼働時間|稼働|時間|売上げ?|報酬|金額|件数|配達|走行|距離|天気|[とでのはをがも])/.exec(s))
    ) {
      used = m[0].length
    } else if (/^[-▲△]\s*[¥\d]/.test(s)) {
      throw new Unreadable('マイナスの数字は入れられません')
    } else if ((m = /^[¥\d][\d,.:]*/.exec(s))) {
      throw new Unreadable(
        `「${m[0]}」が何の数字か分かりません。円・件・時間を付けるか、1行目に見出しを付けてください`,
      )
    } else {
      const ch = [...s][0]
      unread += ch
      used = ch.length
    }
    s = s.slice(used)
  }
  if (d.parts.length === 0 && o.service !== null) {
    d.parts.push({ service: o.service, amount: null, count: null })
  }
  for (const key of ['amount', 'count'] as const) {
    if (early[key] !== null) {
      if (d.parts.length > 1) throw new Unreadable('金額や件数が、どの会社のものか分かりません。会社の名前を先に書いてください')
      if (d.parts.length === 1) {
        once(d.parts[0][key], key === 'amount' ? '金額' : '件数')
        d.parts[0][key] = early[key]
      }
    }
    if (total[key] !== null) checkTotal(d, key, total[key])
  }
  if (unread !== '') d.notes.push(`読まなかった文字: ${unread}`)
  return d
}

/** 合計が書いてあれば、内訳と比べる。1社だけで内訳が無ければ、その会社の分にする */
function checkTotal(d: Draft, key: 'amount' | 'count', total: number): void {
  if (d.parts.length === 1 && d.parts[0][key] === null) {
    d.parts[0][key] = total
    return
  }
  if (d.parts.some((p) => p[key] === null)) return
  if (d.parts.reduce((t, p) => t + (p[key] ?? 0), 0) !== total) {
    throw new Unreadable(`${key === 'amount' ? '報酬' : '件数'}の合計が、会社ごとの数字と合いません`)
  }
}

/* ---------------------------------------------------------------- 見出しのある表 */

type Field = 'date' | 'service' | 'start' | 'end' | 'rest' | 'time' | 'count' | 'amount' | 'km' | 'weather'
type Column =
  | { field: Field; minutes: boolean }
  | { field: 'part'; service: string; key: 'amount' | 'count' }
  | null

const FIELDS: [RegExp, Field][] = [
  [/^(?:日付|日にち|日|年月日|稼働日|配達日|date)$/i, 'date'],
  [/^(?:会社名?|サービス名?|アプリ|プラットフォーム)$/, 'service'],
  [/^開始(?:時刻|時間)?$/, 'start'],
  [/^終了(?:時刻|時間)?$/, 'end'],
  [/^休憩(?:時間)?$/, 'rest'],
  [/^(?:稼働時間|稼働|時間|オンライン時間|勤務時間|労働時間|稼働分数)$/, 'time'],
  [/^(?:件数|配達件数|配達数|回数|件数合計|合計件数)$/, 'count'],
  [/^(?:報酬額?|売上げ?|売上金額|金額|収入|報酬合計|売上合計|合計|合計金額|総額)$/, 'amount'],
  [/^(?:距離|走行距離|走った距離)$/, 'km'],
  [/^(?:天気|天候)$/, 'weather'],
]

function columnOf(title: string): Column {
  const t = normalize(title).replace(/\s+/g, '')
  const unit = /\((.*)\)$/.exec(t)?.[1] ?? ''
  const name = t.replace(/\(.*\)$/, '')
  for (const [re, field] of FIELDS) {
    if (re.test(name)) return { field, minutes: /分/.test(unit) || name === '稼働分数' }
  }
  const c = companyAt(name)
  const key = c ? /^の?(売上げ?|報酬|金額|円|)$|^の?(件数?|配達数)$/.exec(name.slice(c.length)) : null
  if (!c || !key) return null
  return { field: 'part', service: c.name, key: key[2] || unit === '件' ? 'count' : 'amount' }
}

/** タブかカンマで区切った表を、セルに分ける。"" で囲んだセルの中の改行と区切りも読む */
function splitCells(text: string, sep: string): { line: number; source: string; cells: string[] }[] {
  const out: { line: number; source: string; cells: string[] }[] = []
  let cells: string[] = []
  let cell = ''
  let quoted = false
  let line = 1
  let first = 1
  let from = 0
  const endRow = (to: number) => {
    out.push({ line: first, source: text.slice(from, to), cells: [...cells, cell] })
    cells = []
    cell = ''
    from = to + 1
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '\n') line++
    if (quoted) {
      if (ch !== '"') cell += ch
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) {
      cells.push(cell)
      cell = ''
    } else if (ch === '\n') {
      endRow(i)
      first = line
    } else cell += ch
  }
  endRow(text.length)
  // 閉じていない " があると、下の行が全部1つのセルに入ってしまう
  if (quoted) throw new Unreadable('「"」が閉じていないので、表を読めません。「"」を消してください')
  return out
}

const EMPTY = /^(?:|-|ー|―|—|なし|不明|\?)$/
function cellNumber(raw: string, label: string, unit: RegExp): number | null {
  const s = raw.replace(unit, '').replace(/^¥/, '').trim()
  if (EMPTY.test(s)) return null
  if (!new RegExp(`^${NUM}$`).test(s)) throw new Unreadable(`${label}の「${raw}」が読めません`)
  return toNum(s)
}

function cellTime(raw: string): string | null {
  if (EMPTY.test(raw)) return null
  const m = new RegExp(`^${TIME}$`).exec(raw)
  if (!m) throw new Unreadable(`時刻の「${raw}」が読めません`)
  return timeOf(m[1], m[2], m[3], m[4])
}

function cellMinutes(raw: string, inMinutes: boolean, label: string): number | null {
  if (EMPTY.test(raw)) return null
  const clock = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(raw)
  if (clock) return Number(clock[1]) * 60 + Number(clock[2])
  const t = takeDuration(raw)
  if (t && t.length === raw.length) return t.minutes
  if (/^\d+(?:\.\d+)?$/.test(raw)) {
    if (inMinutes) return Math.round(Number(raw))
    if (Number(raw) <= 24) return Math.round(Number(raw) * 60)
    throw new Unreadable(`${label}の「${raw}」が、時間か分か分かりません。見出しを「${label}(分)」にしてください`)
  }
  throw new Unreadable(`${label}の「${raw}」が読めません`)
}

function readCells(cells: string[], columns: Column[], o: BulkOptions): { date: string; draft: Draft } {
  const d = newDraft()
  const wide = columns.some((c) => c?.field === 'part')
  let date: string | null = null
  let service: string | null = null
  let amount: number | null = null
  let count: number | null = null
  const wideParts = new Map<string, { amount: number | null; count: number | null }>()
  columns.forEach((c, i) => {
    const raw = normalize(cells[i] ?? '')
    if (!c) return
    if (c.field === 'part') {
      const part = wideParts.get(c.service) ?? { amount: null, count: null }
      part[c.key] = cellNumber(raw, c.service, /[円件]$/)
      wideParts.set(c.service, part)
      return
    }
    if (c.field === 'date') {
      if (raw === '') throw new Unreadable('日付がありません')
      const t = takeDate(raw, { year: null, month: null }, o)
      if (!t || t.rest !== '') throw new Unreadable(`日付の「${raw}」が読めません`)
      date = t.date
    } else if (c.field === 'service') service = raw
    else if (c.field === 'start') d.start = cellTime(raw)
    else if (c.field === 'end') d.end = cellTime(raw)
    else if (c.field === 'rest') {
      // 休憩の「30」は、時間ではなく分のことが多いが、決めつけない
      if (/^\d+(?:\.\d+)?$/.test(raw) && !c.minutes && Number(raw) !== 0) {
        throw new Unreadable(`休憩の「${raw}」が、時間か分か分かりません。見出しを「休憩(分)」にしてください`)
      }
      d.rest = cellMinutes(raw, true, '休憩')
    } else if (c.field === 'time') {
      const range = RANGE.exec(raw)
      if (range && range[0].length === raw.length) {
        d.start = timeOf(range[1], range[2], range[3], range[4])
        d.end = timeOf(range[5], range[6], range[7], range[8])
      } else d.minutes = cellMinutes(raw, c.minutes, '稼働時間')
    } else if (c.field === 'count') count = cellNumber(raw, '件数', /[件回]$/)
    else if (c.field === 'amount') amount = cellNumber(raw, '報酬', /円$/)
    else if (c.field === 'km') d.distanceKm = cellNumber(raw, '距離', /\s*(?:km|キロ)$/i)
    else if (c.field === 'weather' && !EMPTY.test(raw)) {
      let s = raw
      while (s !== '') {
        const w = WEATHER.find(([re]) => re.test(s))
        if (w) d.weather.push(w[1])
        s = s.slice(w ? w[0].exec(s)![0].length : 1)
      }
      if (d.weather.length === 0) d.notes.push(`天気の「${raw}」は入れません`)
    }
  })
  if (date === null) throw new Unreadable('日付がありません')
  if (wide) {
    for (const [name, p] of wideParts) {
      // 0円・0件は「使わなかった」の意味。片方だけの空は build で確かめる
      if ((p.amount ?? 0) === 0 && (p.count ?? 0) === 0) continue
      d.parts.push({ service: name, ...p })
    }
    if (d.parts.length === 0) throw new Unreadable('会社ごとの報酬がありません')
    if (amount !== null) checkTotal(d, 'amount', amount)
    if (count !== null) checkTotal(d, 'count', count)
    return { date, draft: d }
  }
  const text = service ?? ''
  if (EMPTY.test(text)) {
    if (o.service === null) throw new Unreadable('会社が書いてありません')
    d.parts.push({ service: o.service, amount, count })
  } else {
    const c = companyAt(text)
    if (!c) throw new Unreadable(`会社の「${text}」が分かりません`)
    if (c.length !== text.length) {
      throw new Unreadable('会社が2つ以上あり、報酬を分けられません。会社ごとに行を分けてください')
    }
    d.parts.push({ service: c.name, amount, count })
  }
  return { date, draft: d }
}

/** 1行目が見出しなら、列の意味を返す */
function headerOf(first: string): { sep: string; titles: string[]; columns: Column[] } | null {
  for (const sep of ['\t', ',']) {
    const titles = first.split(sep).map((t) => t.replace(/^"|"$/g, '').trim())
    const columns = titles.map(columnOf)
    if (columns.some((c) => c?.field === 'date') && columns.filter(Boolean).length >= 2) {
      return { sep, titles, columns }
    }
  }
  return null
}

/* ---------------------------------------------------------------- 全体 */

export function parseBulk(input: string, o: BulkOptions): BulkResult {
  const text = input.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, '')
  const rows: BulkRow[] = []
  const errors: BulkError[] = []
  const attempt = (line: number, source: string, f: () => void) => {
    try {
      f()
    } catch (e) {
      if (!(e instanceof Unreadable)) throw e
      errors.push({ line, source, reason: e.message })
    }
  }
  const lines = text.split('\n')
  const start = lines.findIndex((l) => l.trim() !== '')
  if (start < 0) return { rows, errors, ignoredColumns: [] }
  const header = headerOf(lines[start])
  let ignoredColumns: string[] = []

  if (header) {
    const seen = new Set<string>()
    // 同じ意味の列が2つあるときは、左だけを使う。右は「使わない列」に出す
    const columns = header.columns.map((c) => {
      if (!c) return null
      const key = c.field === 'part' ? `${c.service}/${c.key}` : c.field
      if (seen.has(key)) return null
      seen.add(key)
      return c
    })
    ignoredColumns = header.titles.filter((t, i) => t !== '' && columns[i] === null)
    attempt(start + 1, lines[start], () => {
      for (const r of splitCells(lines.slice(start + 1).join('\n'), header.sep)) {
        if (r.cells.every((c) => c.trim() === '')) continue
        const line = r.line + start + 1
        attempt(line, r.source, () => {
          const { date, draft } = readCells(r.cells, columns, o)
          rows.push(build(draft, line, r.source, date))
        })
      }
    })
  } else {
    const head: Heading = { year: null, month: null }
    /** 日付だけの行。下の行がこの日付を使う */
    let day: { date: string; line: number; source: string; used: boolean } | null = null
    const closeDay = () => {
      if (day && !day.used) errors.push({ ...day, reason: '日付だけで、中身がありません' })
      day = null
    }
    lines.forEach((source, i) => {
      const s = normalize(source).replace(/^[・●■*]\s*/, '')
      if (s === '') return
      const line = i + 1
      const ym = /^(?:(\d{4})\s*[年/-]\s*)?(?:(\d{1,2})\s*月?)?分?$/.exec(s)
      if (ym && (/[年月]/.test(s) || (ym[1] && ym[2]))) {
        closeDay()
        if (ym[1]) head.year = Number(ym[1])
        head.month = ym[2] ? Number(ym[2]) : null
        return
      }
      attempt(line, source, () => {
        let t: ReturnType<typeof takeDate>
        try {
          t = takeDate(s, head, o)
        } catch (e) {
          closeDay() // 読めない日付の下の行に、前の日付を使わない
          throw e
        }
        if (t) {
          closeDay()
          if (t.rest === '') {
            day = { date: t.date, line, source, used: false }
            return
          }
          rows.push(build(readText(t.rest, o), line, source, t.date))
          return
        }
        if (!day) throw new Unreadable('日付が読めません(「2026/12/1」のように、行の最初に書いてください)')
        day.used = true
        rows.push(build(readText(s, o), line, source, day.date))
      })
    })
    closeDay()
  }

  // 貼った中での重なり
  const byDate = new Map<string, BulkRow[]>()
  for (const r of rows) {
    const same = byDate.get(r.date) ?? []
    const twin = same.find((x) => contentKey(x) === contentKey(r))
    if (twin) {
      r.doubtful = true
      r.notes.push(`${twin.line}行目と同じ内容です`)
    } else if (same.length > 0) r.notes.push(`同じ日の行が、ほかにもあります(${same[0].line}行目)`)
    byDate.set(r.date, [...same, r])
  }
  errors.sort((a, b) => a.line - b.line)
  return { rows, errors, ignoredColumns }
}

const contentKey = (r: BulkRow) => JSON.stringify([r.parts, r.minutes, r.startTime, r.distanceKm])
