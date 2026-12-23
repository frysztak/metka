import { useSyncExternalStore } from 'react'

export const themes = ['light', 'dark', 'system'] as const
export type Theme = (typeof themes)[number]

const STORAGE_KEY = 'metka-theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'
const THEME_COLORS = { light: '#ffffff', dark: '#09090b' } as const

/**
 * Applies the stored theme. Inlined into <head> by the root route so it runs before first paint;
 * it is stringified, so it must not reference anything outside its own body.
 */
function applyTheme(storageKey: string, darkQuery: string, light: string, dark: string) {
  let theme: string | null = null
  try {
    theme = localStorage.getItem(storageKey)
  } catch {
    // Storage can be blocked; fall back to the system theme.
  }
  const isDark = theme === 'dark' || (theme !== 'light' && matchMedia(darkQuery).matches)
  document.documentElement.classList.toggle('dark', isDark)
  // Created here rather than rendered by React, which would add a second tag on hydration.
  let meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
  if (!meta) {
    meta = document.createElement('meta')
    meta.name = 'theme-color'
    document.head.append(meta)
  }
  meta.content = isDark ? dark : light
}

const args = [STORAGE_KEY, DARK_QUERY, THEME_COLORS.light, THEME_COLORS.dark] as const

export const themeScript = `(${applyTheme.toString()})(${args.map((arg) => JSON.stringify(arg)).join(',')})`

const listeners = new Set<() => void>()

function notify() {
  applyTheme(...args)
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    matchMedia(DARK_QUERY).addEventListener('change', notify)
    window.addEventListener('storage', notify)
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      matchMedia(DARK_QUERY).removeEventListener('change', notify)
      window.removeEventListener('storage', notify)
    }
  }
}

function getTheme(): Theme {
  const stored = localStorage.getItem(STORAGE_KEY)
  return themes.find((theme) => theme === stored) ?? 'system'
}

export function setTheme(theme: Theme) {
  localStorage.setItem(STORAGE_KEY, theme)
  notify()
}

export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getTheme, () => 'system')
}
