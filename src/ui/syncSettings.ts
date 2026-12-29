/**
 * 送り先のURL・合言葉と、送信の状態。この端末の中だけに置く。
 * 記録のデータベースとは別の場所(localStorage)にして、バックアップのファイルに入らず、
 * バックアップを読み込んでも消えないようにする。
 */
import { useMemo, useSyncExternalStore } from 'react'
import type { SyncFailure, SyncSettings } from '../logic/sync'

const KEY = 'delivery-log-sync'

export interface SyncState extends SyncSettings {
  /** 本物の記録を自動で送るか。本人が入れるまで送らない */
  auto: boolean
  /** メモを送る設定を入れた日時(ISO)。空なら送らない。これより前からある記録のメモは送らない */
  memoFrom: string
  /** 最後に送れた中身の印。今の中身と違えば「まだ送っていない」 */
  sentDigest: string
  /** 最後に送れた日時(ISO) */
  sentAt: string
  pending: boolean
  failure: SyncFailure | null
}

const EMPTY: SyncState = {
  url: '',
  secret: '',
  auto: false,
  memoFrom: '',
  sentDigest: '',
  sentAt: '',
  pending: false,
  failure: null,
}

const listeners = new Set<() => void>()
const read = (): string => {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}
function parse(raw: string): SyncState {
  try {
    const v = JSON.parse(raw || '{}') as Partial<SyncState>
    const text = (s: unknown) => (typeof s === 'string' ? s : '')
    return {
      url: text(v.url),
      secret: text(v.secret),
      auto: v.auto === true,
      memoFrom: text(v.memoFrom),
      sentDigest: text(v.sentDigest),
      sentAt: text(v.sentAt),
      pending: v.pending === true,
      failure: v.failure ?? null,
    }
  } catch {
    return EMPTY
  }
}

export const loadSyncState = (): SyncState => parse(read())

/** 変えるところだけ渡す。送り先が変わったら、送った印は消す */
export function updateSyncState(patch: Partial<SyncState>): void {
  const old = loadSyncState()
  const moved = patch.url !== undefined && patch.url !== old.url
  localStorage.setItem(
    KEY,
    JSON.stringify({ ...old, ...(moved && { sentDigest: '', sentAt: '', failure: null }), ...patch }),
  )
  listeners.forEach((f) => f())
}

export function clearSyncState(): void {
  localStorage.removeItem(KEY)
  listeners.forEach((f) => f())
}

export function useSyncState(): SyncState {
  const raw = useSyncExternalStore((f) => {
    listeners.add(f)
    return () => listeners.delete(f)
  }, read)
  return useMemo(() => parse(raw), [raw])
}

export const fmtSentAt = (iso: string): string =>
  iso === ''
    ? 'まだありません'
    : new Date(iso).toLocaleString('ja-JP', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })

export function syncSummary(s: SyncState): string {
  if (!s.auto) return '自動で送る設定(今は送っていません)'
  if (s.pending) return `まだ送れていない記録があります ・ 最後に送れた日時: ${fmtSentAt(s.sentAt)}`
  return `最後に送れた日時: ${fmtSentAt(s.sentAt)}`
}
