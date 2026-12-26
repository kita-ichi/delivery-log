/** 目標までの進み具合(売上の画面とホーム) */
import { goalPercent } from '../logic/goals'
import type { Period } from '../logic/period'
import { fmtYen } from './format'

/** 今を含む期間の呼び方 */
export const NOW_LABELS: Record<Period, string> = { day: '今日', week: '今週', month: '今月' }

export function GoalBar({ period, amount, goal }: { period: Period; amount: number; goal: number }) {
  const percent = goalPercent(amount, goal)
  const done = amount >= goal
  return (
    <div className={`goalbar num${done ? ' done' : ''}`}>
      <div className="line">
        <b>{NOW_LABELS[period]}の目標</b>
        <span>
          <b>{fmtYen(amount)}</b> / {fmtYen(goal)}
        </span>
      </div>
      <div
        className="track"
        role="progressbar"
        aria-label={`${NOW_LABELS[period]}の目標`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, percent)}
      >
        <span style={{ width: `${Math.min(100, percent)}%` }} />
      </div>
      <div className="line sub">
        <span>{percent}%</span>
        <span>{done ? '達成しました' : `あと ${fmtYen(goal - amount)}`}</span>
      </div>
    </div>
  )
}
