import { describe, expect, test } from 'bun:test'
import { type JobSnapshot, PrintError } from '@/lib/printing'
import type { SavedPrinter } from './connections'
import { getAnnouncement, getWarningTexts } from './task-texts'
import type { PrintTask } from './tasks'

const running: JobSnapshot = {
  state: 'printing',
  pauseReason: null,
  copies: 3,
  currentCopy: 1,
  completedCopies: 0,
  bytesSent: 0,
  bytesTotal: 100,
  finishing: null,
  remainingMs: 0,
  warnings: [],
  error: null,
}

function createTask(changes: Partial<PrintTask> = {}): PrintTask {
  return {
    id: 1,
    spec: { copies: 3, printer: { name: 'M220' } as SavedPrinter } as PrintTask['spec'],
    completedCopies: 0,
    earlierCopies: 0,
    isCancelling: false,
    job: running,
    batteryPercent: 9,
    result: null,
    ...changes,
  }
}

describe('announcements', () => {
  test('say something once per event, not per copy', () => {
    const steps = [
      createTask({ job: null }),
      createTask({ job: { ...running, state: 'preparing' } }),
      createTask({ job: { ...running, state: 'preparing', finishing: 0.1 } }),
      createTask({ job: { ...running, state: 'preparing', finishing: 0.9 } }),
      createTask(),
      createTask({ job: { ...running, currentCopy: 2, bytesSent: 40 } }),
      createTask({ job: { ...running, state: 'paused', pauseReason: 'out-of-labels' } }),
      createTask({ result: { outcome: 'completed', error: null } }),
    ].map(getAnnouncement)
    const heard = steps.filter(({ key }, index) => key !== steps[index - 1]?.key)
    expect(heard).toHaveLength(5)
    expect(heard.map(({ isUrgent }) => isUrgent)).toEqual([false, false, false, true, false])
  })

  test('failures are urgent, and a second one is said again', () => {
    const error = new PrintError('disconnected', 'Gone')
    const failed = createTask({ result: { outcome: 'failed', error } })
    expect(getAnnouncement(failed).isUrgent).toBe(true)
    expect(getAnnouncement(createTask({ id: 2, result: failed.result })).key).not.toBe(
      getAnnouncement(failed).key,
    )
    expect(getAnnouncement(null)).toMatchObject({ text: '' })
  })
})

test('all warnings are listed, the most pressing first', () => {
  const warnings = ['low-battery', 'overheated', 'cover-open', 'out-of-labels'] as const
  const texts = getWarningTexts(createTask({ job: { ...running, warnings: [...warnings] } }))
  expect(texts).toHaveLength(4)
  expect(texts.at(-1)).toContain('9%')
})
