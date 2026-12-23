import { useEffect, useState } from 'react'
import type { LabelDocument } from '@/lib/label'
import { getIssueMessage, getLayerName } from '@/lib/label/names'
import { canvasMeasurer, getLabelIssues, type LabelIssue, prepareLabel } from '@/lib/label/render'
import { m } from '@/paraglide/messages'
import { InfoBox } from './info-box'

const MAX_SHOWN = 3

/** Missing elements first. */
const bySeverity = (a: LabelIssue, b: LabelIssue) =>
  Number(a.severity === 'warning') - Number(b.severity === 'warning')

/** What would be missing or wrong in the print. Empty until fonts and pictures are loaded. */
export function usePrintIssues(document: LabelDocument, dpi: number): LabelIssue[] {
  const [found, setFound] = useState<{ document: LabelDocument; issues: LabelIssue[] }>()
  useEffect(() => {
    let isCurrent = true
    prepareLabel(document).then(
      (ready) => {
        if (!isCurrent) return
        const issues = getLabelIssues(ready, { dpi, measurer: canvasMeasurer })
        setFound({ document, issues: issues.toSorted(bySeverity) })
      },
      // The preview reports that nothing can be drawn.
      () => undefined,
    )
    return () => {
      isCurrent = false
    }
  }, [document, dpi])
  return found?.document === document ? found.issues : []
}

/** Only a warning: the user may want the label all the same. */
export function PrintIssues(props: { id: string; document: LabelDocument; issues: LabelIssue[] }) {
  const { id, document, issues } = props
  if (issues.length === 0) return null
  const hiddenCount = issues.length - MAX_SHOWN
  return (
    <InfoBox id={id} isWarning>
      <p className="font-medium">{m.print_issues_title()}</p>
      <ul>
        {issues.slice(0, MAX_SHOWN).map(({ elementId, code }) => {
          const element = document.elements.find((other) => other.id === elementId)
          return (
            <li key={`${elementId} ${code}`}>
              {element && <strong className="font-medium">{getLayerName(element)}: </strong>}
              {getIssueMessage(code)}
            </li>
          )
        })}
      </ul>
      {hiddenCount > 0 && <p>{m.print_issues_more({ count: hiddenCount })}</p>}
    </InfoBox>
  )
}
