import { createFileRoute } from '@tanstack/react-router'
import { NotFound } from '@/components/layout/not-found'

/** Every address without a page, so that the message appears inside the app shell. */
export const Route = createFileRoute('/_app/$')({ component: NotFound })
