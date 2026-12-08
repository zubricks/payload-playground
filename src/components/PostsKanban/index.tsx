import type { AdminViewServerProps } from 'payload'
import { formatAdminURL } from 'payload/shared'

// Preserve existing bookmarks while keeping every representation in the Posts collection.
export default function PostsKanban({ payload, server }: AdminViewServerProps) {
  server.redirect(
    formatAdminURL({
      adminRoute: payload.config.routes.admin,
      path: '/collections/posts?postsView=board',
    }),
  )
  return null
}
