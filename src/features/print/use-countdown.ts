import { useEffect, useRef } from 'react'
import { Countdown } from './countdown'

/** Calls back after `ms`, not counting the time the page is in the background or `isPaused`. */
export function useCountdown(ms: number | null, isPaused: boolean, onEnd: () => void): void {
  const latest = useRef(onEnd)
  useEffect(() => {
    latest.current = onEnd
  })
  const countdown = useRef<Countdown | null>(null)
  useEffect(() => {
    if (ms === null) return
    const current = new Countdown(ms, () => latest.current())
    countdown.current = current
    return () => {
      current.pause()
      countdown.current = null
    }
  }, [ms])
  useEffect(() => {
    if (ms === null) return
    const update = () => {
      if (isPaused || document.hidden) countdown.current?.pause()
      else countdown.current?.start()
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [ms, isPaused])
}
