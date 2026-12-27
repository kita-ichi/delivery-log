/**
 * 送り先のURLと合言葉。この端末の中だけに置く。
 * 記録のデータベースとは別の場所(localStorage)にして、バックアップのファイルに入らず、
 * バックアップを読み込んでも消えないようにする。
 */
import type { SyncSettings } from '../logic/sync'

const KEY = 'delivery-log-sync'

export function loadSyncSettings(): SyncSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<SyncSettings>
    return {
      url: typeof v.url === 'string' ? v.url : '',
      secret: typeof v.secret === 'string' ? v.secret : '',
    }
  } catch {
    return { url: '', secret: '' }
  }
}
export const saveSyncSettings = (s: SyncSettings): void =>
  localStorage.setItem(KEY, JSON.stringify(s))
export const clearSyncSettings = (): void => localStorage.removeItem(KEY)
