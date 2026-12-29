/** 本物の記録を送る。同時に動くのは1つだけ。動いている間の変更は、終わってからもう一度送る */
import { db } from '../db/database'
import { isSyncUrl, sendAll, toSyncRecords, type SyncResult } from '../logic/sync'
import { loadSyncState, updateSyncState } from './syncSettings'

async function digestOf(text: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** 送る必要が無ければ null */
async function sendOnce(confirmShrink: boolean): Promise<SyncResult | null> {
  const { url, secret, auto, memoFrom, undoneBatch } = loadSyncState()
  if (!auto || !isSyncUrl(url) || secret === '') return null
  const all = await db.earnings.toArray()
  const records = toSyncRecords(all, memoFrom)
  // 消し終わる前に読んだときは、まだ通さない
  const undone = undoneBatch !== '' && !all.some((r) => r.batchId === undoneBatch)
  const digest = await digestOf(JSON.stringify(records))
  const before = loadSyncState()
  if (before.sentDigest === digest) {
    // 送る前に元へ戻したときなど。もう表と同じ
    if (before.pending || before.failure) updateSyncState({ pending: false, failure: null })
    return null
  }
  updateSyncState({ pending: true })
  const result = await sendAll({ url, secret }, records, confirmShrink || undone)
  // 送っている間に、送り先を消した・変えた・止めたときは、結果を書かない
  const now = loadSyncState()
  if (!now.auto || now.url !== url || now.secret !== secret) return null
  updateSyncState(
    result.ok
      ? {
          sentDigest: digest,
          sentAt: new Date().toISOString(),
          pending: false,
          failure: null,
          ...(undone && now.undoneBatch === undoneBatch ? { undoneBatch: '' } : {}),
        }
      : { pending: true, failure: result.reason },
  )
  return result
}

let running: Promise<SyncResult | null> | null = null
let again = false

export function runSync(confirmShrink = false): Promise<SyncResult | null> {
  if (running) {
    again = true
    return running
  }
  running = (async () => {
    let result = await sendOnce(confirmShrink)
    while (again) {
      again = false
      // 失敗の直後は続けて送らない(次に開いたとき・電波が戻ったときに送る)
      if (result && !result.ok) break
      result = (await sendOnce(false)) ?? result
    }
    return result
  })().finally(() => {
    running = null
    again = false
  })
  return running
}
