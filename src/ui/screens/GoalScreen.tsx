/** 売上の目標を決める(試作で追加) */
import { useEffect, useState } from 'react'
import { deliveryRepository } from '../../db/repositories'
import { PERIODS, type Period } from '../../logic/period'
import { useApp } from '../AppContext'
import { ModalAppBar } from '../components'

const LABELS: Record<Period, string> = { day: '1日の目標', week: '1週間の目標', month: '1か月の目標' }

export function GoalScreen() {
  const { navigate, showToast, vehicles } = useApp()
  const [form, setForm] = useState<Record<Period, string> | null>(null)
  const [saving, setSaving] = useState(false)
  const back = () => navigate({ name: 'earning-list' })

  useEffect(() => {
    let cancelled = false
    void deliveryRepository.getGoals().then((g) => {
      if (cancelled) return
      setForm({
        day: g.day?.toString() ?? '',
        week: g.week?.toString() ?? '',
        month: g.month?.toString() ?? '',
      })
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (!form) return null
  const value = (p: Period) => (form[p].trim() === '' ? null : Number(form[p]))
  const valid = PERIODS.every((p) => {
    const v = value(p)
    return v === null || (Number.isInteger(v) && v > 0)
  })

  const save = async () => {
    if (!valid || saving) return
    setSaving(true)
    try {
      await deliveryRepository.saveGoals({
        day: value('day'),
        week: value('week'),
        month: value('month'),
      })
      showToast('目標を保存しました')
      back()
    } catch (err) {
      console.error('目標の保存に失敗:', err)
      showToast('保存に失敗しました。もう一度お試しください')
      setSaving(false)
    }
  }

  return (
    <section className="screen">
      <ModalAppBar title="売上の目標" onClose={back} />
      <div className="body-pad" style={{ gap: 12 }}>
        <p className="sub" style={{ margin: '0 4px' }}>
          決めたいものだけ入れてください。空にすると、その目標は表示しません。
        </p>
        {PERIODS.map((p) => (
          <div key={p} className="field">
            <label htmlFor={`g-${p}`}>{LABELS[p]}</label>
            <div className="inrow">
              <input
                id={`g-${p}`}
                type="number"
                inputMode="numeric"
                min="1"
                className="num-lg"
                placeholder="—"
                value={form[p]}
                onChange={(e) => setForm({ ...form, [p]: e.target.value })}
              />
              <span className="unit">円</span>
            </div>
          </div>
        ))}
        <p className="sub" style={{ margin: '0 4px' }}>
          車両費を引く前の売上で数えます。週は月曜から日曜までです。
          {vehicles.length > 1 && '選んでいる車両の売上だけを数えます。'}
        </p>
      </div>
      <div className="savebar">
        <button
          className="btn primary"
          disabled={!valid || saving}
          onClick={() => void save()}
        >
          保存する
        </button>
        {!valid && <p className="note">1円以上の整数で入れてください</p>}
      </div>
    </section>
  )
}
