import { createContext, use } from 'react'

export interface AppActions {
  openPalette: () => void
  /** Lets the user pick a Metka file, see `openFile`. */
  pickFile: () => void
  /** Creates a new label in a size that the user enters. */
  openSizeDialog: () => void
}

export const AppActionsContext = createContext<AppActions | null>(null)

/** Things that can be started from several screens and from the command palette. */
export function useAppActions(): AppActions {
  const actions = use(AppActionsContext)
  if (!actions) throw new Error('useAppActions needs AppActionsProvider')
  return actions
}
