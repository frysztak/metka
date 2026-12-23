import { createFileRoute } from '@tanstack/react-router'
import { PrintersPage } from '@/features/print/printers-page'

export const Route = createFileRoute('/_app/printers')({ component: PrintersPage })
