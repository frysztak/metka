import { m } from '@/paraglide/messages'
import { formatShortcut, isApplePlatform, shortcutColumns, shortcuts } from '../shortcuts'
import { DialogFrame } from './dialog-frame'

interface ShortcutsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function ShortcutsDialog(props: ShortcutsDialogProps) {
  return (
    <DialogFrame
      {...props}
      title={m.shortcuts_title()}
      // The keys are already those of this device; the note helps on the next one.
      note={isApplePlatform() ? m.shortcuts_note() : undefined}
      className="sm:max-w-190"
    >
      <div className="grid gap-x-10 gap-y-4.5 px-6 py-5 sm:grid-cols-2">
        {shortcutColumns.map((groups) => (
          <div key={groups[0]?.ids[0]} className="flex flex-col gap-4.5">
            {groups.map((group) => (
              <section key={group.ids[0]} className="flex flex-col gap-0.5">
                <h3 className="mb-1 text-xs font-medium text-muted-foreground">{group.title()}</h3>
                <dl>
                  {group.ids.map((id) => (
                    <div
                      key={id}
                      className="flex h-7.5 items-center justify-between gap-3 text-[13px]"
                    >
                      <dt>{shortcuts[id].label()}</dt>
                      <dd>
                        <kbd className="rounded-[5px] border border-b-2 bg-muted/50 px-1.75 py-0.5 font-mono text-xs whitespace-nowrap">
                          {formatShortcut(id)}
                        </kbd>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        ))}
      </div>
    </DialogFrame>
  )
}
