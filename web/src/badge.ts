/** How many flashcards are due, on the icon of the installed app. It changes only while the app runs: nothing wakes it for this. */
import { useEffect, useState } from 'preact/hooks'
import { isAppleTouch } from './device.ts'
import { dueCards, type Card } from './library/words.ts'

const Key = 'vayana.badge'
const Minute = 60_000

export const canBadge = 'setAppBadge' in navigator
export const badgeOn = () => localStorage.getItem(Key) === 'on'

/** False when the user does not allow it. An iPad or iPhone counts the badge as a notification, and asks. */
export async function setBadge(on: boolean): Promise<boolean> {
  if (on && isAppleTouch && 'Notification' in window && await Notification.requestPermission() !== 'granted') return false
  if (on) localStorage.setItem(Key, 'on')
  else localStorage.removeItem(Key)
  dispatchEvent(new Event(Key))
  return true
}

export function useBadge(cards: readonly Card[] | undefined): void {
  const [on, setOn] = useState(badgeOn)
  useEffect(() => {
    const changed = () => setOn(badgeOn())
    addEventListener(Key, changed)
    return () => removeEventListener(Key, changed)
  }, [])
  useEffect(() => {
    if (!canBadge || !cards) return
    const show = () => {
      const due = on ? dueCards(cards, Date.now()).length : 0
      void (due ? navigator.setAppBadge(due) : navigator.clearAppBadge()).catch(() => undefined)
    }
    show()
    if (!on) return
    const timer = setInterval(show, Minute)
    document.addEventListener('visibilitychange', show)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', show)
    }
  }, [cards, on])
}
