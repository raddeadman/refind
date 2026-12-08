/**
 * Notifications (proposal §6.1, owner: Abdullah, M4).
 *
 * Newest first, with an "unread only" filter. Reading one sets readAt
 * (the TTL index removes it 90 days later); "Mark all read" clears the rest.
 */
import { BellIcon, CheckCheckIcon, CheckIcon } from 'lucide-react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '@/api/fetcher'
import type { NotificationOut, NotificationType } from '@/api/generated/model'
import {
  getListNotificationsQueryKey,
  useListNotifications,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
} from '@/api/generated/notifications/notifications'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 20

const TYPE_LABEL: Record<NotificationType, string> = {
  new_match: 'Match',
  claim_update: 'Claim',
  handover_ready: 'Ready to collect',
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function NotificationsPage() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const unreadOnly = params.get('unread') === '1'

  const { data, isPending, error } = useListNotifications(
    { unreadOnly, page, pageSize: PAGE_SIZE },
    { query: { placeholderData: (previous) => previous } },
  )
  const result = data?.data
  const pages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : 1
  const reload = () => queryClient.invalidateQueries({ queryKey: getListNotificationsQueryKey() })

  const markAll = useMarkAllNotificationsRead({
    mutation: {
      onSuccess: ({ data }) => {
        toast.success(data.updated ? `Marked ${data.updated} as read` : 'Nothing left to mark')
        reload()
      },
      onError: (e) => toast.error(errorMessage(e)),
    },
  })

  function go(next: { page?: number; unread?: boolean }) {
    const p = new URLSearchParams()
    if (next.unread ?? unreadOnly) p.set('unread', '1')
    if ((next.page ?? 1) > 1) p.set('page', String(next.page))
    setParams(p)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Notifications</h1>
          <p className="text-muted-foreground">
            {result ? `${result.unread} unread` : 'Matches, claim decisions and items ready to collect.'}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => go({ unread: !unreadOnly })}>
            {unreadOnly ? 'Show all' : 'Unread only'}
          </Button>
          <Button disabled={!result?.unread || markAll.isPending} onClick={() => markAll.mutate()}>
            <CheckCheckIcon /> Mark all read
          </Button>
        </div>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load notifications</AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-2">
        {isPending && Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)}
        {result?.items.map((n) => <NotificationRow key={n.id} notification={n} onChange={reload} />)}
      </div>

      {result && result.total === 0 && (
        <Card>
          <CardHeader>
            <BellIcon className="size-6 text-muted-foreground" />
            <CardTitle>{unreadOnly ? 'All caught up' : 'No notifications yet'}</CardTitle>
            <CardDescription>We will let you know when a report matches yours or a claim changes.</CardDescription>
          </CardHeader>
        </Card>
      )}

      {result && pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="outline" disabled={page <= 1} onClick={() => go({ page: page - 1 })}>
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Button variant="outline" disabled={page >= pages} onClick={() => go({ page: page + 1 })}>
            Next
          </Button>
        </div>
      )}
    </div>
  )
}

function NotificationRow({ notification: n, onChange }: { notification: NotificationOut; onChange: () => void }) {
  const markRead = useMarkNotificationRead({
    mutation: { onSuccess: onChange, onError: (e) => toast.error(errorMessage(e)) },
  })
  const unread = n.readAt === null
  // new_match points at a match; claim notifications point at a claim, which has no user page yet.
  const link = n.type === 'new_match' ? '/matches' : null

  return (
    <Card className={cn('flex-row items-center gap-4 px-4 py-3', unread && 'border-primary/40 bg-muted/40')}>
      <div className="flex-1 space-y-1">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant={unread ? 'default' : 'outline'}>{TYPE_LABEL[n.type]}</Badge>
          <span>{formatDateTime(n.createdAt)}</span>
        </div>
        <p className={cn('text-sm', unread && 'font-medium')}>
          {link ? (
            <Link
              to={link}
              className="hover:underline"
              onClick={() => unread && markRead.mutate({ notificationId: n.id })}
            >
              {n.message}
            </Link>
          ) : (
            n.message
          )}
        </p>
      </div>
      {unread && (
        <Button
          variant="ghost"
          size="sm"
          disabled={markRead.isPending}
          onClick={() => markRead.mutate({ notificationId: n.id })}
        >
          <CheckIcon /> Mark read
        </Button>
      )}
    </Card>
  )
}
