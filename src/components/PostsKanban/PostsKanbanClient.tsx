'use client'

import {
  Banner,
  Button,
  Gutter,
  Pill,
  usePreferences,
  useRouter,
  useSearchParams,
  SearchInput,
  SelectInput,
  SetStepNav,
  useAuth,
  useConfig,
  useDocumentDrawer,
  useListQuery,
  useModal,
} from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import type { CollectionPreferences } from 'payload'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import type { Post } from '@/payload-types'
import { ViewSwitcher } from './ViewSwitcher'
import './index.css'

const columns = [
  { value: 'draft', label: 'Draft' },
  { value: 'review', label: 'Review' },
  { value: 'ready', label: 'Ready' },
] as const
type Stage = (typeof columns)[number]['value']

export function stageOf(post: Post): Stage {
  if (post.editorialStage) return post.editorialStage
  // Preserve the meaning of older posts without changing stored content on read.
  if ((post._status as string) === 'review') return 'review'
  return post._status === 'published' ? 'ready' : 'draft'
}

function Editor({ id, refresh }: { id: string; refresh: () => Promise<boolean> }) {
  const [Drawer, , { openDrawer, drawerSlug }] = useDocumentDrawer({ collectionSlug: 'posts', id })
  const { modalState } = useModal()
  const isOpen = !!modalState[drawerSlug]?.isOpen
  const wasOpen = useRef(false)
  useEffect(() => {
    if (isOpen) wasOpen.current = true
    else if (wasOpen.current) {
      wasOpen.current = false
      // Native unpublish/revert actions do not invoke the drawer's onSave callback.
      void refresh()
    }
  }, [isOpen, refresh])
  useEffect(() => {
    openDrawer()
  }, [openDrawer])
  return (
    <Drawer
      onSave={async () => {
        await refresh()
      }}
      onDelete={async () => {
        await refresh()
      }}
      onDuplicate={async () => {
        await refresh()
      }}
    />
  )
}

export function PostsKanbanClient() {
  const { config } = useConfig()
  const { permissions } = useAuth()
  const api = config.routes.api
  const params = useSearchParams()
  const router = useRouter()
  const { setPreference } = usePreferences()
  const { query: listQuery, handleSearchChange } = useListQuery()
  const sourceFilters = new URLSearchParams(
    [...params.entries()].filter(([key]) => key === 'where' || key.startsWith('where[')),
  ).toString()
  const sourceSort = params.get('sort') || '-updatedAt'
  const [posts, setPosts] = useState<Post[]>([])
  const [liveIDs, setLiveIDs] = useState(new Set<string>())
  const [stale, setStale] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState(params.get('search') ?? params.get('boardSearch') ?? '')
  const [author, setAuthor] = useState(params.get('boardAuthor') ?? '')
  const [selected, setSelected] = useState<{ id: string; key: number }>()
  const [moving, setMoving] = useState<string>()
  const cardButtons = useRef(new Map<string, HTMLButtonElement>())
  const busy = useRef(false)
  const generation = useRef(0)
  const canUpdate = !!permissions?.collections?.posts?.update

  const refresh = useCallback(async () => {
    const request = ++generation.current
    setLoading(true)
    setError('')
    setNotice('')
    try {
      const docs: Post[] = []
      let page = 1
      let hasNextPage = true
      while (hasNextPage) {
        const query = new URLSearchParams({
          draft: 'true',
          depth: '1',
          limit: '100',
          page: String(page),
          sort: sourceSort,
        })
        for (const [key, value] of new URLSearchParams(sourceFilters)) query.append(key, value)
        const response = await fetch(`${api}/posts?${query}`, { credentials: 'include' })
        if (!response.ok)
          throw new Error(
            response.status === 403 || response.status === 401
              ? 'You do not have permission to view posts.'
              : 'Could not load posts. Please retry.',
          )
        const result = await response.json()
        docs.push(...result.docs)
        hasNextPage = result.hasNextPage
        page++
      }
      // A latest draft does not tell us whether a published document is still live.
      const publishedIDs = new Set<string>()
      page = 1
      hasNextPage = true
      while (hasNextPage) {
        const query = new URLSearchParams({
          depth: '0',
          limit: '100',
          page: String(page),
          'where[_status][equals]': 'published',
          'select[id]': 'true',
        })
        const response = await fetch(`${api}/posts?${query}`, { credentials: 'include' })
        if (!response.ok)
          throw new Error('Could not verify publication status. Please reload the board.')
        const result = await response.json()
        for (const doc of result.docs) publishedIDs.add(doc.id)
        hasNextPage = result.hasNextPage
        page++
      }
      if (request !== generation.current) return false
      setPosts(docs)
      setLiveIDs(publishedIDs)
      setStale(false)
      return true
    } catch (cause) {
      if (request === generation.current) {
        setError(cause instanceof Error ? cause.message : 'Could not load posts.')
        setStale(true)
      }
      return false
    } finally {
      if (request === generation.current) setLoading(false)
    }
  }, [api, sourceFilters, sourceSort])

  useEffect(() => {
    void refresh()
    return () => {
      // Invalidate pending requests when leaving the board.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      generation.current++
    }
  }, [refresh])

  async function move(id: string, stage: Stage) {
    const post = posts.find((item) => item.id === id)
    if (!post || !canUpdate || busy.current || loading || stale || stageOf(post) === stage) return
    busy.current = true
    setMoving(id)
    setError('')
    setNotice('')
    try {
      // Save only editorial progress to the latest draft, preserving any live version.
      // The REST API retains field access, validation, hooks and document locks.
      const response = await fetch(`${api}/posts/${encodeURIComponent(id)}?depth=1&draft=true`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ editorialStage: stage }),
      })
      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        throw new Error(
          response.status === 403 || response.status === 401
            ? 'You do not have permission to change this post’s editorial stage.'
            : result.errors?.[0]?.message || 'Could not update editorial stage. Please try again.',
        )
      }
      const result = await response.json()
      if (result.doc?.editorialStage !== stage) {
        throw new Error(
          'The editorial stage change was not applied. Check your permissions and try again.',
        )
      }
      setPosts((current) =>
        current.map((item) => (item.id === id ? { ...item, editorialStage: stage } : item)),
      )
      if (await refresh()) {
        setNotice(`Moved to ${columns.find((column) => column.value === stage)?.label}.`)
      } else {
        setError(
          'Editorial stage saved, but the board could not reload. Reload before making another change.',
        )
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Could not update editorial stage. Please try again.',
      )
    } finally {
      busy.current = false
      setMoving(undefined)
      requestAnimationFrame(() => cardButtons.current.get(id)?.focus())
    }
  }

  useEffect(() => {
    if (!notice) return
    const timeout = window.setTimeout(() => setNotice(''), 4000)
    return () => window.clearTimeout(timeout)
  }, [notice])

  async function switchView(view: string) {
    if (view === 'board') return
    if (view !== 'table' && view !== 'grid') return
    await setPreference<CollectionPreferences>('collection-posts', (current) => ({
      ...current,
      documentLayout: view,
    }))
    // Keep the existing collection provider in sync before leaving the board.
    // Otherwise its previous search can be merged back into the destination URL.
    if ((listQuery.search || '') !== search) await handleSearchChange?.(search)
    const query = new URLSearchParams(params.toString())
    query.delete('postsView')
    query.delete('boardSearch')
    if (author) query.set('boardAuthor', author)
    else query.delete('boardAuthor')
    if (search) query.set('search', search)
    else query.delete('search')
    query.delete('page')
    router.push(
      formatAdminURL({ adminRoute: config.routes.admin, path: `/collections/posts?${query}` }),
    )
  }

  const authors = new Map<string, string>()
  for (const post of posts) {
    for (const item of post.populatedAuthors || []) {
      if (item.id) authors.set(item.id, item.name || 'Unnamed author')
    }
    for (const item of post.authors || []) {
      const id = typeof item === 'object' ? item.id : item
      if (!authors.has(id))
        authors.set(id, typeof item === 'object' ? item.name || 'Unnamed author' : 'Unknown author')
    }
  }
  const visible = posts.filter(
    (post) =>
      post.title.toLowerCase().includes(search.trim().toLowerCase()) &&
      (!author ||
        post.authors?.some((item) => (typeof item === 'object' ? item.id : item) === author)),
  )

  return (
    <Gutter className="posts-kanban">
      <SetStepNav
        nav={[
          {
            label: 'Posts',
            url: formatAdminURL({ adminRoute: config.routes.admin, path: '/collections/posts' }),
          },
          { label: 'Kanban' },
        ]}
      />
      <header className="posts-kanban__header">
        <h1>Posts</h1>
      </header>
      <div className="posts-kanban__filters">
        <div className="posts-kanban__search">
          <SearchInput
            id="board-search"
            aria-label="Search by title"
            value={search}
            onChange={setSearch}
            onClear={() => setSearch('')}
            placeholder="Search posts…"
          />
        </div>
        <div className="posts-kanban__author">
          <SelectInput
            name="board-author"
            path="board-author"
            label="Author"
            Label={<span className="sr-only">Author</span>}
            size="medium"
            value={author}
            onChange={(option) =>
              setAuthor(!Array.isArray(option) && option ? String(option.value) : '')
            }
            options={[...authors]
              .sort((a, b) => a[1].localeCompare(b[1]))
              .map(([value, label]) => ({ value, label }))}
            placeholder="All authors"
          />
        </div>
        <Button
          type="button"
          buttonStyle="secondary"
          size="medium"
          margin={false}
          onClick={() => void refresh()}
          disabled={loading || !!moving}
        >
          Refresh board
        </Button>
        <div className="posts-kanban__views">
          <ViewSwitcher value="board" onChange={(view) => void switchView(view)} />
        </div>
      </div>
      <p id="board-instructions" className="sr-only">
        Drag cards to change editorial stage. To move without dragging, open a post and change
        Editorial Stage in its editor. Board moves do not change publication.
      </p>
      {!canUpdate && <p>You have read-only access.</p>}
      <p role="status" aria-live="polite" className="posts-kanban__count">
        {loading
          ? 'Loading posts…'
          : `${visible.length} ${visible.length === 1 ? 'post' : 'posts'}`}
        <span className="sr-only">{notice ? `. ${notice}` : ''}</span>
      </p>
      {error && (
        <div role="alert" className="posts-kanban__error">
          <Banner type="danger">{error}</Banner>
          <Button
            type="button"
            buttonStyle="secondary"
            size="medium"
            margin={false}
            disabled={loading || !!moving}
            onClick={() => void refresh()}
          >
            Reload board
          </Button>
        </div>
      )}
      <div
        className="posts-kanban__columns"
        aria-busy={loading}
        aria-describedby="board-instructions"
      >
        {columns.map((column) => {
          const cards = visible.filter((post) => stageOf(post) === column.value)
          return (
            <section
              key={column.value}
              aria-labelledby={`column-${column.value}`}
              className={`posts-kanban__column posts-kanban__column--${column.value}`}
              onDragOver={(event) => {
                if (
                  canUpdate &&
                  !moving &&
                  !loading &&
                  !stale &&
                  event.dataTransfer.types.includes('application/x-post-id')
                ) {
                  event.preventDefault()
                  event.dataTransfer.dropEffect = 'move'
                }
              }}
              onDrop={(event) => {
                event.preventDefault()
                void move(event.dataTransfer.getData('application/x-post-id'), column.value)
              }}
            >
              <h2 id={`column-${column.value}`}>
                {column.label} <span aria-label={`${cards.length} posts`}>{cards.length}</span>
              </h2>
              {!loading && cards.length === 0 && (
                <p className="posts-kanban__empty">
                  {search || author
                    ? 'No matching posts.'
                    : `No posts in ${column.label.toLowerCase()}.`}
                </p>
              )}
              {cards.map((post) => {
                const image = typeof post.heroImage === 'object' ? post.heroImage : null
                return (
                  <article
                    key={post.id}
                    className="posts-kanban__card"
                    draggable={canUpdate && !moving && !loading && !stale}
                    aria-busy={moving === post.id}
                    onDragStart={(event) => {
                      event.dataTransfer.setData('application/x-post-id', post.id)
                      event.dataTransfer.effectAllowed = 'move'
                    }}
                  >
                    <button
                      type="button"
                      className={`posts-kanban__open${image?.url ? '' : ' posts-kanban__open--no-image'}`}
                      ref={(element) => {
                        if (element) cardButtons.current.set(post.id, element)
                        else cardButtons.current.delete(post.id)
                      }}
                      onClick={() => setSelected({ id: post.id, key: Date.now() })}
                      disabled={!!moving}
                      aria-label={`Edit ${post.title}`}
                      aria-describedby="board-instructions"
                    >
                      {image?.url && (
                        // Keep session-protected Admin media on its original URL.
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={image.url} alt="" loading="lazy" draggable={false} />
                      )}
                      <span className="posts-kanban__summary">
                        <strong>{post.title || 'Untitled post'}</strong>
                        <span className="posts-kanban__author-name">
                          {post.authors
                            ?.map((item) => authors.get(typeof item === 'object' ? item.id : item))
                            .filter(Boolean)
                            .join(', ') || 'Unassigned'}
                        </span>
                      </span>
                    </button>
                    <div className="posts-kanban__metadata">
                      <Pill
                        size="small"
                        pillStyle={
                          liveIDs.has(post.id)
                            ? post._status === 'published'
                              ? 'success'
                              : 'warning'
                            : 'light-gray'
                        }
                      >
                        {liveIDs.has(post.id)
                          ? post._status === 'published'
                            ? 'Published'
                            : 'Changed'
                          : 'Draft'}
                      </Pill>
                    </div>
                    {moving === post.id && <span role="status">Saving…</span>}
                  </article>
                )
              })}
            </section>
          )
        })}
      </div>
      {selected && <Editor key={selected.key} id={selected.id} refresh={refresh} />}
    </Gutter>
  )
}
