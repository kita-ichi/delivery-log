/** サービスごとの色(各社の公式アプリのアイコンの色に合わせた目安)。ロゴは使わない */
import type { CSSProperties } from 'react'

interface ServiceColor {
  color: string
  /** color の上に置く文字の色 */
  ink: string
}

const COLORS: Record<string, ServiceColor> = {
  'Uber Eats': { color: '#06c167', ink: '#000000' },
  出前館: { color: '#da3634', ink: '#ffffff' },
  ロケットナウ: { color: '#0048a0', ink: '#ffffff' },
}
const OTHER: ServiceColor = { color: '#617082', ink: '#ffffff' }

const colorOf = (service: string): ServiceColor => COLORS[service] ?? OTHER

/** 色で塗る(選んだチップ・サービス名の札) */
export const serviceFill = (service: string): CSSProperties => {
  const { color, ink } = colorOf(service)
  return { background: color, borderColor: color, color: ink }
}
/** 枠だけ色を付ける(選んでいないチップ) */
export const serviceOutline = (service: string): CSSProperties => ({
  borderColor: colorOf(service).color,
})
/** 左端に色の線を付ける(入力欄・サービス別の行) */
export const serviceEdge = (service: string): CSSProperties => ({
  borderLeft: `6px solid ${colorOf(service).color}`,
})
