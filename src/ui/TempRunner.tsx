/** 気温がまだ無い記録に、その日の最高・最低気温を入れる(画面には何も出さない) */
import { useEffect } from 'react'
import { liveQuery } from 'dexie'
import { db } from '../db/database'
import { deliveryRepository } from '../db/repositories'
import { fetchDayTemp, needsTemp } from '../logic/temperature'
import { useApp } from './AppContext'
import { useTempPlace } from './tempPlace'

export function TempRunner() {
  const { ready } = useApp()
  const code = useTempPlace()?.code
  useEffect(() => {
    if (!ready || !code) return
    let stopped = false
    let running = false
    let again = false
    const fill = async () => {
      const now = Date.now()
      const dates = new Set((await db.earnings.toArray()).filter((r) => needsTemp(r, now)).map((r) => r.date))
      for (const date of dates) {
        const temp = await fetchDayTemp(code, date, now)
        if (stopped) return
        if (temp) await deliveryRepository.fillTemp(date, temp)
      }
    }
    const run = async () => {
      if (running) {
        again = true
        return
      }
      running = true
      try {
        do {
          again = false
          await fill()
        } while (again && !stopped)
      } catch (err) {
        // 電波が無いときなど。次に開いたとき・記録が変わったときに、もう一度取る
        console.warn('気温を取れませんでした:', err)
      } finally {
        running = false
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void run()
    }
    const watching = liveQuery(() => db.earnings.toArray()).subscribe({
      next: () => void run(),
      error: (err) => console.error('記録の見張りに失敗:', err),
    })
    const onOnline = () => void run()
    window.addEventListener('online', onOnline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      watching.unsubscribe()
      window.removeEventListener('online', onOnline)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [ready, code])
  return null
}
