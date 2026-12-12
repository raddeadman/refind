/**
 * Item detail (proposal §6.1, owner: Faisal, M7).
 *
 * The API decides how much is shown: guests get the public fields, members
 * also see colour and brand, and the reporter and officers get the full
 * report (description, exact location, photos, where it is held, history).
 * Found items that can still be claimed show "Claim this item" to everyone
 * but their reporter; the reporter and officers can edit or withdraw.
 */
import { ArchiveIcon, CheckCircle2Icon, MapPinIcon, PencilIcon, SparklesIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '@/api/fetcher'
import { useListCategories } from '@/api/generated/categories/categories'
import { getGetItemQueryKey, getListMyItemsQueryKey, useArchiveItem, useGetItem } from '@/api/generated/items/items'
import type { ItemFull } from '@/api/generated/model'
import { EditQuestions } from '@/components/edit-questions'
import { ItemEditForm } from '@/components/item-edit-form'
import { ItemPhoto } from '@/components/item-photo'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth-context'
import { ACTIVE_STATUSES, formatDate, formatDateTime, STATUS_LABEL } from '@/lib/items'

export function ItemDetailPage() {
  const { id = '' } = useParams()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const { data, error, refetch } = useGetItem(id, { query: { retry: false } })
  const categories = useListCategories()
  const [editing, setEditing] = useState(false)
  const item = data?.data

  const archive = useArchiveItem({
    mutation: {
      onSuccess: () => toast.success('Report withdrawn. You can report it again any time.'),
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: () => {
        queryClient.invalidateQueries({ queryKey: getGetItemQueryKey(id) })
        queryClient.invalidateQueries({ queryKey: getListMyItemsQueryKey() })
      },
    },
  })

  if (error) {
    return (
      <Alert variant="destructive" className="mx-auto max-w-3xl">
        <AlertTitle>We couldn't load this item</AlertTitle>
        <AlertDescription>
          {errorMessage(error)} <Link to="/search">Back to search</Link>
        </AlertDescription>
      </Alert>
    )
  }
  if (!item) return <Skeleton className="mx-auto h-96 max-w-3xl rounded-xl" />

  const full = item.access === 'full' ? item : null
  const attributes = item.access === 'public' ? null : item.attributes
  const categoryName = categories.data?.data.find((c) => c.code === item.category)?.name ?? item.category
  const active = ACTIVE_STATUSES.includes(item.status)
  const isReporter = full !== null && full.reporterId === user?.id
  const canClaim = item.type === 'found' && active && !isReporter
  const staff = user?.role === 'officer' || user?.role === 'admin'
  // The API lets the reporter change open/matched reports and officers anything not returned/archived.
  const canEdit = full !== null && (active || (staff && item.status === 'claimed'))

  function onSaved(saved: ItemFull) {
    queryClient.setQueryData(getGetItemQueryKey(id), (old: typeof data) => (old ? { ...old, data: saved } : old))
    queryClient.invalidateQueries({ queryKey: getListMyItemsQueryKey() })
    setEditing(false)
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={item.type === 'found' ? 'default' : 'secondary'}>
              {item.type === 'found' ? 'Found' : 'Lost'}
            </Badge>
            <Badge variant={item.status === 'open' ? 'secondary' : 'outline'}>{STATUS_LABEL[item.status]}</Badge>
            {isReporter && <Badge variant="outline">Your report</Badge>}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{item.title}</h1>
          <p className="flex flex-wrap items-center gap-x-3 text-muted-foreground">
            <span>{categoryName}</span>
            <span className="flex items-center gap-1">
              <MapPinIcon className="size-4" />
              {item.location.building}
            </span>
            <span>
              {item.type === 'found' ? 'Found' : 'Lost'} {formatDate(item.date)}
              {full?.approxTime ? ` around ${full.approxTime}` : ''}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canClaim && (
            <Button asChild>
              <Link to={`/items/${item.id}/claim`}>
                <CheckCircle2Icon /> Claim this item
              </Link>
            </Button>
          )}
          {isReporter && (
            <Button asChild variant="outline">
              <Link to={`/items/${item.id}/matches`}>
                <SparklesIcon /> Possible matches
              </Link>
            </Button>
          )}
          {canEdit && !editing && (
            <Button variant="outline" onClick={() => setEditing(true)}>
              <PencilIcon /> Edit
            </Button>
          )}
          {full && active && (
            <Button
              variant="ghost"
              disabled={archive.isPending}
              onClick={() => {
                if (window.confirm('Withdraw this report? It is archived and no longer matched or claimable.')) {
                  archive.mutate({ itemId: item.id, data: { note: isReporter ? 'Withdrawn by the reporter' : null } })
                }
              }}
            >
              <ArchiveIcon /> Withdraw
            </Button>
          )}
        </div>
      </div>

      {editing && full && (
        <Card>
          <CardHeader>
            <CardTitle>Edit report</CardTitle>
          </CardHeader>
          <CardContent>
            <ItemEditForm
              key={full.version}
              item={full}
              onSaved={onSaved}
              onCancel={() => setEditing(false)}
              onReload={() => refetch()}
            />
          </CardContent>
        </Card>
      )}

      {!editing && (
        <Card>
          <CardContent className="space-y-5 text-sm">
            {full && full.photoIds.length > 0 && (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {full.photoIds.map((p, i) => (
                  <ItemPhoto key={p} photoId={p} alt={`${item.title}, photo ${i + 1}`} className="aspect-square w-full" />
                ))}
              </div>
            )}
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Detail label="Colour" value={attributes?.color} />
              <Detail label="Brand" value={attributes?.brand} />
              {full && <Detail label="Model" value={full.attributes.model} />}
              {full && (
                <Detail
                  label="Exact place"
                  value={[full.location.floor, full.location.area, full.location.details]
                    .filter(Boolean)
                    .join(', ')}
                />
              )}
              {full && item.type === 'found' && <Detail label="Held at" value={full.heldAt} />}
              {full && <Detail label="Reported" value={formatDateTime(full.timeSubmitted)} />}
            </dl>
            {full?.description && (
              <div>
                <p className="text-muted-foreground">Description</p>
                <p className="whitespace-pre-line">{full.description}</p>
              </div>
            )}
            {!full && (
              <p className="text-muted-foreground">
                {user
                  ? 'Details that identify the item are only shown to its reporter and the Lost & Found office.'
                  : 'Log in to see more details and claim it if it is yours.'}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {staff && item.type === 'found' && active && !editing && <EditQuestions itemId={item.id} />}

      {full && full.statusHistory.length > 0 && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>History</CardTitle>
            {/* The version only matters when checking edits, which is an admin's job. */}
            {user?.role === 'admin' && <CardDescription>Version {full.version}</CardDescription>}
          </CardHeader>
          <CardContent>
            <ol className="space-y-2 text-sm">
              {[...full.statusHistory].reverse().map((h, i) => (
                <li key={i} className="flex flex-wrap gap-x-3">
                  <span className="font-medium">{STATUS_LABEL[h.status]}</span>
                  {h.at && <span className="text-muted-foreground">{formatDateTime(h.at)}</span>}
                  {h.note && <span className="text-muted-foreground">{h.note}</span>}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  if (!value) return null
  return (
    <div>
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
