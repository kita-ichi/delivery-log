/**
 * リマインダーの共通表示部品(デザインガイド 5.16)
 * - ReminderStatusBadge: 「超過」「そろそろ」のバッジ / ok・unknown は素のテキスト(5.16.2)
 * - ReminderBar: ホーム(S-01)のヒーロー直下のバー(5.16.3)
 */
import type { ReminderJudgement, ReminderStatus } from '../logic/reminder'
import {
  REMINDER_STATUS_LABELS,
  formatReminderRemaining,
  formatReminderRemainingShort,
  isAlertStatus,
  reminderBarActionLabel,
} from '../logic/reminderDisplay'
import { AlertCircleIcon, AlertTriangleIcon, ChevronRightIcon } from './icons'

/** ステータスのアイコン(overdue=丸に「!」塗り / soon=三角に「!」線画。5.16.6) */
export function ReminderStatusIcon({
  status,
  size = 20,
}: {
  status: ReminderStatus
  size?: number
}) {
  if (status === 'overdue') return <AlertCircleIcon size={size} />
  if (status === 'soon') return <AlertTriangleIcon size={size} />
  return null
}

/**
 * ステータス表示(5.16.2)。
 * `overdue` / `soon` はバッジ、`ok` / `unknown` は 13px の素のテキスト
 * (全行にバッジが並ぶと「注意が必要」の重みが消えるため)。
 */
export function ReminderStatusBadge({ status }: { status: ReminderStatus }) {
  const label = REMINDER_STATUS_LABELS[status]
  if (!isAlertStatus(status)) return <span className="st-plain">{label}</span>
  return <span className={`badge ${status}`}>{label}</span>
}

/**
 * ホームのリマインダーバー(S-01 / 5.16.3)。
 *
 * - **高さ48px固定・常に1行**。最優先1件だけを出し、残りは右ラベルに畳む
 * - **行全体で1つのボタン**(入れ子のボタンを置かない=狙いを外して別画面に飛ばない)
 * - 該当0件(`top === null`)なら**DOMごと出さない**
 */
export function ReminderBar({
  top,
  alertCount,
  label,
  onClick,
}: {
  /** 最優先の1件(`pickHomeReminder()`)。null ならバーを描かない */
  top: ReminderJudgement | null
  /** 警告の総件数(overdue + soon。右ラベル「ほか◯件」に使う) */
  alertCount: number
  /** 項目名(`maintenanceTargetLabel()` で解決したもの) */
  label: string
  onClick: () => void
}) {
  if (top === null) return null
  const status = formatReminderRemaining(top, 'home')
  const action = reminderBarActionLabel(alertCount)
  const destination = alertCount <= 1 ? 'メンテを記録する' : 'リマインダー設定を開く'
  return (
    <button
      type="button"
      className={`rem-bar ${top.status}`}
      onClick={onClick}
      /* 5.16.7: ステータスと行き先を読み上げに含める */
      aria-label={`リマインダー: ${label} ${status}。${
        alertCount > 1 ? `ほか${alertCount - 1}件。` : ''
      }${destination}`}
    >
      <span className="edge" aria-hidden="true" />
      <span className="ic" aria-hidden="true">
        <ReminderStatusIcon status={top.status} />
      </span>
      <span className="nm">{label}</span>
      <span className="st num">{status}</span>
      <span className="act">{action}</span>
      <span className="chev" aria-hidden="true">
        <ChevronRightIcon size={18} />
      </span>
    </button>
  )
}

/**
 * ホームの「次のメンテナンス」1行(S-01 / F-12c)。
 *
 * 「オイル交換 … あと 400km」を**1行44px**で出す。バー(`ReminderBar`)との違いは、
 * **まだ余裕がある項目(`ok`)も出す**こと — 「あと何km」を知りたいのは期限前なので、
 * 警告だけを出すバーでは足りない。タップするとその項目のメンテ入力へ行く。
 *
 * 残りが書けない項目(未記録)は `upcomingReminders()` の時点で除かれている。
 */
export function ReminderUpcomingRow({
  judgement,
  label,
  onClick,
}: {
  judgement: ReminderJudgement
  label: string
  onClick: () => void
}) {
  const remaining = formatReminderRemainingShort(judgement)
  if (remaining === null) return null
  return (
    <button
      type="button"
      className={`rem-up ${judgement.status}`}
      onClick={onClick}
      aria-label={`${label} ${remaining}。メンテを記録する`}
    >
      <span className="nm">{label}</span>
      <span className="st num">{remaining}</span>
      <span className="chev" aria-hidden="true">
        <ChevronRightIcon size={16} />
      </span>
    </button>
  )
}
