/** 天気のアイコン(線画+淡い塗り)。絵文字は機種で見た目が変わるので使わない */
import type { ReactNode } from 'react'

const CLOUD = 'M7 15.5a4 4 0 0 1-.3-8 5.5 5.5 0 0 1 10.6 1.1 3.5 3.5 0 0 1-.3 6.9z'

const WEATHER: Record<string, { color: string; shape: ReactNode }> = {
  晴れ: {
    color: '#e88a00',
    shape: (
      <>
        <circle cx="12" cy="12" r="4.2" fill="#ffd257" />
        <path d="M12 2.5v2.3M12 19.2v2.3M2.5 12h2.3M19.2 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
      </>
    ),
  },
  くもり: {
    color: '#66778a',
    shape: <path d={CLOUD} transform="translate(0 1.5)" fill="#d9e1ea" />,
  },
  雨: {
    color: '#1d6fd0',
    shape: (
      <>
        <path d={CLOUD} transform="translate(0 -1.5)" fill="#d3e5fa" />
        <path d="M8 17.5l-1 3M12.5 17.5l-1 3M17 17.5l-1 3" />
      </>
    ),
  },
  雪: {
    color: '#2795bd',
    shape: <path d="M12 2.5v19M3.8 7.2l16.4 9.6M20.2 7.2L3.8 16.8M9.5 4l2.5 2.3L14.5 4M9.5 20l2.5-2.3 2.5 2.3M3.6 10.6l3.2-1-.7-3.3M20.4 13.4l-3.2 1 .7 3.3M20.4 10.6l-3.2-1 .7-3.3M3.6 13.4l3.2 1-.7 3.3" />,
  },
  // 選択肢からは外したが、前に保存した記録に残っている
  強風: {
    color: '#4c7f86',
    shape: <path d="M3 9h10.5a2.7 2.7 0 1 0-2.6-3.5M3 13h15.2a2.7 2.7 0 1 1-2.6 3.5M3 17h7.5" />,
  },
}

export const weatherColor = (name: string): string => WEATHER[name]?.color ?? '#617082'

/** label を付けると、文字の代わりとして読み上げられる。知らない天気は文字で出す */
export function WeatherIcon({ name, size, label = false }: { name: string; size: number; label?: boolean }) {
  const w = WEATHER[name]
  if (!w) return label ? <span className="sub">{name}</span> : null
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={w.color}
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...(label ? { role: 'img', 'aria-label': name } : { 'aria-hidden': true })}
    >
      {w.shape}
    </svg>
  )
}
