/** 過去の稼働をまとめて入れる: 貼る → 読み取った内容を確かめる → 保存。まとめて入れた分だけ取り消せる */
import { useCallback, useEffect, useRef, useState } from 'react'
import { deliveryRepository } from '../../db/repositories'
import type { EarningBatch, EarningInput } from '../../db/repositories/deliveryRepository'
import { parseBulk, type BulkResult, type BulkRow } from '../../logic/bulkPaste'
import { SERVICES, totalParts } from '../../logic/earningParts'
import type { EarningRecord } from '../../types/models'
import { useApp } from '../AppContext'
import { ConfirmDialog, ModalAppBar, TargetVehicleRow } from '../components'
import { fmtDateFull, fmtYen, todayString } from '../format'
import { runSync } from '../syncJob'
import { loadSyncState, updateSyncState } from '../syncSettings'

const SAMPLE_TABLE = `日付\t会社\t稼働時間\t件数\t報酬
2020/1/10\t出前館\t3:30\t9\t1,000
2020/1/11\tUber Eats\t2:00\t\t2,000`
const SAMPLE_WIDE = `日付,稼働時間(分),Uber Eats 報酬,Uber Eats 件数,出前館 報酬,出前館 件数
2020/1/12,240,1000,5,2000,6`
const SAMPLE_TEXT = `2020年1月
13日 出前館 3時間半 9件 1,000円 雨
14日 10:00〜14:00 休憩30分 Uber 5件 1,000円 出前館 6件 2,000円`

/** 画面を閉じても、貼った文を残しておく(保存できたら消す) */
let draft = ''

const toInput = (r: BulkRow, vehicleId: string): EarningInput => ({
  vehicleId,
  date: r.date,
  ...totalParts(r.parts),
  parts: r.parts,
  minutes: r.minutes,
  distanceKm: r.distanceKm,
  ...(r.startTime && r.endTime ? { startTime: r.startTime, endTime: r.endTime } : {}),
  ...(r.breakMinutes ? { breakMinutes: r.breakMinutes } : {}),
  ...(r.weather.length > 0 ? { weather: r.weather } : {}),
  enteredLater: true,
})

const fmtMinutes = (m: number) => `${Math.floor(m / 60)}時間${m % 60}分`
const describe = (r: BulkRow) =>
  [
    r.minutes === null ? '時間は空' : fmtMinutes(r.minutes),
    r.startTime ? `${r.startTime}〜${r.endTime}` : null,
    r.breakMinutes ? `休憩${r.breakMinutes}分` : null,
    r.distanceKm === null ? null : `${r.distanceKm}km`,
    r.weather.join('・') || null,
  ]
    .filter(Boolean)
    .join(' ・ ')

interface Preview extends BulkResult {
  existing: Map<string, EarningRecord[]>
}

export function BulkScreen() {
  const { selectedVehicle, navigate, showToast } = useApp()
  const [text, setText] = useState(draft)
  const [year, setYear] = useState('')
  const [service, setService] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set())
  const [saving, setSaving] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [batches, setBatches] = useState<EarningBatch[]>([])
  const [undoing, setUndoing] = useState<EarningBatch | null>(null)
  const result = useRef<HTMLHeadingElement>(null)
  const today = todayString()
  const thisYear = Number(today.slice(0, 4))
  const vehicleId = selectedVehicle?.id

  const reload = useCallback(async () => setBatches(await deliveryRepository.listBatches()), [])
  useEffect(() => {
    void reload()
  }, [reload])
  useEffect(() => {
    if (preview) result.current?.scrollIntoView({ block: 'start' })
  }, [preview])

  const change = (value: string) => {
    draft = value
    setText(value)
    setPreview(null)
  }
  const read = async () => {
    const r = parseBulk(text, { year: year === '' ? null : Number(year), service: service || null, today })
    const existing = await deliveryRepository.earningsByDate()
    setPreview({ ...r, existing })
    // 同じ日の記録がもうある行と、同じ内容の行は、最初は外しておく
    setPicked(new Set(r.rows.filter((x) => !x.doubtful && !existing.has(x.date)).map((x) => x.line)))
  }
  const chosen = preview?.rows.filter((r) => picked.has(r.line)) ?? []
  const overlaps = preview?.rows.filter((r) => preview.existing.has(r.date)).length ?? 0
  const toggle = (line: number) =>
    setPicked((old) => {
      const next = new Set(old)
      if (!next.delete(line)) next.add(line)
      return next
    })

  const save = async () => {
    setConfirming(false)
    if (saving || !vehicleId || !preview || chosen.length === 0) return
    setSaving(true)
    try {
      // 読み取ったあとに増えた記録があれば、もう一度見てもらう
      const now = await deliveryRepository.earningsByDate()
      if (chosen.some((r) => now.has(r.date) && !preview.existing.has(r.date))) {
        await read()
        showToast('同じ日の記録が増えています。もう一度確かめてください')
        return
      }
      await deliveryRepository.addBatch(chosen.map((r) => toInput(r, vehicleId)))
      change('')
      showToast(`${chosen.length}件を保存しました`)
      await reload()
    } catch (err) {
      console.error('まとめての保存に失敗:', err)
      showToast('保存に失敗しました。1件も入っていません')
    } finally {
      setSaving(false)
    }
  }
  const undo = async (batch: EarningBatch) => {
    setUndoing(null)
    if (saving) return
    setSaving(true)
    try {
      if (loadSyncState().auto) updateSyncState({ undoneBatch: batch.id })
      const count = await deliveryRepository.removeBatch(batch.id)
      showToast(`${count}件を取り消しました`)
      setPreview(null)
      await reload()
      void runSync()
    } catch (err) {
      console.error('取り消しに失敗:', err)
      showToast('取り消せませんでした。もう一度お試しください')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="screen">
      <ModalAppBar title="過去の稼働をまとめて入れる" onClose={() => navigate({ name: 'earning-list' })} />
      <div className="body-pad" style={{ gap: 12 }}>
        <TargetVehicleRow />
        <div className="field">
          <label htmlFor="b-text">ここに貼る(1行に、1回の稼働)</label>
          <textarea
            id="b-text"
            className="bulk"
            rows={6}
            autoCapitalize="none"
            spellCheck={false}
            value={text}
            onChange={(e) => change(e.target.value)}
          />
          <div className="hint">
            日付・会社・報酬は必ず要ります。ほかは、分からなければ書かなくて大丈夫です(空のまま入ります)
          </div>
        </div>
        <details className="card card-pad">
          <summary>貼る形の見本</summary>
          {(
            [
              ['表から貼る(1行目に見出し)', SAMPLE_TABLE],
              ['1日に何社も使ったとき', SAMPLE_WIDE],
              ['文で書く', SAMPLE_TEXT],
            ] as const
          ).map(([title, sample]) => (
            <div key={title}>
              <div className="sub" style={{ marginTop: 8, fontWeight: 700 }}>
                {title}
              </div>
              <pre className="sample">{sample}</pre>
              {text === '' && (
                <button className="btn ghost" onClick={() => change(sample)}>
                  この見本を入れてみる
                </button>
              )}
            </div>
          ))}
        </details>
        <div className="field">
          <label htmlFor="b-year">「12/1」のように、年が書いていない日付の年</label>
          <select
            id="b-year"
            value={year}
            onChange={(e) => {
              setYear(e.target.value)
              setPreview(null)
            }}
          >
            <option value="">選んでいない(読めない行にする)</option>
            {Array.from({ length: 11 }, (_, i) => thisYear - i).map((y) => (
              <option key={y} value={y}>
                {y}年
              </option>
            ))}
          </select>
          <label htmlFor="b-service">会社が書いていない行の会社</label>
          <select
            id="b-service"
            value={service}
            onChange={(e) => {
              setService(e.target.value)
              setPreview(null)
            }}
          >
            <option value="">選んでいない(読めない行にする)</option>
            {SERVICES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <button className="btn secondary" disabled={text.trim() === '' || saving} onClick={() => void read()}>
          読み取る(まだ保存しません)
        </button>

        {preview && (
          <>
            <h2 className="card-h" ref={result} style={{ margin: '8px 4px 0' }}>
              読み取った内容
            </h2>
            <div className="card card-pad num" role="status">
              <div>
                読めた行 <b>{preview.rows.length}</b> ・ 読めなかった行 <b>{preview.errors.length}</b>
              </div>
              <div>
                同じ日の記録がもうある行 <b>{overlaps}</b>
              </div>
              {preview.ignoredColumns.length > 0 && (
                <div className="sub">使わない列: {preview.ignoredColumns.join('、')}</div>
              )}
            </div>
            {preview.errors.length > 0 && (
              <div className="card card-pad">
                <h3 className="card-h" style={{ margin: 0 }}>
                  読めなかった行(保存されません)
                </h3>
                <p className="sub" style={{ margin: '4px 0' }}>
                  上の欄で直して、もう一度「読み取る」を押してください
                </p>
                {preview.errors.map((e) => (
                  <div key={e.line} className="bulkrow">
                    <div className="grow">
                      <div className="src">
                        {e.line}行目: {e.source}
                      </div>
                      <div className="err">{e.reason}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {preview.rows.length > 0 && (
              <div className="card card-pad">
                <h3 className="card-h" style={{ margin: 0 }}>
                  読めた行(チェックした行を保存)
                </h3>
                {preview.rows.map((r) => {
                  const same = preview.existing.get(r.date)
                  return (
                    <label key={r.line} className="bulkrow num">
                      <input
                        type="checkbox"
                        checked={picked.has(r.line)}
                        onChange={() => toggle(r.line)}
                      />
                      <div className="grow">
                        <b>{fmtDateFull(r.date)}</b>
                        {r.parts.map((p) => (
                          <div key={p.service}>
                            {p.service} {fmtYen(p.amount)} ・ {p.count === null ? '件数は空' : `${p.count}件`}
                          </div>
                        ))}
                        <div className="sub">{describe(r)}</div>
                        {same && (
                          <div className="err">
                            この日の記録がもうあります:{' '}
                            {same.map((x) => `${x.service} ${fmtYen(x.amount)}`).join(' / ')}
                          </div>
                        )}
                        {r.notes.map((n) => (
                          <div key={n} className="note">
                            {n}
                          </div>
                        ))}
                      </div>
                    </label>
                  )
                })}
              </div>
            )}
          </>
        )}

        {!preview && batches.length > 0 && (
          <div className="card card-pad">
            <h2 className="card-h" style={{ margin: 0 }}>
              まとめて入れた分
            </h2>
            {batches.map((b) => (
              <div key={b.id} className="bulkrow num">
                <div className="grow">
                  <b>{b.count}件</b>
                  <div className="sub">
                    {fmtDateFull(b.from)}〜{fmtDateFull(b.to)}の稼働
                  </div>
                  <div className="sub">{new Date(b.at).toLocaleString('ja-JP')}に入力</div>
                </div>
                <button className="btn danger-text" disabled={saving} onClick={() => setUndoing(b)}>
                  取り消す
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      {preview && (
        <div className="savebar">
          <button
            className="btn primary"
            disabled={chosen.length === 0 || saving || !vehicleId}
            onClick={() => setConfirming(true)}
          >
            {saving ? '保存しています…' : `チェックした${chosen.length}件を保存する`}
          </button>
          <p className="note num">
            売上の合計 {fmtYen(chosen.reduce((t, r) => t + totalParts(r.parts).amount, 0))}
          </p>
        </div>
      )}
      <ConfirmDialog
        open={confirming}
        title={`${chosen.length}件を保存しますか?`}
        body={[
          '「あとから入力」の印を付けて入れます。',
          preview && preview.errors.length > 0 ? `読めなかった${preview.errors.length}行は入りません。` : '',
          preview && preview.rows.length > chosen.length
            ? `チェックを外した${preview.rows.length - chosen.length}行も入りません。`
            : '',
          'あとで、まとめて取り消せます。',
        ].join('')}
        confirmLabel="保存する"
        onConfirm={() => void save()}
        onCancel={() => setConfirming(false)}
      />
      <ConfirmDialog
        open={undoing !== null}
        title="まとめて入れた分を取り消しますか?"
        body={
          undoing &&
          `この回に入れた${undoing.count}件だけを消します。あとから直した内容も消えます。ほかの記録は残ります。`
        }
        confirmLabel="取り消す"
        onConfirm={() => undoing && void undo(undoing)}
        onCancel={() => setUndoing(null)}
      />
    </section>
  )
}
