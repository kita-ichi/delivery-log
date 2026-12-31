/** 気温を取る観測所を選ぶ */
import { useEffect, useState } from 'react'
import type { DayTemp } from '../../types/models'
import { TEMP_DAYS, fetchDayTemp, fetchPlaces, fmtTemp, prefOf, type TempPlace } from '../../logic/temperature'
import { useApp } from '../AppContext'
import { ModalAppBar } from '../components'
import { todayString } from '../format'
import { saveTempPlace, useTempPlace } from '../tempPlace'

export function TempScreen() {
  const { navigate } = useApp()
  const place = useTempPlace()
  const [groups, setGroups] = useState<{ pref: string; places: TempPlace[] }[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [pref, setPref] = useState(place ? prefOf(place.code) : '')
  /** 選んだ観測所で、今日のこれまでの気温が読めるか */
  const [check, setCheck] = useState<{ code: string; temp: DayTemp | null } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPlaces()
      .then((g) => !cancelled && setGroups(g))
      .catch((err) => {
        console.warn('観測所の一覧を読めませんでした:', err)
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const code = place?.code
  useEffect(() => {
    if (!code) return
    let cancelled = false
    fetchDayTemp(code, todayString(), Date.now())
      .catch(() => null)
      .then((temp) => !cancelled && setCheck({ code, temp }))
    return () => {
      cancelled = true
    }
  }, [code])

  const places = groups?.find((g) => g.pref === pref)?.places ?? []
  return (
    <section className="screen">
      <ModalAppBar title="気温" onClose={() => navigate({ name: 'settings' })} />
      <div className="body-pad" style={{ gap: 12 }}>
        <p className="sub" style={{ margin: '0 4px' }}>
          稼働する地域に近い観測所を選ぶと、その日の最高気温と最低気温が、稼働の記録に自動で入ります。
        </p>
        <div className="field">
          <label htmlFor="t-pref">都道府県</label>
          <select id="t-pref" value={pref} disabled={!groups} onChange={(e) => setPref(e.target.value)}>
            <option value="">選んでください</option>
            {groups?.map((g) => (
              <option key={g.pref}>{g.pref}</option>
            ))}
          </select>
          <label htmlFor="t-place">観測所</label>
          <select
            id="t-place"
            value={places.some((p) => p.code === code) ? code : ''}
            disabled={places.length === 0}
            onChange={(e) => {
              const next = places.find((p) => p.code === e.target.value)
              if (next) saveTempPlace(next)
            }}
          >
            <option value="">選んでください</option>
            {places.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>
          {failed && <div className="err">一覧を読めませんでした。電波を確かめて、開き直してください</div>}
        </div>
        {place && (
          <div className="card card-pad" role="status">
            今の観測所: <b>{place.name}</b>
            <div className="sub num">
              {check?.code !== place.code
                ? '確かめています…'
                : check.temp
                  ? `今日のこれまで: ${fmtTemp(check.temp)}`
                  : '今日の気温は、まだ読めません'}
            </div>
          </div>
        )}
        {place && (
          <button
            className="btn danger-text"
            onClick={() => {
              saveTempPlace(null)
              setPref('')
            }}
          >
            自動で入れるのをやめる
          </button>
        )}
        <p className="sub" style={{ margin: '0 4px' }}>
          稼働した日の分は、保存したときまでの気温が入り、次の日からアプリを開いたときに1日分へ直ります。
          さかのぼって入るのは{TEMP_DAYS}日前までです。それより前の日は、記録の画面で手で入れられます。
        </p>
        <p className="sub" style={{ margin: '0 4px' }}>
          出典: 気象庁(アメダス)。観測所の番号と日付だけを使って読みます。観測所の名前は、この端末の中だけに保存します。
        </p>
      </div>
    </section>
  )
}
