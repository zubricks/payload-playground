import React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PostsKanbanClient } from '@/components/PostsKanban/PostsKanbanClient'

const auth = vi.hoisted(() => ({ update: true, drawerOpen: true, query: 'limit=10' }))
const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  setPreference: vi.fn(),
  search: vi.fn(),
}))
vi.mock('@payloadcms/ui', () => ({
  Gutter: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SetStepNav: () => null,
  GridViewIcon: () => null,
  TableIcon: () => null,
  Pill: ({ children }: { children: React.ReactNode }) => <span>{children}</span>,
  Banner: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Button: ({
    children,
    onClick,
    disabled,
  }: {
    children: React.ReactNode
    onClick?: () => void
    disabled?: boolean
  }) => (
    <button onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
  SearchInput: ({
    id,
    value,
    onChange,
    'aria-label': label,
  }: {
    id: string
    value: string
    onChange: (value: string) => void
    'aria-label': string
  }) => (
    <input
      id={id}
      aria-label={label}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
  SelectInput: ({
    label,
    value,
    onChange,
    options,
  }: {
    label: string
    value: string
    onChange: (option: { value: string } | null) => void
    options: { label: string; value: string }[]
  }) => (
    <label>
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value ? { value: event.target.value } : null)}
      >
        <option value="">All authors</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  ),
  SegmentedControl: {
    Root: ({
      children,
      onChange,
    }: {
      children: React.ReactNode
      onChange: (value: string) => void
    }) => (
      <div>
        {React.Children.map(children, (child) =>
          React.isValidElement<{ value: string }>(child) ? (
            <button onClick={() => onChange(child.props.value)}>{child.props.value}</button>
          ) : null,
        )}
      </div>
    ),
    Option: () => null,
  },
  useConfig: () => ({ config: { routes: { api: '/api', admin: '/admin' } } }),
  useListQuery: () => ({ query: {}, handleSearchChange: navigation.search }),
  useSearchParams: () => new URLSearchParams(auth.query),
  useRouter: () => ({ push: navigation.push, refresh: navigation.refresh }),
  usePreferences: () => ({ setPreference: navigation.setPreference }),
  useAuth: () => ({ permissions: { collections: { posts: { read: true, update: auth.update } } } }),
  useModal: () => ({ modalState: { 'test-drawer': { isOpen: auth.drawerOpen } } }),
  useDocumentDrawer: ({ id }: { id: string }) => [
    ({ onSave }: { onSave: () => void }) => (
      <div role="dialog" aria-label={`Editor ${id}`}>
        <button onClick={onSave}>Save test drawer</button>
      </div>
    ),
    null,
    { openDrawer: () => {}, drawerSlug: 'test-drawer' },
  ],
}))
const posts = [
  {
    id: 'one',
    title: 'First story',
    _status: 'draft',
    authors: [{ id: 'alice', name: 'Alice' }],
    heroImage: { url: '/hero.jpg' },
  },
  {
    id: 'two',
    title: 'Second story',
    _status: 'draft',
    editorialStage: 'review',
    authors: ['bob'],
    populatedAuthors: [{ id: 'bob', name: 'Bob' }],
  },
  { id: 'three', title: 'Third story', _status: 'published', authors: [] },
]
const response = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
let request: ReturnType<typeof vi.fn>
const load = async (url: string) =>
  response({ docs: url.includes('draft=true') ? posts : [posts[2]], hasNextPage: false })
beforeEach(() => {
  auth.update = true
  auth.drawerOpen = true
  auth.query = 'limit=10'
  vi.clearAllMocks()
  navigation.setPreference.mockResolvedValue(undefined)
  navigation.search.mockResolvedValue(undefined)
  request = vi.fn(load)
  vi.stubGlobal('fetch', request)
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const ready = async () => {
  const view = render(<PostsKanbanClient />)
  await screen.findByText('3 posts')
  return view
}
const drop = (id = 'one', stage = 'review') =>
  fireEvent.drop(document.getElementById(`column-${stage}`)!.closest('section')!, {
    dataTransfer: { getData: () => id },
  })

describe('Posts board', () => {
  it('shows compact cards without per-card fields, filters by title and author', async () => {
    await ready()
    expect(screen.getAllByLabelText('1 posts')).toHaveLength(3)
    expect(document.querySelector('img')?.getAttribute('src')).toBe('/hero.jpg')
    expect(document.querySelectorAll('article select, article input')).toHaveLength(0)
    expect(screen.queryByText(/Editorial stage for/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Search by title'), { target: { value: 'SECOND' } })
    expect(screen.queryByRole('button', { name: 'Edit First story' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Edit Second story' })).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Author'), { target: { value: 'alice' } })
    expect(screen.getByText('0 posts')).toBeTruthy()
    expect(screen.getAllByText('No matching posts.')).toHaveLength(3)
  })

  it('persists dragging as an editorial draft and returns focus to the moved card', async () => {
    await ready()
    request.mockImplementation(async (url: string, options?: RequestInit) =>
      options?.method === 'PATCH'
        ? response({ doc: { ...posts[0], editorialStage: 'review' } })
        : response({
            docs: url.includes('draft=true')
              ? posts.map((post) =>
                  post.id === 'one' ? { ...post, editorialStage: 'review' } : post,
                )
              : [posts[2]],
            hasNextPage: false,
          }),
    )
    const setData = vi.fn()
    fireEvent.dragStart(
      screen.getByRole('button', { name: 'Edit First story' }).closest('article')!,
      { dataTransfer: { setData, effectAllowed: '' } },
    )
    expect(setData).toHaveBeenCalledWith('application/x-post-id', 'one')
    drop()
    await screen.findByText('. Moved to Review.')
    expect(request).toHaveBeenCalledWith(
      '/api/posts/one?depth=1&draft=true',
      expect.objectContaining({ method: 'PATCH', body: '{"editorialStage":"review"}' }),
    )
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Edit First story' })),
    )
    expect(document.getElementById('column-review')!.closest('section')!.textContent).toContain(
      'First story',
    )
  })

  it('keeps the card in its previous column after a forbidden move', async () => {
    await ready()
    request.mockResolvedValueOnce(response({}, 403))
    drop()
    await screen.findByText('You do not have permission to change this post’s editorial stage.')
    expect(document.getElementById('column-draft')!.closest('section')!.textContent).toContain(
      'First story',
    )
  })

  it('provides native editing as the non-drag path and retains filters after saving', async () => {
    await ready()
    fireEvent.change(screen.getByLabelText('Search by title'), { target: { value: 'First' } })
    fireEvent.click(screen.getByRole('button', { name: 'Edit First story' }))
    expect(screen.getByRole('dialog', { name: 'Editor one' })).toBeTruthy()
    request.mockImplementation(async () =>
      response({
        docs: [{ ...posts[0], title: 'First story edited', editorialStage: 'review' }],
        hasNextPage: false,
      }),
    )
    fireEvent.click(screen.getByText('Save test drawer'))
    await screen.findByRole('button', { name: 'Edit First story edited' })
    expect(document.getElementById('column-review')!.closest('section')!.textContent).toContain(
      'First story edited',
    )
    expect(screen.getByLabelText('Search by title')).toHaveProperty('value', 'First')
  })

  it('does not enable dragging for read-only users', async () => {
    auth.update = false
    await ready()
    expect(document.querySelector('article')?.draggable).toBe(false)
  })

  it('loads subsequent pages and recovers from a loading failure', async () => {
    request.mockRejectedValueOnce(new Error('Network unavailable'))
    render(<PostsKanbanClient />)
    await screen.findByRole('alert')
    request
      .mockResolvedValueOnce(response({ docs: posts.slice(0, 2), hasNextPage: true }))
      .mockResolvedValueOnce(response({ docs: posts.slice(2), hasNextPage: false }))
      .mockResolvedValueOnce(response({ docs: [posts[2]], hasNextPage: false }))
    fireEvent.click(screen.getByText('Reload board'))
    await screen.findByText('3 posts')
    expect(
      request.mock.calls.some(([url]) => url.includes('draft=true') && url.includes('page=2')),
    ).toBe(true)
  })

  it('distinguishes a live post with an autosaved revision using the Changed pill', async () => {
    request.mockImplementation(async (url: string) =>
      response({
        docs: url.includes('draft=true')
          ? [{ ...posts[0], editorialStage: 'review' }]
          : [{ id: 'one', _status: 'published' }],
        hasNextPage: false,
      }),
    )
    render(<PostsKanbanClient />)
    await screen.findByText('Changed')
    expect(document.getElementById('column-review')!.closest('section')!.textContent).toContain(
      'First story',
    )
  })

  it('reports a saved stage with a failed reload and blocks moves until recovery', async () => {
    await ready()
    request.mockImplementation(async (_url: string, options?: RequestInit) => {
      if (options?.method === 'PATCH')
        return response({ doc: { ...posts[0], editorialStage: 'review' } })
      throw new Error('Network unavailable')
    })
    drop()
    await screen.findByText(
      'Editorial stage saved, but the board could not reload. Reload before making another change.',
    )
    expect(screen.queryByText('. Moved to Review.')).toBeNull()
    expect(document.querySelector('article')?.draggable).toBe(false)
    const calls = request.mock.calls.length
    drop('two', 'ready')
    expect(request.mock.calls).toHaveLength(calls)
    request.mockImplementation(load)
    fireEvent.click(screen.getByText('Reload board'))
    await waitFor(() => expect(document.querySelector('article')?.draggable).toBe(true))
  })

  it('refreshes publication state after closing the drawer without onSave', async () => {
    const view = await ready()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Third story' }))
    request.mockImplementation(async (url: string) =>
      response({
        docs: url.includes('draft=true')
          ? [{ ...posts[2], _status: 'draft', editorialStage: 'review' }]
          : [],
        hasNextPage: false,
      }),
    )
    auth.drawerOpen = false
    view.rerender(<PostsKanbanClient />)
    await screen.findByText('1 post')
    expect(screen.getByText('Draft', { selector: 'article span' })).toBeTruthy()
  })

  it('returns to native Grid with current search and collection preferences preserved', async () => {
    await ready()
    fireEvent.change(screen.getByLabelText('Search by title'), { target: { value: 'First story' } })
    fireEvent.click(screen.getByText('grid', { selector: 'button' }))
    await waitFor(() => expect(navigation.push).toHaveBeenCalled())
    const [key, update] = navigation.setPreference.mock.calls[0]
    expect(key).toBe('collection-posts')
    expect(navigation.search).toHaveBeenCalledWith('First story')
    expect(update({ limit: 25 })).toEqual({ limit: 25, documentLayout: 'grid' })
    expect(navigation.push.mock.calls[0][0]).toContain('search=First+story')
    expect(navigation.push.mock.calls[0][0]).not.toContain('postsView=board')
    expect(navigation.refresh).not.toHaveBeenCalled()
  })
  it('keeps native collection filters and sorting in board fetches', async () => {
    auth.query = 'sort=title&where[authors][equals]=alice'
    await ready()
    const url = request.mock.calls.find(([url]) => url.includes('draft=true'))![0]
    const query = new URL(url, 'http://localhost').searchParams
    expect(query.get('where[authors][equals]')).toBe('alice')
    expect(query.get('sort')).toBe('title')
  })
})
