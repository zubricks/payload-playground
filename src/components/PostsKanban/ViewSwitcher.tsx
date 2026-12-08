'use client'

import { GridViewIcon, SegmentedControl, TableIcon } from '@payloadcms/ui'
import React from 'react'

export type PostsView = 'table' | 'grid' | 'board'

// Match Payload's 24px icon canvas, compact artwork bounds and 1px keylines.
function KanbanViewIcon() {
  return (
    <svg
      aria-hidden="true"
      className="icon icon--posts-kanban"
      fill="none"
      focusable="false"
      height={24}
      viewBox="0 0 24 24"
      width={24}
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="5.5" y="6.5" width="13" height="11" rx="1.5" stroke="currentColor" />
      <path d="M10 7v10M14 7v10" stroke="currentColor" />
    </svg>
  )
}

export function ViewSwitcher({
  value,
  onChange,
  className = '',
}: {
  value: PostsView
  onChange: (view: PostsView) => void
  className?: string
}) {
  return (
    <SegmentedControl.Root
      className={`posts-view-switcher ${className}`}
      legend="Posts view"
      value={value}
      onChange={(view) => {
        if (view === 'table' || view === 'grid' || view === 'board') onChange(view)
      }}
    >
      <SegmentedControl.Option
        aria-label="Table view"
        value="table"
        icon={<TableIcon size={24} />}
      />
      <SegmentedControl.Option
        aria-label="Grid view"
        value="grid"
        icon={<GridViewIcon size={24} />}
      />
      <SegmentedControl.Option aria-label="Kanban view" value="board" icon={<KanbanViewIcon />} />
    </SegmentedControl.Root>
  )
}
