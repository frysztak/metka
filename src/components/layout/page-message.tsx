import type { ReactNode } from 'react'
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@/components/ui/empty'

export function PageMessage(props: { title: string; body?: string; children?: ReactNode }) {
  return (
    <Empty className="rounded-2xl border border-dashed border-border-strong">
      <EmptyHeader>
        <EmptyTitle>{props.title}</EmptyTitle>
        {props.body && <EmptyDescription>{props.body}</EmptyDescription>}
      </EmptyHeader>
      {props.children && (
        <EmptyContent className="pointer-coarse:[&_:is(a,button)]:min-h-11">
          {props.children}
        </EmptyContent>
      )}
    </Empty>
  )
}
