/** 売上の目標(純粋関数)。決めていないものは null */
import { PERIODS, type Period } from './period'

export type Goals = Record<Period, number | null>

export const NO_GOALS: Goals = { day: null, week: null, month: null }

const isGoal = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v > 0

/** 保存した値・バックアップの値を読む。おかしな値は「決めていない」にする */
export function parseGoals(value: unknown): Goals {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Partial<Goals>
  const goals = { ...NO_GOALS }
  for (const p of PERIODS) {
    const goal = v[p]
    if (isGoal(goal)) goals[p] = goal
  }
  return goals
}

/** 達成した割合(%)。切り捨て(届く前に100%と出さない) */
export const goalPercent = (amount: number, goal: number): number =>
  Math.floor((amount / goal) * 100)
