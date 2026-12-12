/**
 * My reports (proposal §6.1, owner: Faisal, M7).
 *
 * The user's own lost and found reports, newest first, with their status.
 * Open and matched reports can be edited (the form sends `version`; a 409
 * means someone else saved first and offers to load the latest) and
 * withdrawn, which archives them. Archived reports, including the ones the
 * daily job archives after 60 days, stay listed for the record.
 */
import { ArchiveIcon, MapPinIcon, PencilIcon, PlusIcon, SparklesIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '@/api/fetcher'
import { useListCategories } from '@/api/generated/categories/categories'
import { getGetItemQueryKey, getListMyItemsQueryKey, useArchiveItem, useListMyItems } from '@/api/generated/items/items'
import type { ItemFull } from '@/api/generated/model'
import { ItemEditForm } from '@/components/item-edit-form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ACTIVE_STATUSES, formatDate, STATUS_LABEL } from '@/lib/items'

const PAGE_SIZE = 10

export function MyReportsPage() {
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const { data, isPending, error } = useListMyItems(
    { page, pageSize: PAGE_SIZE },
    { query: { placeholderData: (previous) => previous } },
  )
  const categories = useListCategories()
  const categoryName = (code: string) => categories.data?.data.find((c) => c.code === code)?.name ?? code
  const result = data?.data
  const pages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : 1
  const go = (p: number) => setParams(p > 1 ? { page: String(p) } : {})

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">My reports</h1>
          <p className="text-muted-foreground">Everything you reported as lost or found, newest first.</p>
        </div>
        <Button asChild>
          <Link to="/report">
            <PlusIcon /> Report an item
          </Link>
        </Button>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>We couldn't load your reports. Try refreshing the page.</AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-4">
        {isPending && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-36 rounded-xl" />)}
        {/* No item returned by /items/mine is anything but the full view. */}
        {result?.items.map((item) => (
          <ReportCard key={item.id} item={item as ItemFull} categoryName={categoryName} />
        ))}
      </div>

      {result && result.total === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>No reports yet</CardTitle>
            <CardDescription>
              Lost something, or handed something in? <Link to="/report">Report it</Link> and we'll start looking for
              a match straight away.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {result && pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="outline" disabled={page <= 1} onClick={() => go(page - 1)}>
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Button variant="outline" disabled={page >= pages} onClick={() => go(page + 1)}>
            Next
          </Button>
        </div>
      )}
    </div>
  )
}

function ReportCard({ item, categoryName }: { item: ItemFull; categoryName: (code: string) => string }) {
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const active = ACTIVE_STATUSES.includes(item.status)
  const reload = () => {
    queryClient.invalidateQueries({ queryKey: getListMyItemsQueryKey() })
    queryClient.invalidateQueries({ queryKey: getGetItemQueryKey(item.id) })
  }
  const archive = useArchiveItem({
    mutation: {
      onSuccess: () => toast.success(`"${item.title}" withdrawn`),
      // 409: it was claimed or archived in the meantime.
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: reload,
    },
  })
  const last = item.statusHistory.at(-1)

  return (
    <Card className={item.status === 'archived' ? 'opacity-75' : undefined}>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Badge variant={item.type === 'found' ? 'default' : 'secondary'}>
              {item.type === 'found' ? 'Found' : 'Lost'}
            </Badge>
            <Link to={`/items/${item.id}`} className="hover:underline">
              {item.title}
            </Link>
          </span>
          <Badge variant={item.status === 'open' ? 'secondary' : 'outline'}>{STATUS_LABEL[item.status]}</Badge>
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-3">
          <span>{categoryName(item.category)}</span>
          <span className="flex items-center gap-1">
            <MapPinIcon className="size-3.5" />
            {item.location.building}
          </span>
          <span>{formatDate(item.date)}</span>
          {last?.note && item.status === 'archived' && <span>{last.note}</span>}
        </CardDescription>
      </CardHeader>

      {editing && (
        <CardContent>
          <ItemEditForm
            key={item.version}
            item={item}
            onSaved={() => {
              setEditing(false)
              reload()
            }}
            onCancel={() => setEditing(false)}
            onReload={reload}
          />
        </CardContent>
      )}

      {!editing && (
        <CardFooter className="flex-wrap gap-2">
          {item.status === 'matched' && (
            <Button asChild size="sm">
              <Link to={`/items/${item.id}/matches`}>
                <SparklesIcon /> See matches
              </Link>
            </Button>
          )}
          {active ? (
            <>
              <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                <PencilIcon /> Edit
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={archive.isPending}
                onClick={() => {
                  if (window.confirm(`Withdraw "${item.title}"? It is archived and no longer matched or claimable.`)) {
                    archive.mutate({ itemId: item.id, data: { note: 'Withdrawn by the reporter' } })
                  }
                }}
              >
                <ArchiveIcon /> Withdraw
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              {item.status === 'claimed' && 'An officer approved a claim; it is waiting to be collected.'}
              {item.status === 'returned' && 'Returned to its owner.'}
              {item.status === 'archived' && 'Archived: no longer matched or claimable.'}
            </p>
          )}
        </CardFooter>
      )}
    </Card>
  )
}
