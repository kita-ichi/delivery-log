/** 記録が変わったとき・開いたとき・電波が戻ったときに、表へ送る(画面には何も出さない) */
import { useEffect } from 'react'
import { liveQuery } from 'dexie'
import { db } from '../db/database'
import { useApp } from './AppContext'
import { runSync } from './syncJob'

export function SyncRunner() {
  const { ready, showToast } = useApp()
  useEffect(() => {
    if (!ready) return
    const run = () => {
      runSync()
        .then((r) => {
          // 電波や混雑は次に送り直すので知らせない。直さないと送れないものだけ知らせる
          if (r && !r.ok && r.reason !== 'offline' && r.reason !== 'busy') {
            showToast('表へ送れていません。設定の「表へ送る」を見てください')
          }
        })
        .catch((err) => console.error('表への送信に失敗:', err))
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') run()
    }
    // 追加・修正・削除・バックアップの読み込みのどれでも動く。開いたときにも1回動く
    const watching = liveQuery(() => db.earnings.toArray()).subscribe({
      next: run,
      error: (err) => console.error('記録の見張りに失敗:', err),
    })
    window.addEventListener('online', run)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      watching.unsubscribe()
      window.removeEventListener('online', run)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ready, showToast])
  return null
}
