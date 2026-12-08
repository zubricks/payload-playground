'use client'

import {
  DefaultListView,
  Gutter,
  useConfig,
  useListDrawerContext,
  usePreferences,
  useRouter,
  useSearchParams,
} from '@payloadcms/ui'
import type { CollectionPreferences, ListViewClientProps } from 'payload'
import { formatAdminURL } from 'payload/shared'
import React from 'react'
import { PostsKanbanClient } from './PostsKanbanClient'
import { ViewSwitcher, type PostsView } from './ViewSwitcher'
import './index.css'

/** Compose collection layouts while retaining the native list/grid implementation. */
export default function PostsListView(props: ListViewClientProps) {
  const { config } = useConfig()
  const params = useSearchParams()
  const { isInDrawer } = useListDrawerContext()
  const { setPreference } = usePreferences()
  const router = useRouter()
  if (isInDrawer || props.viewType === 'trash') return <DefaultListView {...props} />
  if (params.get('postsView') === 'board')
    return (
      <main>
        <PostsKanbanClient />
      </main>
    )
  const layout = props.documentLayout ?? 'table'
  async function switchView(view: PostsView) {
    if (view === 'board') {
      const query = new URLSearchParams(params.toString())
      query.set('postsView', 'board')
      query.delete('boardSearch')
      router.push(
        formatAdminURL({ adminRoute: config.routes.admin, path: `/collections/posts?${query}` }),
      )
    } else if (view !== layout) {
      await setPreference<CollectionPreferences>('collection-posts', (current) => ({
        ...current,
        documentLayout: view,
      }))
      router.refresh()
    }
  }
  return (
    <DefaultListView
      key={layout}
      {...props}
      beforeActions={[
        ...(props.beforeActions ?? []),
        <ViewSwitcher
          key="posts-layout"
          value={layout}
          onChange={(view) => void switchView(view)}
          className="posts-view-switcher--toolbar"
        />,
      ]}
      BeforeListTable={
        <>
          {props.BeforeListTable}
          <Gutter className="posts-layout-mobile">
            <ViewSwitcher value={layout} onChange={(view) => void switchView(view)} />
          </Gutter>
        </>
      }
    />
  )
}
