/** 車両費の目安: 消耗品(距離ごと)と保険など(月ごと)の登録(試作で追加) */
import { useCallback, useEffect, useState } from 'react'
import type { FuelRecord, VehicleCostItem } from '../../types/models'
import {
  deliveryRepository,
  fuelRecordRepository,
  maintenanceItemRepository,
  maintenanceRepository,
  reminderRepository,
} from '../../db/repositories'
import { maintenanceTargetLabel } from '../../logic/labels'
import { isSameTarget, recordTarget, ruleTarget } from '../../logic/reminder'
import { costRates } from '../../logic/vehicleCost'
import { useApp } from '../AppContext'
import { ListAppBar } from '../components'
import { fmtInt, fmtYen } from '../format'

/** 交換のお知らせから作る入力の候補 */
interface Suggestion {
  name: string
  intervalKm: number
  /** 直近に単独で記録した費用。まとめて作業した費用は分けられないので使わない */
  cost: number | null
}

const empty = { id: '', name: '', cost: '', basis: 'km' as VehicleCostItem['basis'], interval: '' }

export function CostScreen() {
  const { selectedVehicle, navigate, showToast, waitForReminderSeed } = useApp()
  const vehicleId = selectedVehicle?.id
  const [costs, setCosts] = useState<VehicleCostItem[]>([])
  const [fuels, setFuels] = useState<FuelRecord[]>([])
  const [suggestions, setSuggestions] = useState<Suggestion[]>([])
  const [form, setForm] = useState(empty)

  const reload = useCallback(async () => {
    if (vehicleId) setCosts(await deliveryRepository.listCosts(vehicleId))
  }, [vehicleId])

  useEffect(() => {
    if (!vehicleId) return
    let cancelled = false
    setForm(empty)
    void (async () => {
      await waitForReminderSeed()
      const [list, fuelList, rules, items, records] = await Promise.all([
        deliveryRepository.listCosts(vehicleId),
        fuelRecordRepository.listByVehicle(vehicleId, 'asc'),
        reminderRepository.listByVehicle(vehicleId),
        maintenanceItemRepository.listByVehicle(vehicleId, { includeArchived: true }),
        maintenanceRepository.listByVehicle(vehicleId),
      ])
      if (cancelled) return
      setCosts(list)
      setFuels(fuelList)
      const newest = [...records].sort((a, b) => b.date.localeCompare(a.date) || b.odo - a.odo)
      setSuggestions(
        rules
          .filter((r) => r.isEnabled && r.intervalKm)
          .map((r) => {
            const target = ruleTarget(r)
            const last = newest.find(
              (m) => !m.groupId && m.cost !== null && isSameTarget(recordTarget(m), target),
            )
            return {
              name: maintenanceTargetLabel(target, items),
              intervalKm: r.intervalKm!,
              cost: last?.cost ?? null,
            }
          }),
      )
    })()
    return () => {
      cancelled = true
    }
  }, [vehicleId, waitForReminderSeed])

  if (!vehicleId) return null

  const rates = costRates(fuels, costs)
  const unused = suggestions.filter((s) => !costs.some((c) => c.name === s.name))
  const cost = form.cost.trim() === '' ? NaN : Number(form.cost)
  const interval = form.interval.trim() === '' ? NaN : Number(form.interval)
  const canSave = form.name.trim() !== '' && cost >= 0 && interval > 0
  const set = (patch: Partial<typeof empty>) => setForm((f) => ({ ...f, ...patch }))

  const save = async () => {
    try {
      await deliveryRepository.saveCost(
        { vehicleId, name: form.name, cost, basis: form.basis, interval },
        form.id || undefined,
      )
      setForm(empty)
      await reload()
      showToast('保存しました')
    } catch (err) {
      console.error('車両費の保存に失敗:', err)
      showToast('保存に失敗しました')
    }
  }
  const remove = async () => {
    try {
      await deliveryRepository.removeCost(form.id)
      setForm(empty)
      await reload()
      showToast('削除しました')
    } catch (err) {
      console.error('車両費の削除に失敗:', err)
      showToast('削除に失敗しました')
    }
  }

  return (
    <section className="screen">
      <ListAppBar
        right={
          <button className="txtbtn" onClick={() => navigate({ name: 'earning-list' })}>
            売上へ戻る
          </button>
        }
      />
      <div className="hero">
        <div className="hero-body">
          <div className="lbl">1kmあたりの車両費</div>
          <div className="big num">
            {rates.perKm.toFixed(1)}
            <small>円</small>
          </div>
          <div className="meta">
            <span>
              ガソリン{' '}
              <b>{rates.fuelPerKm === null ? '計算待ち' : `${rates.fuelPerKm.toFixed(1)}円`}</b>
            </span>
            <span>
              消耗品 <b>{rates.partsPerKm.toFixed(1)}円</b>
            </span>
            <span>
              ほかに月 <b>{fmtYen(rates.perMonth)}</b>
            </span>
          </div>
        </div>
      </div>

      <div className="body-pad" style={{ gap: 12 }}>
        <p className="sub" style={{ margin: '0 4px' }}>
          ガソリン代は給油の記録から計算するので、ここには入れません。
        </p>
        {costs.length > 0 && (
          <div className="list">
            {costs.map((c) => (
              <button
                key={c.id}
                className="row"
                onClick={() =>
                  setForm({
                    id: c.id,
                    name: c.name,
                    cost: String(c.cost),
                    basis: c.basis,
                    interval: String(c.interval),
                  })
                }
              >
                <div className="grow">
                  <div style={{ fontWeight: 700 }}>{c.name}</div>
                  <div className="sub num">
                    {fmtInt(c.interval)}
                    {c.basis === 'km' ? 'km' : 'か月'}ごとに{fmtYen(c.cost)}
                  </div>
                </div>
                <b className="num">
                  {c.basis === 'km'
                    ? `${(c.cost / c.interval).toFixed(2)}円/km`
                    : `${fmtInt(c.cost / c.interval)}円/月`}
                </b>
              </button>
            ))}
          </div>
        )}

        <h2 className="card-h" style={{ margin: '8px 4px 0' }}>
          {form.id ? '項目を直す' : '項目を足す'}
        </h2>
        {!form.id && unused.length > 0 && (
          <div className="chips" role="group" aria-label="交換のお知らせからの候補">
            {unused.map((s) => (
              <button
                key={s.name}
                className={`chip${form.name === s.name ? ' active' : ''}`}
                onClick={() =>
                  set({
                    name: s.name,
                    basis: 'km',
                    interval: String(s.intervalKm),
                    cost: s.cost !== null ? String(s.cost) : '',
                  })
                }
              >
                {s.name}
              </button>
            ))}
          </div>
        )}
        <div className="field">
          <label htmlFor="c-name">項目名</label>
          <input
            id="c-name"
            type="text"
            className="txt"
            placeholder="リアタイヤ、任意保険 など"
            value={form.name}
            onChange={(e) => set({ name: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="c-cost">1回の金額(工賃込み)</label>
          <div className="inrow">
            <input
              id="c-cost"
              type="number"
              inputMode="numeric"
              min="0"
              className="num-lg"
              placeholder="—"
              value={form.cost}
              onChange={(e) => set({ cost: e.target.value })}
            />
            <span className="unit">円</span>
          </div>
        </div>
        <div className="chips" role="group" aria-label="かかり方">
          <button
            className={`chip${form.basis === 'km' ? ' active' : ''}`}
            aria-pressed={form.basis === 'km'}
            onClick={() => set({ basis: 'km', interval: '' })}
          >
            走った距離ごと
          </button>
          <button
            className={`chip${form.basis === 'month' ? ' active' : ''}`}
            aria-pressed={form.basis === 'month'}
            onClick={() => set({ basis: 'month', interval: '12' })}
          >
            月ごと(保険など)
          </button>
        </div>
        <div className="field">
          <label htmlFor="c-interval">
            {form.basis === 'km' ? '何kmごとにかかるか' : '何か月ごとにかかるか'}
          </label>
          <div className="inrow">
            <input
              id="c-interval"
              type="number"
              inputMode="numeric"
              min="1"
              className="num-lg"
              placeholder="—"
              value={form.interval}
              onChange={(e) => set({ interval: e.target.value })}
            />
            <span className="unit">{form.basis === 'km' ? 'km' : 'か月'}</span>
          </div>
        </div>
        <button className="btn primary" disabled={!canSave} onClick={() => void save()}>
          {form.id ? '直して保存' : '追加する'}
        </button>
        {form.id && (
          <>
            <button className="btn ghost" onClick={() => setForm(empty)}>
              直すのをやめる
            </button>
            <button className="btn danger-text" onClick={() => void remove()}>
              この項目を削除
            </button>
          </>
        )}
      </div>
    </section>
  )
}
