/** 自分の表へ自動で送る設定。今は見本1件のテストだけ */
import { useState } from 'react'
import { isSyncUrl, sendSample, type SyncResult } from '../../logic/sync'
import { useApp } from '../AppContext'
import { ModalAppBar } from '../components'
import { clearSyncSettings, loadSyncSettings, saveSyncSettings } from '../syncSettings'

function messageOf(r: SyncResult): string {
  if (r.ok) {
    return r.result === 'added'
      ? '届きました。見本の行を1つ足しました'
      : '届きました。同じ見本の行を書き直しました(行は増えていません)'
  }
  switch (r.reason) {
    case 'secret':
      return '合言葉が違います。もう一度コピーして貼ってください'
    case 'setup':
      return '表の準備がまだです。Googleの画面で setup を実行してください'
    case 'busy':
      return '混み合っています。少し待ってから、もう一度送ってください'
    case 'offline':
      return '返事を受け取れませんでした。電波と、受け取り口の「アクセスできるユーザー」が「全員」かを確かめてください'
    case 'rejected':
      return '受け取り口でエラーになりました。班に知らせてください'
  }
}

export function SyncScreen() {
  const { navigate, showToast } = useApp()
  const [form, setForm] = useState(loadSyncSettings)
  const [sending, setSending] = useState(false)
  const [result, setResult] = useState<SyncResult | null>(null)
  const url = form.url.trim()
  const secret = form.secret.trim()
  const urlBad = url !== '' && !isSyncUrl(url)
  const ready = isSyncUrl(url) && secret !== ''

  const send = async () => {
    if (!ready || sending) return
    setSending(true)
    setResult(null)
    try {
      saveSyncSettings({ url, secret })
      setResult(await sendSample({ url, secret }))
    } catch (err) {
      console.error('送り先の保存に失敗:', err)
      showToast('設定を保存できませんでした')
    } finally {
      setSending(false)
    }
  }
  const clear = () => {
    clearSyncSettings()
    setForm({ url: '', secret: '' })
    setResult(null)
    showToast('送り先と合言葉を消しました')
  }

  return (
    <section className="screen">
      <ModalAppBar title="表へ送る(テスト)" onClose={() => navigate({ name: 'settings' })} />
      <div className="body-pad" style={{ gap: 12 }}>
        <p className="sub" style={{ margin: '0 4px' }}>
          作りものの見本を1件だけ送ります。あなたの記録は送りません。
        </p>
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
            value={form.secret}
            onChange={(e) => setForm({ ...form, secret: e.target.value })}
          />
        </div>
        <p className="sub" style={{ margin: '0 4px' }}>
          URLと合言葉は、この端末の中だけに保存します。バックアップのファイルには入りません。
        </p>
        {result && (
          <div className={result.ok ? 'card card-pad' : 'warnchip'} role="status">
            {messageOf(result)}
          </div>
        )}
        {(form.url !== '' || form.secret !== '') && (
          <button className="btn danger-text" disabled={sending} onClick={clear}>
            送り先と合言葉を消す
          </button>
        )}
      </div>
      <div className="savebar">
        <button className="btn primary" disabled={!ready || sending} onClick={() => void send()}>
          {sending ? '送っています…' : '見本を1件送る'}
        </button>
      </div>
    </section>
  )
}
