import type { ReactNode } from 'react'
import { m } from '@/paraglide/messages'
import { IssuesButton, SelectionToolbar, ZoomToolbar } from '../canvas/toolbars'
import { EditorHeader, type HeaderProps } from '../header'
import { LeftPanel } from '../panels/left-panel'
import { PropertiesPanel } from '../panels/properties'

/** Room for the toolbars and the rulers. */
export const desktopInsets = { top: 92, right: 48, bottom: 84, left: 64 }

export function DesktopLayout(props: HeaderProps & { canvas: ReactNode; banner: ReactNode }) {
  const { canvas, banner, ...header } = props
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <EditorHeader {...header} />
      {banner}
      <div className="flex min-h-0 flex-1">
        <LeftPanel />
        <main
          aria-label={m.editor_canvas()}
          className="@container relative min-w-0 flex-1 bg-zinc-50 dark:bg-zinc-900"
        >
          {canvas}
          <SelectionToolbar />
          <IssuesButton className="absolute top-4 right-4" />
          <ZoomToolbar />
        </main>
        <PropertiesPanel />
      </div>
    </div>
  )
}
