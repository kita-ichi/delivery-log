/** 自分の表へ送る設定。見本のテストと、本物の記録の自動送信 */
import { useState } from 'react'
import { isSyncUrl, sendSample, type SyncFailure } from '../../logic/sync'
import { useApp } from '../AppContext'
import { ConfirmDialog, ModalAppBar } from '../components'
import { runSync } from '../syncJob'
import { clearSyncState, fmtSentAt, updateSyncState, useSyncState } from '../syncSettings'

const FAILURES: Record<SyncFailure, string> = {
  old: '受け取り口のプログラムが古いので、気温・メモ・「あとから入力」の印のどれかが表に入りません。新しいものに貼り替えてください',
  secret: '合言葉が違います。もう一度コピーして貼ってください',
  setup: '表の準備がまだです。Googleの画面で setup を実行してください',
  busy: '混み合っています。あとで自動で送り直します',
  shrink:
    '表にある記録が、この端末に見つかりません。機種変更や故障のときは、先にバックアップを読み込んでください。表は変えていません',
  offline:
    '返事を受け取れませんでした。電波を確かめてください。何度も続くときは、受け取り口の「アクセスできるユーザー」が「全員」かを確かめてください',
  rejected: '受け取り口でエラーになりました。受け取り口のプログラムが新しいかを確かめてください',
}

export function SyncScreen() {
  const { navigate, showToast } = useApp()
  const state = useSyncState()
  const [form, setForm] = useState({ url: state.url, secret: state.secret })
  const [sending, setSending] = useState(false)
  const [sample, setSample] = useState<{ ok: boolean; text: string } | null>(null)
  const [confirming, setConfirming] = useState<'auto' | 'memo' | 'shrink' | null>(null)
  const url = form.url.trim()
  const secret = form.secret.trim()
  const urlBad = url !== '' && !isSyncUrl(url)
  const ready = isSyncUrl(url) && secret !== ''

  const run = async (work: () => Promise<void>) => {
    if (sending) return
    setSending(true)
    setSample(null)
    try {
      await work()
    } catch (err) {
      console.error('表への送信に失敗:', err)
      showToast('うまくいきませんでした。もう一度お試しください')
    } finally {
      setSending(false)
    }
  }
  const trySample = () =>
    run(async () => {
      updateSyncState({ url, secret })
      const r = await sendSample({ url, secret })
      setSample(
        !r.ok
          ? { ok: false, text: FAILURES[r.reason] }
          : {
              ok: true,
              text:
                r.result === 'added'
                  ? '届きました。見本の行を1つ足しました'
                  : '届きました。同じ見本の行を書き直しました(行は増えていません)',
            },
      )
    })
  const start = () =>
    run(async () => {
      updateSyncState({ url, secret, auto: true, pending: true, failure: null })
      await runSync()
    })
  /** 受け取り口がメモに対応しているかを見本で確かめてから、設定を入れる */
  const startMemo = () =>
    run(async () => {
      const r = await sendSample({ url: state.url, secret: state.secret })
      if (r.ok) {
        updateSyncState({ memoFrom: new Date().toISOString() })
        setSample({ ok: true, text: 'これから新しく記録する稼働のメモを送ります' })
      } else setSample({ ok: false, text: FAILURES[r.reason] })
    })
  const clear = () => {
    clearSyncState()
    setForm({ url: '', secret: '' })
    setSample(null)
    showToast('送り先と合言葉を消しました')
  }

  return (
    <section className="screen">
      <ModalAppBar title="表へ送る" onClose={() => navigate({ name: 'settings' })} />
      <div className="body-pad" style={{ gap: 12 }}>
        <div className="list">
          <div className="row static">
            <div className="grow">
              <div style={{ fontWeight: 700 }}>記録を自動で送る</div>
              <div className="sub">
                日付・時刻・休憩・距離・天気・気温・売上・件数を送ります。メーター・車両は送りません
              </div>
            </div>
            <span className="switch">
              <input
                type="checkbox"
                checked={state.auto}
                disabled={sending || (!state.auto && !ready)}
                onChange={(e) =>
                  e.target.checked ? setConfirming('auto') : updateSyncState({ auto: false })
                }
                aria-label="記録を自動で送る"
              />
              <span className="knob" />
            </span>
          </div>
          <div className="row static">
            <div className="grow">
              <div style={{ fontWeight: 700 }}>感想・メモも送る</div>
              <div className="sub">
                これを入れたあとに、新しく記録した稼働の分だけ送ります。今までの稼働のメモは送りません
              </div>
            </div>
            <span className="switch">
              <input
                type="checkbox"
                checked={state.auto && state.memoFrom !== ''}
                disabled={sending || !state.auto}
                onChange={(e) => {
                  setSample(null)
                  if (e.target.checked) setConfirming('memo')
                  else updateSyncState({ memoFrom: '' })
                }}
                aria-label="感想・メモも送る"
              />
              <span className="knob" />
            </span>
          </div>
        </div>
        {state.auto && (
          <div className={state.failure ? 'warnchip' : 'card card-pad'} role="status">
            {sending
              ? '送っています…'
              : state.failure
                ? FAILURES[state.failure]
                : state.pending
                  ? 'まだ送れていない記録があります'
                  : '全部送れています'}
            <div className="sub num">最後に送れた日時: {fmtSentAt(state.sentAt)}</div>
          </div>
        )}
        {state.auto && state.failure === 'shrink' && (
          <button className="btn secondary" disabled={sending} onClick={() => setConfirming('shrink')}>
            自分で消したので、このまま送る
          </button>
        )}

        <div className="field">
          <label htmlFor="sync-url">送り先のURL</label>
          <input
            id="sync-url"
            type="text"
            className="txt"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            disabled={state.auto}
            value={form.url}
            onChange={(e) => setForm({ ...form, url: e.target.value })}
          />
          {urlBad && (
            <div className="err">https://script.google.com/ で始まり、/exec で終わるURLを貼ってください</div>
          )}
        </div>
        <div className="field">
          <label htmlFor="sync-secret">合言葉</label>
          <input
            id="sync-secret"
            type="password"
            className="txt"
            autoComplete="off"
            disabled={state.auto}
            value={form.secret}
            onChange={(e) => setForm({ ...form, secret: e.target.value })}
          />
        </div>
        <p className="sub" style={{ margin: '0 4px' }}>
          URLと合言葉は、この端末の中だけに保存します。バックアップのファイルには入りません。
          {state.auto && '変えるときは、先に「記録を自動で送る」を切ってください。'}
        </p>
        {!state.auto && (
          <button className="btn secondary" disabled={!ready || sending} onClick={() => void trySample()}>
            {sending ? '送っています…' : '見本を1件送る(テスト)'}
          </button>
        )}
        {sample && (
          <div className={sample.ok ? 'card card-pad' : 'warnchip'} role="status">
            {sample.text}
          </div>
        )}
        {!state.auto && (form.url !== '' || form.secret !== '') && (
          <button className="btn danger-text" disabled={sending} onClick={clear}>
            送り先と合言葉を消す
          </button>
        )}
      </div>
      {state.auto && (
        <div className="savebar">
          <button
            className="btn primary"
            disabled={sending || !state.pending}
            onClick={() => void run(async () => void (await runSync()))}
          >
            {sending ? '送っています…' : '今すぐ送る'}
          </button>
        </div>
      )}
      <ConfirmDialog
        open={confirming !== null}
        title={
          confirming === 'shrink'
            ? 'このまま送りますか?'
            : confirming === 'memo'
              ? '感想・メモも送りますか?'
              : '自動で送り始めますか?'
        }
        body={
          confirming === 'shrink'
            ? 'この端末に無い記録は、表で「削除」の印が付きます。'
            : confirming === 'memo'
              ? 'これから新しく記録する稼働の感想・メモを、自分の表へ送ります。今までの稼働のメモは送りません。見本を1件送って、受け取り口を確かめます。'
              : '今までの記録も、まとめて表へ送ります。このあとは、記録を保存・修正・削除するたびに送ります。'
        }
        confirmLabel={confirming === 'shrink' ? 'このまま送る' : '送り始める'}
        onConfirm={() => {
          const kind = confirming
          setConfirming(null)
          if (kind === 'shrink') void run(async () => void (await runSync(true)))
          else void (kind === 'memo' ? startMemo() : start())
        }}
        onCancel={() => setConfirming(null)}
      />
    </section>
  )
}
