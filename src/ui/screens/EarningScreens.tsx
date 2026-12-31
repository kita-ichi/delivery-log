/** 配達の売上: 月のまとめと一覧 / 入力・編集(試作で追加) */
import { useEffect, useMemo, useState } from 'react'
import { liveQuery } from 'dexie'
import type { EarningRecord, FuelRecord, VehicleCostItem } from '../../types/models'
import { deliveryRepository, fuelRecordRepository } from '../../db/repositories'
import {
  SERVICES,
  WEATHERS,
  earningRates,
  partsOf,
  perHour,
  perOrder,
  servicePerOrder,
  sumByService,
  totalParts,
  type EarningRates,
} from '../../logic/earningParts'
import type { Goals } from '../../logic/goals'
import {
  PERIODS,
  breakdown,
  inRange,
  periodRange,
  recordsIn,
  shiftPeriod,
  type DateRange,
  type Period,
} from '../../logic/period'
import { costRates, distanceCost, summarizeMonth } from '../../logic/vehicleCost'
import { sendsMemo } from '../../logic/sync'
import { TEMP_DAYS, fmtTemp, needsTemp } from '../../logic/temperature'
import { useApp } from '../AppContext'
import { ConfirmDialog, Fab, ListAppBar, ModalAppBar, TargetVehicleRow } from '../components'
import { fmtDateFull, fmtInt, fmtMonthDay, fmtWeekday, fmtYen, fmtYm, todayString } from '../format'
import { ChevronRightIcon, YenIcon } from '../icons'
import { GoalBar, NOW_LABELS } from '../GoalBar'
import { useSyncState } from '../syncSettings'
import { useTempPlace } from '../tempPlace'
import { WeatherIcon, weatherColor } from '../weather'
import { serviceEdge, serviceFill, serviceOutline } from '../serviceColors'
import {
  breakMinutesOf,
  elapsedMinutes,
  latestWithEndOdo,
  odoDistance,
  shiftMinutes,
  timeString,
  type ActiveShift,
} from '../../logic/shift'

export interface DeliveryData {
  earnings: EarningRecord[]
  fuels: FuelRecord[]
  costs: VehicleCostItem[]
  goals: Goals
}

/** 選択中の車両の売上・給油・費用をまとめて読む。記録が変われば読み直す(気温はあとから入る)。読み込み中は null */
export function useDeliveryData(): DeliveryData | null {
  const { selectedVehicle } = useApp()
  const vehicleId = selectedVehicle?.id
  const [state, setState] = useState<{ vehicleId: string; data: DeliveryData } | null>(null)
  useEffect(() => {
    if (!vehicleId) return
    const watching = liveQuery(() =>
      Promise.all([
        deliveryRepository.listEarnings(vehicleId),
        fuelRecordRepository.listByVehicle(vehicleId, 'asc'),
        deliveryRepository.listCosts(vehicleId),
        deliveryRepository.getGoals(),
      ]),
    ).subscribe({
      next: ([earnings, fuels, costs, goals]) =>
        setState({ vehicleId, data: { earnings, fuels, costs, goals } }),
      error: (err) => console.error('記録の読み込みに失敗:', err),
    })
    return () => watching.unsubscribe()
  }, [vehicleId])
  return state && state.vehicleId === vehicleId ? state.data : null
}

const fmtMinutes = (m: number) => `${Math.floor(m / 60)}時間${m % 60}分`

/** 時給と1件の単価を大きく出すカード */
function RateCard({ rates, note }: { rates: EarningRates; note: string }) {
  return (
    <div className="card card-pad ratecard">
      <div>
        <span className="sub">時給</span>
        <b className="num">{fmtYen(rates.hourly)}</b>
      </div>
      <div>
        <span className="sub">1件の単価</span>
        <b className="num">{fmtYen(rates.perOrder)}</b>
      </div>
      <div className="sub wide">{note}</div>
    </div>
  )
}

/* ================================================== 日・週・月のまとめと一覧 */

const PERIOD_LABELS: Record<Period, string> = { day: '日', week: '週', month: '月' }

const fmtDay = (date: string) => `${fmtMonthDay(date)}(${fmtWeekday(date)})`
const fmtRange = ({ start, end }: DateRange) =>
  start === end ? fmtDay(start) : `${fmtDay(start)}〜${fmtDay(end)}`

/** 最後に選んだ日・週・月。記録を開いて戻ったときに、同じ見方のままにする */
let lastPeriod: Period = 'month'

export function EarningListScreen() {
  const { navigate } = useApp()
  const data = useDeliveryData()
  const today = todayString()
  const [period, setPeriod] = useState<Period>(lastPeriod)
  /** 見ている期間の中の日。null = 今 */
  const [anchor, setAnchor] = useState<string | null>(null)
  const range = useMemo(() => periodRange(period, anchor ?? today), [period, anchor, today])
  const isNow = inRange(today, range)
  const label = PERIOD_LABELS[period]
  const move = (delta: -1 | 1) => {
    const next = shiftPeriod(period, anchor ?? today, delta)
    // 今の期間に戻ったら、日・週・月を切り替えても今日が中心になるようにする
    setAnchor(inRange(today, periodRange(period, next)) ? null : next)
  }
  const choose = (p: Period) => {
    lastPeriod = p
    setPeriod(p)
  }

  const rates = useMemo(() => costRates(data?.fuels ?? [], data?.costs ?? []), [data])
  const list = useMemo(() => recordsIn(data?.earnings ?? [], range), [data, range])
  // 保険など月ごとの費用は、月で見るときだけ引く
  const sum = useMemo(
    () => summarizeMonth(list, period === 'month' ? rates : { ...rates, perMonth: 0 }),
    [list, rates, period],
  )
  const services = useMemo(() => sumByService(list), [list])
  const total = useMemo(() => earningRates(list), [list])
  const groups = useMemo(() => breakdown(period, range, list), [period, range, list])
  const goal = data?.goals[period] ?? null

  return (
    <section className="screen">
      <ListAppBar title="売上" />
      <div className="hero">
        <div className="hero-body">
          <div className="seg" role="group" aria-label="まとめる期間">
            {PERIODS.map((p) => (
              <button
                key={p}
                className={p === period ? 'active' : ''}
                aria-pressed={p === period}
                onClick={() => choose(p)}
              >
                {PERIOD_LABELS[p]}
              </button>
            ))}
          </div>
          <div className="monthnav">
            <button onClick={() => move(-1)} aria-label={`前の${label}`}>
              ‹
            </button>
            <span className="num">
              {period === 'month' ? fmtYm(range.start.slice(0, 7)) : fmtRange(range)}
            </span>
            <button onClick={() => move(1)} disabled={range.end >= today} aria-label={`次の${label}`}>
              ›
            </button>
          </div>
          <div className="lbl">売上の合計</div>
          <div className="big num">{sum.recordCount > 0 ? fmtYen(sum.amount) : '¥ —'}</div>
          <div className="meta">
            <span>
              車両費を引いた残り <b>{sum.recordCount > 0 ? fmtYen(sum.net) : '¥ —'}</b>
            </span>
            <span>
              距離分 <b>−{fmtYen(sum.runningCost)}</b>
            </span>
            {period === 'month' && (
              <span>
                月ごとの費用 <b>−{fmtYen(sum.fixedCost)}</b>
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="body-pad" style={{ gap: 12 }}>
        <ShiftButton />
        {data && isNow && (
          <div className="list">
            <button className="row" onClick={() => navigate({ name: 'goals' })}>
              <div className="grow">
                {goal !== null ? (
                  <GoalBar period={period} amount={sum.amount} goal={goal} />
                ) : (
                  <b>{NOW_LABELS[period]}の目標を決める</b>
                )}
              </div>
              <ChevronRightIcon size={18} className="chev" />
            </button>
          </div>
        )}
        {list.length > 0 && (
          <RateCard rates={total} note={`この${label}の平均(休憩を除く・車両費は引く前)`} />
        )}
        {groups.length > 0 && (
          <div className="card card-pad">
            <h2 className="card-h" style={{ margin: '0 0 8px' }}>
              {period === 'month' ? '週ごとの合計' : '日ごとの合計'}
            </h2>
            {groups.map((g) => {
              const t = summarizeMonth(g.records, { ...rates, perMonth: 0 })
              const r = earningRates(g.records)
              return (
                <div key={g.range.start} className="sumrow num">
                  <span>{fmtRange(g.range)}</span>
                  <b>{fmtYen(t.amount)}</b>
                  <span className="sub">
                    時給 {fmtYen(r.hourly)} ・ 1件 {fmtYen(r.perOrder)}
                  </span>
                  <span className="sub">稼働{g.records.length}回</span>
                </div>
              )
            })}
          </div>
        )}
        {services.length > 0 && (
          <div className="card card-pad">
            <h2 className="card-h" style={{ margin: 0 }}>
              サービスごと
            </h2>
            {services.map((s) => (
              <div key={s.service} className="svcrow" style={serviceEdge(s.service)}>
                <div>
                  <b>{s.service}</b>
                  <b className="num">{fmtYen(s.amount)}</b>
                </div>
                <div className="num">
                  <span>
                    1件 <b>{fmtYen(servicePerOrder(list, s.service))}</b>
                  </span>
                  <span className="sub">{s.count === null ? '件数 —' : `${s.count}件`}</span>
                </div>
              </div>
            ))}

          </div>
        )}
        {data && rates.fuelPerKm === null && (
          <div className="warnchip standalone">
            ガソリン代はまだ引いていません。金額を入れた満タン給油が2回たまると計算します。
          </div>
        )}
        {sum.noDistanceCount > 0 && (
          <div className="warnchip standalone">
            距離が未入力の記録が{sum.noDistanceCount}件あり、その分の車両費は引いていません。
          </div>
        )}

        <div className="card card-pad statgrid">
          <div>
            <span className="sub">走った距離</span>
            <b className="num">{sum.distanceKm.toLocaleString('ja-JP')} km</b>
          </div>
          <div>
            <span className="sub">配達1件の車両費</span>
            <b className="num">{fmtYen(sum.costPerOrder)}</b>
          </div>
          <div>
            <span className="sub">1時間あたりの残り</span>
            <b className="num">{fmtYen(sum.netPerHour)}</b>
          </div>
        </div>


        <div className="list">
          <button className="row" onClick={() => navigate({ name: 'costs' })}>
            <div className="grow">
              <div style={{ fontWeight: 700 }}>1kmあたりの車両費</div>
              <div className="sub">消耗品や保険の金額を入れる</div>
            </div>
            <b className="num">{rates.perKm.toFixed(1)}円</b>
            <ChevronRightIcon size={18} className="chev" />
          </button>
          <button className="row" onClick={() => navigate({ name: 'bulk' })}>
            <div className="grow">
              <div style={{ fontWeight: 700 }}>過去の稼働をまとめて入れる</div>
              <div className="sub">表や文を貼って、何日分も一度に入れる</div>
            </div>
            <ChevronRightIcon size={18} className="chev" />
          </button>
        </div>

        {data && list.length === 0 ? (
          <div className="empty-state">
            この{label}の売上はまだありません。
            <br />
            「稼働を始める」か、右下の「+」から記録できます。
          </div>
        ) : (
          <div className="list">
            {list.map((r) => {
              const cost = distanceCost(r, rates)
              return (
                <button
                  key={r.id}
                  className="row"
                  onClick={() => navigate({ name: 'earning-form', id: r.id })}
                >
                  <div className="date-col">
                    <div className="md num">{fmtMonthDay(r.date)}</div>
                    <div className="wd">{fmtWeekday(r.date)}</div>
                  </div>
                  <div className="grow">
                    <div className="num amountrow">
                      {fmtYen(r.amount)}
                      {r.weather?.map((w) => <WeatherIcon key={w} name={w} size={22} label />)}
                    </div>
                    <div>
                      {partsOf(r).map((p) => (
                        <span key={p.service} className="svctag" style={serviceFill(p.service)}>
                          {p.service}
                        </span>
                      ))}
                    </div>
                    <div className="num" style={{ fontSize: 13, fontWeight: 700 }}>
                      時給 {fmtYen(perHour(r.amount, r.minutes))} ・ 1件{' '}
                      {fmtYen(perOrder(r.amount, r.count))}
                    </div>
                    {r.temp && (
                      <div className="sub num">
                        {fmtTemp(r.temp)}
                        {r.temp.state === 'sofar' && '(途中まで)'}
                      </div>
                    )}
                    <div className="sub num">
                      {[
                        r.count !== null ? `${r.count}件` : null,
                        r.distanceKm !== null ? `${r.distanceKm}km` : null,
                        r.minutes !== null ? fmtMinutes(r.minutes) : null,
                        r.enteredLater ? 'あとから入力' : null,
                      ]
                        .filter(Boolean)
                        .join(' ・ ')}
                    </div>
                  </div>
                  <span className="badge fe num">
                    {cost === null ? '距離なし' : `車両費 ${fmtInt(cost)}円`}
                  </span>
                  <ChevronRightIcon size={18} className="chev" />
                </button>
              )
            })}
          </div>
        )}
        <div style={{ height: 80 }} />
      </div>
      <Fab label="売上を記録" onClick={() => navigate({ name: 'earning-form' })} />
    </section>
  )
}

/* ================================================== 稼働の開始・終了 */

/** 「稼働を始める」。稼働中なら「稼働を終える」と「休憩する」に変わる */
export function ShiftButton() {
  const { vehicles, navigate, showToast } = useApp()
  const [shift, setShift] = useState<ActiveShift | null | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    let cancelled = false
    void deliveryRepository.getActiveShift().then((s) => {
      if (!cancelled) setShift(s)
    })
    return () => {
      cancelled = true
    }
  }, [])
  // 読み込む前も同じ高さで出す(ボタンの位置を動かさない)
  const active = shift ?? null
  const working = active !== null
  const [now, setNow] = useState(() => Date.now())
  // 開始からの時間を進める。スマホでは裏にいる間タイマーが止まるので、戻ったときにも直す
  useEffect(() => {
    if (!working) return
    const update = () => setNow(Date.now())
    const timer = setInterval(update, 5000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [working])
  const elapsed = active ? elapsedMinutes(active, now) : 0
  const restedNow = active ? breakMinutesOf(active, now) : 0
  const onBreak = active?.breakStartedAt !== undefined
  // 終わった休憩だけの合計(休憩中の分は、始めた時刻で見せる)
  const rested = active ? breakMinutesOf({ ...active, breakStartedAt: undefined }, 0) : 0

  const toggleBreak = async () => {
    if (saving) return
    setSaving(true)
    try {
      setShift(await deliveryRepository.setBreak(!onBreak))
      setNow(Date.now())
      showToast(onBreak ? '休憩を終えました' : '休憩を始めました')
    } catch (err) {
      console.error('休憩の記録に失敗:', err)
      showToast('保存に失敗しました。もう一度お試しください')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <button
        className={`btn ${onBreak ? 'secondary' : 'primary'} xl`}
        disabled={shift === undefined}
        onClick={() =>
          navigate(active ? { name: 'earning-form', finish: true } : { name: 'shift-start' })
        }
      >
        <YenIcon size={24} />
        {active ? '稼働を終える' : '稼働を始める'}
      </button>
      {active && (
        <button
          className={`btn ${onBreak ? 'primary' : 'secondary'}`}
          disabled={saving}
          onClick={() => void toggleBreak()}
        >
          {onBreak ? '休憩を終える' : '休憩する'}
        </button>
      )}
      {active && (
        <p className="num" style={{ margin: 0, textAlign: 'center', fontWeight: 700 }}>
          開始から <span style={{ fontSize: 22 }}>{fmtMinutes(elapsed)}</span>
          {restedNow > 0 && (
            <span className="sub" style={{ display: 'block' }}>
              休憩を除くと {fmtMinutes(Math.max(0, elapsed - restedNow))}
            </span>
          )}
        </p>
      )}
      {active && (onBreak || rested > 0) && (
        <p className="num" style={{ margin: 0, textAlign: 'center', fontWeight: 700 }}>
          {[
            onBreak ? `休憩中: ${timeString(new Date(active.breakStartedAt!))}から` : null,
            rested > 0 ? `${onBreak ? 'これまでの休憩' : '休憩の合計'} ${rested}分` : null,
          ]
            .filter(Boolean)
            .join(' ・ ')}
        </p>
      )}
      {active && (
        <p className="sub num" style={{ margin: 0, textAlign: 'center' }}>
          稼働中: {fmtMonthDay(active.date)} {active.startTime}から ・{' '}
          {active.startOdo.toLocaleString('ja-JP')}km ・{' '}
          {vehicles.find((v) => v.id === active.vehicleId)?.name ?? '—'}
        </p>
      )}
    </>
  )
}

export function ShiftStartScreen() {
  const { selectedVehicle, navigate, showToast } = useApp()
  const vehicleId = selectedVehicle?.id
  const data = useDeliveryData()
  const [odo, setOdo] = useState('')
  const [time, setTime] = useState(() => timeString(new Date()))
  const [saving, setSaving] = useState(false)
  const last = useMemo(() => latestWithEndOdo(data?.earnings ?? []), [data])
  const latestFuel = data?.fuels[data.fuels.length - 1]
  const back = () => navigate({ name: 'home' })

  // 前回の終わりのメーターを最初から入れておく(車両を切り替えたら入れ直す)
  useEffect(() => {
    if (data) setOdo(last?.endOdo?.toString() ?? '')
  }, [data, last])

  if (!vehicleId) return null
  const value = num(odo)
  const canSave = value !== null && value >= 0 && time !== '' && !saving

  const start = async () => {
    if (!canSave) return
    setSaving(true)
    try {
      await deliveryRepository.startShift({
        vehicleId,
        date: todayString(),
        startTime: time,
        startOdo: value,
      })
      showToast('稼働を始めました')
      back()
    } catch (err) {
      console.error('稼働の開始に失敗:', err)
      showToast('保存に失敗しました。もう一度お試しください')
      setSaving(false)
    }
  }

  return (
    <section className="screen">
      <ModalAppBar title="稼働を始める" onClose={back} />
      <div className="body-pad" style={{ gap: 12 }}>
        <TargetVehicleRow />
        <div className="field">
          <label htmlFor="s-odo">今のメーター(ODO)</label>
          <div className="inrow">
            <input
              id="s-odo"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.1"
              className="num-lg"
              placeholder={latestFuel ? String(latestFuel.odo) : '0'}
              value={odo}
              onChange={(e) => setOdo(e.target.value)}
            />
            <span className="unit">km</span>
          </div>
          <div className="hint num">
            {last
              ? `前回の終わり(${fmtMonthDay(last.date)})の値です。違っていたら直してください`
              : '次からは、前回の終わりの値が自動で入ります'}
          </div>
          {last && value !== null && value < last.endOdo! && (
            <div className="warnchip num">前回の終わりより小さい値です</div>
          )}
          {last && value === last.endOdo && latestFuel && latestFuel.odo > value && (
            <div className="warnchip num">
              給油の記録では{latestFuel.odo.toLocaleString('ja-JP')}kmまで進んでいます
            </div>
          )}
        </div>
        <div className="field">
          <label htmlFor="s-time">始めた時刻</label>
          <input id="s-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
      </div>
      <div className="savebar">
        <button className="btn primary" disabled={!canSave} onClick={() => void start()}>
          稼働を始める
        </button>
        <p className="note">アプリを閉じても、始めた記録は残ります</p>
      </div>
    </section>
  )
}

/* ================================================== 入力・編集 */

const blank = {
  date: '',
  startOdo: '',
  endOdo: '',
  distance: '',
  startTime: '',
  endTime: '',
  rest: '',
  hours: '',
  mins: '',
  tempMax: '',
  tempMin: '',
  memo: '',
}
type FormKey = keyof typeof blank

interface PartInput {
  service: string
  amount: string
  count: string
}
const emptyPart = (service: string): PartInput => ({ service, amount: '', count: '' })

const num = (s: string): number | null => (s.trim() === '' ? null : Number(s))
const okInt = (n: number | null) => n === null || (Number.isInteger(n) && n >= 0)
const okNum = (n: number | null) => n === null || n >= 0

export function EarningFormScreen({ id, finish = false }: { id?: string; finish?: boolean }) {
  const { selectedVehicle, vehicles, navigate, showToast } = useApp()
  const [form, setForm] = useState({ ...blank, date: todayString() })
  const [parts, setParts] = useState<PartInput[]>([emptyPart(SERVICES[0])])
  const [weather, setWeather] = useState<string[]>([])
  const [original, setOriginal] = useState<EarningRecord | null>(null)
  const [shift, setShift] = useState<ActiveShift | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState(false)
  /** 前回の終わりのメーター。過去の日付のときは入れない */
  const [lastOdo, setLastOdo] = useState('')
  const [later, setLater] = useState(true)
  /** 新しく入れるとき、同じ日にもうある記録 */
  const [sameDay, setSameDay] = useState<EarningRecord[]>([])
  /** 同じ日の記録があるときの確認。more = 保存して続けて入れる */
  const [duplicate, setDuplicate] = useState<{ more: boolean } | null>(null)
  const isNew = !id && !finish
  const sync = useSyncState()
  const tempPlace = useTempPlace()
  const selectedId = selectedVehicle?.id
  const back = () => navigate({ name: finish ? 'home' : 'earning-list' })

  useEffect(() => {
    let cancelled = false
    void (async () => {
      if (id) {
        const r = await deliveryRepository.getEarning(id)
        if (cancelled) return
        if (!r) return navigate({ name: 'earning-list' })
        setOriginal(r)
        setParts(
          partsOf(r).map((p) => ({
            service: p.service,
            amount: String(p.amount),
            count: p.count?.toString() ?? '',
          })),
        )
        setWeather(r.weather ?? [])
        setForm({
          date: r.date,
          startOdo: r.startOdo?.toString() ?? '',
          endOdo: r.endOdo?.toString() ?? '',
          distance: r.distanceKm?.toString() ?? '',
          startTime: r.startTime ?? '',
          endTime: r.endTime ?? '',
          rest: r.breakMinutes?.toString() ?? '',
          hours: r.minutes !== null ? String(Math.floor(r.minutes / 60)) : '',
          mins: r.minutes !== null ? String(r.minutes % 60) : '',
          tempMax: r.temp?.max.toString() ?? '',
          tempMin: r.temp?.min.toString() ?? '',
          memo: r.memo ?? '',
        })
      } else if (finish) {
        const s = await deliveryRepository.getActiveShift()
        if (cancelled) return
        if (!s) return navigate({ name: 'home' })
        const [previous] = await deliveryRepository.listEarnings(s.vehicleId)
        if (cancelled) return
        setShift(s)
        // 前回と同じサービスを最初から選んでおく
        if (previous) setParts(partsOf(previous).map((p) => emptyPart(p.service)))
        const now = new Date()
        const rested = breakMinutesOf(s, now.getTime())
        setForm((f) => ({
          ...f,
          date: s.date,
          startOdo: String(s.startOdo),
          startTime: s.startTime,
          endTime: timeString(now),
          rest: rested > 0 ? String(rested) : '',
        }))
      } else if (selectedId) {
        const list = await deliveryRepository.listEarnings(selectedId)
        if (cancelled) return
        const odo = latestWithEndOdo(list)?.endOdo?.toString() ?? ''
        setLastOdo(odo)
        setForm((f) => ({ ...f, startOdo: f.date < todayString() ? f.startOdo : odo }))
        if (list[0]) setParts(partsOf(list[0]).map((p) => emptyPart(p.service)))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [id, finish, selectedId, navigate])

  useEffect(() => {
    if (!isNew) return
    let cancelled = false
    void deliveryRepository.earningsOn(form.date).then((list) => {
      if (!cancelled) setSameDay(list)
    })
    return () => {
      cancelled = true
    }
  }, [isNew, form.date])

  const vehicleId = original?.vehicleId ?? shift?.vehicleId ?? selectedId
  if (!vehicleId || (id && !original) || (finish && !shift)) return null

  const set = (key: FormKey, value: string) => setForm((f) => ({ ...f, [key]: value }))
  const past = isNew ? form.date !== '' && form.date < todayString() : original?.enteredLater === true
  const setDate = (date: string) =>
    setForm((f) => ({
      ...f,
      date,
      ...(isNew && date !== '' && date < todayString() && f.startOdo === lastOdo
        ? { startOdo: '' }
        : isNew && date >= todayString() && f.startOdo === ''
          ? { startOdo: lastOdo }
          : {}),
    }))
  // 選択肢から消えたサービスも、その記録にあれば出す
  const services = [...SERVICES, ...parts.map((p) => p.service).filter((s) => !SERVICES.includes(s))]
  const toggleService = (service: string) =>
    setParts((list) =>
      list.some((p) => p.service === service)
        ? list.filter((p) => p.service !== service)
        : services
            .filter((s) => s === service || list.some((p) => p.service === s))
            .map((s) => list.find((p) => p.service === s) ?? emptyPart(s)),
    )
  const setPart = (service: string, patch: Partial<PartInput>) =>
    setParts((list) => list.map((p) => (p.service === service ? { ...p, ...patch } : p)))
  // 選択肢から消えた天気も、その記録にあれば出す
  const weathers = [...WEATHERS, ...(original?.weather ?? []).filter((w) => !WEATHERS.includes(w))]
  const toggleWeather = (w: string) =>
    setWeather((list) => weathers.filter((x) => (x === w ? !list.includes(x) : list.includes(x))))
  const noAmount = parts.find((p) => num(p.amount) === null)
  const startOdo = num(form.startOdo)
  const endOdo = num(form.endOdo)
  const rest = num(form.rest)
  const hours = num(form.hours)
  const mins = num(form.mins)
  const tempMax = num(form.tempMax)
  const tempMin = num(form.tempMin)
  /** 自動で入った気温を、直していない */
  const tempKept =
    original?.temp !== undefined && original.temp.max === tempMax && original.temp.min === tempMin
  /** 保存する気温。自動の分は、日付を変えたら入れ直す */
  const temp =
    tempMax === null || tempMin === null
      ? undefined
      : tempKept && original.temp!.state !== 'hand'
        ? original.date === form.date
          ? original.temp
          : undefined
        : { max: tempMax, min: tempMin, state: 'hand' as const }
  // メーターと時刻は、両方そろったら自動計算。そろわなければ手入力
  const autoDistance = odoDistance(startOdo, endOdo)
  const autoMinutes = shiftMinutes(form.startTime, form.endTime, rest ?? 0)
  const manualDistance = num(form.distance)
  const distance = autoDistance ?? manualDistance
  const minutes =
    autoMinutes ?? (hours === null && mins === null ? null : (hours ?? 0) * 60 + (mins ?? 0))

  const error =
    form.date === ''
      ? '日付を入れてください'
      : !okNum(startOdo) || !okNum(endOdo)
        ? 'メーターは0以上で入れてください'
        : autoDistance !== null && autoDistance < 0
          ? '終わりのメーターが、始めより小さくなっています'
          : !okInt(rest) || (autoMinutes !== null && autoMinutes < 0)
            ? '休憩の時間を確認してください'
            : autoMinutes === null && (!okInt(hours) || !okInt(mins) || (mins ?? 0) > 59)
              ? '稼働時間を確認してください(分は0〜59)'
              : autoDistance === null && !okNum(manualDistance)
                ? '距離は0以上で入れてください'
                : (tempMax === null) !== (tempMin === null)
                  ? '気温は、最高と最低の両方を入れてください(空なら両方とも空に)'
                : tempMax !== null && tempMin !== null && (tempMax < tempMin || tempMin < -60 || tempMax > 60)
                  ? '最高気温と最低気温を確認してください'
                : parts.length === 0
                  ? 'サービスを選んでください'
                  : parts.some((p) => !okInt(num(p.count)))
                    ? '件数は0以上の整数で入れてください'
                    : parts.some((p) => !okInt(num(p.amount)))
                      ? '売上は0以上の整数で入れてください'
                      : noAmount
                        ? parts.length > 1
                          ? `${noAmount.service}の売上を入れてください(使わなかったら選択を外す)`
                          : '必須は売上だけです'
                        : null

  /** 入力が正しいときだけ、その場で時給と単価を見せるための合計 */
  const entered =
    error === null
      ? totalParts(
          parts.map((p) => ({ service: p.service, amount: num(p.amount)!, count: num(p.count) })),
        )
      : null

  const save = async (more = false, checked = false) => {
    if (error || saving) return
    setSaving(true)
    const saved = parts.map((p) => ({
      service: p.service,
      amount: num(p.amount)!,
      count: num(p.count),
    }))
    try {
      if (isNew && !checked) {
        const list = await deliveryRepository.earningsOn(form.date)
        if (list.length > 0) {
          setSameDay(list)
          setDuplicate({ more })
          setSaving(false)
          return
        }
      }
      await deliveryRepository.saveEarning(
        {
          vehicleId,
          date: form.date,
          ...totalParts(saved),
          parts: saved,
          ...(weather.length > 0 ? { weather } : {}),
          ...(temp ? { temp } : {}),
          minutes,
          distanceKm: distance,
          ...(autoDistance !== null ? { startOdo: startOdo!, endOdo: endOdo! } : {}),
          ...(autoMinutes !== null
            ? {
                startTime: form.startTime,
                endTime: form.endTime,
                ...(rest ? { breakMinutes: rest } : {}),
              }
            : {}),
          ...(form.memo.trim() ? { memo: form.memo.trim() } : {}),
          ...(past && later ? { enteredLater: true } : {}),
        },
        id,
        finish,
      )
      if (more) {
        showToast('保存しました。次の日付を選んでください')
        setSameDay(await deliveryRepository.earningsOn(form.date))
        setForm({ ...blank, date: form.date })
        setParts((list) => list.map((p) => emptyPart(p.service)))
        setWeather([])
        setSaving(false)
        document.getElementById('e-date')?.scrollIntoView({ block: 'center' })
        return
      }
      showToast('保存しました')
      navigate({ name: 'earning-list' })
    } catch (err) {
      console.error('売上の保存に失敗:', err)
      showToast('保存に失敗しました。もう一度お試しください')
      setSaving(false)
    }
  }

  /** 編集なら記録を削除、稼働中なら記録せずにやめる */
  const discard = async () => {
    setConfirm(false)
    try {
      if (finish) await deliveryRepository.cancelShift()
      else await deliveryRepository.removeEarning(id!)
      showToast(finish ? '稼働を取り消しました' : '削除しました')
      back()
    } catch (err) {
      console.error('削除に失敗:', err)
      showToast('削除に失敗しました')
    }
  }

  const input = (key: FormKey, label: string, unit: string, decimal = false) => (
    <>
      <input
        id={`e-${key}`}
        aria-label={label}
        type="number"
        inputMode={decimal ? 'decimal' : 'numeric'}
        step={decimal ? '0.1' : '1'}
        min="0"
        className="num-lg"
        placeholder="—"
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
      />
      <span className="unit">{unit}</span>
    </>
  )
  // 氷点下があるので、「−」を打てるキーボードにする
  const tempInput = (key: 'tempMax' | 'tempMin', label: string) => (
    <>
      <span className="unit">{label}</span>
      <input
        aria-label={`${label}気温`}
        type="number"
        step="0.1"
        className="num-lg"
        placeholder="—"
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
      />
      <span className="unit">℃</span>
    </>
  )
  const opt = <span className="opt">任意</span>
  const dateField = (
    <div className="field">
      <label htmlFor="e-date">{finish ? '始めた日' : '日付'}</label>
      <input
        id="e-date"
        type="date"
        value={form.date}
        onChange={(e) => setDate(e.target.value)}
      />
      {isNew && sameDay.length > 0 && (
        <div className="warnchip num">
          この日の記録は、もう{sameDay.length}件あります:{' '}
          {sameDay.map((r) => `${r.service} ${fmtYen(r.amount)}`).join(' / ')}
        </div>
      )}
      {past && (
        <label className="checkrow">
          <input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} />
          過去の分として、「あとから入力」の印を付ける
        </label>
      )}
    </div>
  )

  return (
    <section className="screen">
      <ModalAppBar
        title={finish ? '稼働を終える' : id ? '売上の編集' : '売上を記録'}
        onClose={back}
      />
      <div className="body-pad" style={{ gap: 12 }}>
        {original || shift ? (
          <TargetVehicleRow vehicle={vehicles.find((v) => v.id === vehicleId) ?? null} />
        ) : (
          <TargetVehicleRow />
        )}
        {isNew && dateField}

        <div className="field">
          <label htmlFor="e-endOdo">終わりのメーター(ODO) {opt}</label>
          <div className="inrow">{input('endOdo', '終わりのメーター', 'km', true)}</div>
          <label htmlFor="e-startOdo">始めのメーター</label>
          <div className="inrow">{input('startOdo', '始めのメーター', 'km', true)}</div>
          {autoDistance !== null ? (
            <div className="auto num">走った距離 {autoDistance.toLocaleString('ja-JP')}km(自動)</div>
          ) : (
            <>
              <div className="hint">両方入れると、走った距離が自動で入ります</div>
              {!finish && (
                <>
                  <label htmlFor="e-distance">走った距離だけ入れる</label>
                  <div className="inrow">{input('distance', '走った距離', 'km', true)}</div>
                </>
              )}
            </>
          )}
          {autoDistance !== null && autoDistance > 300 && (
            <div className="warnchip">距離が長めです。メーターの値を確認してください</div>
          )}
        </div>

        <h2 className="card-h" style={{ margin: '4px 4px 0' }}>
          使ったサービス(複数選べます)
        </h2>
        <div className="chips wrap" role="group" aria-label="サービス">
          {services.map((s) => {
            const on = parts.some((p) => p.service === s)
            return (
              <button
                key={s}
                className={`chip${on ? ' active' : ''}`}
                style={on ? serviceFill(s) : serviceOutline(s)}
                aria-pressed={on}
                onClick={() => toggleService(s)}
              >
                {s}
              </button>
            )
          })}
        </div>
        {parts.map((p) => (
          <div
            key={p.service}
            className="field"
            style={serviceEdge(p.service)}
            role="group"
            aria-label={p.service}
          >
            <label>
              {p.service} <span className="req">*</span>
            </label>
            <div className="inrow">
              <input
                aria-label={`${p.service}の売上`}
                type="number"
                inputMode="numeric"
                min="0"
                className="num-lg"
                style={{ flex: 2 }}
                placeholder="売上"
                value={p.amount}
                onChange={(e) => setPart(p.service, { amount: e.target.value })}
              />
              <span className="unit">円</span>
              <input
                aria-label={`${p.service}の件数`}
                type="number"
                inputMode="numeric"
                min="0"
                className="num-lg"
                style={{ flex: 1 }}
                placeholder="件数"
                value={p.count}
                onChange={(e) => setPart(p.service, { count: e.target.value })}
              />
              <span className="unit">件</span>
            </div>
            {perOrder(num(p.amount) ?? 0, num(p.count)) !== null && num(p.amount) !== null && (
              <div className="auto num">1件 {fmtYen(perOrder(num(p.amount)!, num(p.count)))}</div>
            )}
          </div>
        ))}
        {parts.length > 1 && (
          <p className="sub num" style={{ margin: '0 4px', textAlign: 'right' }}>
            合計 <b>{fmtYen(parts.reduce((t, p) => t + (num(p.amount) ?? 0), 0))}</b>
          </p>
        )}

        {entered && (
          <RateCard
            rates={{
              hourly: perHour(entered.amount, minutes),
              perOrder: perOrder(entered.amount, entered.count),
            }}
            note={
              minutes
                ? `この稼働の分。休憩を除いた${fmtMinutes(minutes)}で計算`
                : '稼働時間を入れると、時給が出ます'
            }
          />
        )}

        <h2 className="card-h" style={{ margin: '4px 4px 0' }}>
          天気(任意・複数選べます)
        </h2>
        <div className="weathers" role="group" aria-label="天気">
          {weathers.map((w) => (
            <button
              key={w}
              className={weather.includes(w) ? 'active' : ''}
              style={{ color: weatherColor(w) }}
              aria-pressed={weather.includes(w)}
              onClick={() => toggleWeather(w)}
            >
              <WeatherIcon name={w} size={34} />
              <span>{w}</span>
            </button>
          ))}
        </div>

        <div className="field">
          <label>気温 {opt}</label>
          <div className="inrow">
            {tempInput('tempMax', '最高')}
            {tempInput('tempMin', '最低')}
          </div>
          <div className="hint">
            {temp && temp.state !== 'hand'
              ? temp.state === 'day'
                ? '気象庁の記録から自動で入りました'
                : '保存したときまでの気温です。次の日からアプリを開いたときに、1日分へ直ります'
              : temp
                ? '手で入れた気温は、自動では変わりません'
                : !tempPlace
                  ? '設定の「気温」で観測所を選ぶと、自動で入ります'
                  : form.date === '' || needsTemp({ date: form.date }, Date.now())
                    ? `空のまま保存すると、気象庁の記録(${tempPlace.name})から自動で入ります`
                    : `自動で入るのは、${TEMP_DAYS}日前までの分です`}
          </div>
        </div>

        <div className="field">
          <label>稼働時間 {opt}</label>
          <div className="inrow">
            <input
              aria-label="始めた時刻"
              type="time"
              value={form.startTime}
              onChange={(e) => set('startTime', e.target.value)}
            />
            <span className="sub">〜</span>
            <input
              aria-label="終わった時刻"
              type="time"
              value={form.endTime}
              onChange={(e) => set('endTime', e.target.value)}
            />
          </div>
          {autoMinutes !== null ? (
            <>
              <label htmlFor="e-rest">休憩</label>
              <div className="inrow">{input('rest', '休憩の分', '分')}</div>
              {shift?.breakStartedAt !== undefined && (
                <div className="hint num">
                  休憩中のままなので、{timeString(new Date(shift.breakStartedAt))}
                  から今までも休憩に入れています。違っていたら直してください
                </div>
              )}
              {autoMinutes >= 0 && (
                <div className="auto num">稼働時間 {fmtMinutes(autoMinutes)}(自動)</div>
              )}
              {autoMinutes > 14 * 60 && (
                <div className="warnchip">時間が長めです。終わった時刻を確認してください</div>
              )}
            </>
          ) : (
            <>
              <div className="hint">時刻が分からなければ、時間だけでも入れられます</div>
              <div className="inrow">
                {input('hours', '稼働時間の時間', '時間')}
                {input('mins', '稼働時間の分', '分')}
              </div>
            </>
          )}
        </div>

        {!isNew && dateField}
        <div className="field">
          <label htmlFor="e-memo">この日の感想・メモ {opt}</label>
          <textarea
            id="e-memo"
            rows={5}
            value={form.memo}
            onChange={(e) => set('memo', e.target.value)}
          />
          <div className="hint">
            例: 注文の入り方、道の様子、疲れ、気づいたこと。お客様・住所・建物・お店の名前は書かないでください
          </div>
          {sync.auto && sync.memoFrom !== '' && (
            <div className="hint">
              {!original || sendsMemo(original, sync.memoFrom)
                ? '保存すると、自分の表にも送ります'
                : 'メモを送る設定より前の記録なので、このメモは表へ送りません'}
            </div>
          )}
        </div>
        {(id || finish) && (
          <button className="btn danger-text" onClick={() => setConfirm(true)}>
            {finish ? '記録せずに稼働を取り消す' : 'この記録を削除'}
          </button>
        )}
      </div>
      <div className="savebar">
        <button
          className="btn primary"
          disabled={error !== null || saving}
          onClick={() => void save()}
        >
          保存する
        </button>
        {isNew && past && (
          <button
            className="btn secondary"
            style={{ marginTop: 8 }}
            disabled={error !== null || saving}
            onClick={() => void save(true)}
          >
            保存して、続けて入れる
          </button>
        )}
        <p className="note">
          {error ?? (distance === null ? '入力OK(距離なしなので、車両費は計算しません)' : '入力OK')}
        </p>
      </div>
      <ConfirmDialog
        open={duplicate !== null}
        title="別の稼働として足しますか?"
        body={`${form.date === '' ? '' : fmtDateFull(form.date)}の記録は、もう${sameDay.length}件あります。同じ稼働なら、二重になるのでキャンセルしてください。`}
        confirmLabel="足す"
        onConfirm={() => {
          const more = duplicate?.more ?? false
          setDuplicate(null)
          void save(more, true)
        }}
        onCancel={() => setDuplicate(null)}
      />
      <ConfirmDialog
        open={confirm}
        title={finish ? '稼働を取り消しますか?' : 'この売上を削除しますか?'}
        body={
          original
            ? `${fmtDateFull(original.date)} ・ ${fmtYen(original.amount)}。元に戻せません。`
            : '始めたメーターと時刻が消えます。元に戻せません。'
        }
        confirmLabel={finish ? '取り消す' : '削除する'}
        onConfirm={() => void discard()}
        onCancel={() => setConfirm(false)}
      />
    </section>
  )
}
