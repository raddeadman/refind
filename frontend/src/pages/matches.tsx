/**
 * Possible matches (proposal §6.1, owner: Abdullah, M4).
 *
 * /matches lists every match for the user's own items; /items/:id/matches
 * narrows it to one item. Best score first. Each side is shown in the view
 * the API allows: the user's own item in full, the other side as the member
 * view. The owner can dismiss a suggestion; once an officer confirms a
 * match, the owner of the lost item can claim the found one.
 */
import { CheckCircle2Icon, MapPinIcon, XIcon } from 'lucide-react'
import { Link, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '@/api/fetcher'
import { getListMyMatchesQueryKey, useListMyMatches, useUpdateMatch } from '@/api/generated/matches/matches'
import type { ItemFull, ItemMember, ItemPublic, MatchOut, MatchStatus } from '@/api/generated/model'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/lib/auth-context'

const PAGE_SIZE = 10
const ALL = 'all'

type Item = ItemPublic | ItemMember | ItemFull

const STATUS_LABEL: Record<MatchStatus, string> = {
  suggested: 'Suggested',
  confirmed: 'Confirmed by an officer',
  dismissed: 'Dismissed',
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export function MatchesPage() {
  const { id: itemId } = useParams()
  const [params, setParams] = useSearchParams()
  const page = Math.max(1, Number(params.get('page')) || 1)
  const status = (params.get('status') as MatchStatus | null) || undefined

  const { data, isPending, error } = useListMyMatches(
    { itemId, status, page, pageSize: PAGE_SIZE },
    { query: { placeholderData: (previous) => previous } },
  )
  const result = data?.data
  const pages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : 1

  function update(key: string, value: string | null) {
    setParams((p) => {
      const next = new URLSearchParams(p)
      if (value && value !== ALL) next.set(key, value)
      else next.delete(key)
      if (key !== 'page') next.delete('page')
      return next
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Possible matches</h1>
          <p className="text-muted-foreground">
            {itemId ? (
              <>
                Matches for one of your reports.{' '}
                <Link to="/matches" className="text-foreground underline underline-offset-4">
                  Show all my matches
                </Link>
              </>
            ) : (
              'Found items that look like what you reported, closest first.'
            )}
          </p>
        </div>
        <Select value={status ?? ALL} onValueChange={(v) => update('status', v)}>
          <SelectTrigger aria-label="Status" className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All matches</SelectItem>
            <SelectItem value="suggested">Suggested</SelectItem>
            <SelectItem value="confirmed">Confirmed</SelectItem>
            <SelectItem value="dismissed">Dismissed</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>We couldn't load your matches. Try refreshing the page.</AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      ) : null}

      <div className="space-y-4">
        {isPending && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-48 rounded-xl" />)}
        {result?.items.map((match) => <MatchCard key={match.id} match={match} />)}
      </div>

      {result && result.total === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>No matches {status ? 'with this status' : 'yet'}</CardTitle>
            <CardDescription>
              We compare every new report with yours and will notify you as soon as something looks like it.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      {result && pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <Button variant="outline" disabled={page <= 1} onClick={() => update('page', String(page - 1))}>
            Previous
          </Button>
          <span className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </span>
          <Button variant="outline" disabled={page >= pages} onClick={() => update('page', String(page + 1))}>
            Next
          </Button>
        </div>
      )}
    </div>
  )
}

function MatchCard({ match }: { match: MatchOut }) {
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const dismiss = useUpdateMatch({
    mutation: {
      onSuccess: () => {
        toast.success("Match dismissed. We'll keep looking.")
        queryClient.invalidateQueries({ queryKey: getListMyMatchesQueryKey() })
      },
      // 409: someone (e.g. an officer) changed it first; reload to show the new state.
      onError: (error) => {
        toast.error(errorMessage(error))
        queryClient.invalidateQueries({ queryKey: getListMyMatchesQueryKey() })
      },
    },
  })

  const ownsLost = match.lostItem.access === 'full' && match.lostItem.reporterId === user?.id
  const canClaim = match.status === 'confirmed' && ownsLost

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <Badge variant={match.score >= 70 ? 'default' : 'secondary'}>{match.score}%</Badge>
            {match.lostItem.title} ↔ {match.foundItem.title}
          </span>
          <Badge variant={match.status === 'dismissed' ? 'outline' : 'secondary'}>{STATUS_LABEL[match.status]}</Badge>
        </CardTitle>
        <CardDescription>Suggested {formatDate(match.createdAt)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <ItemSummary label="Lost" item={match.lostItem} />
          <ItemSummary label="Found" item={match.foundItem} />
        </div>
        {match.reasons.length > 0 && (
          <div>
            <p className="mb-1 text-sm font-medium">Why we think so</p>
            <ul className="list-disc space-y-0.5 pl-5 text-sm text-muted-foreground">
              {match.reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
      {(match.status === 'suggested' || canClaim) && (
        <CardFooter className="gap-2">
          {canClaim && (
            <Button asChild>
              <Link to={`/items/${match.foundItemId}/claim`}>
                <CheckCircle2Icon /> Claim this item
              </Link>
            </Button>
          )}
          {match.status === 'suggested' && (
            <Button
              variant="outline"
              disabled={dismiss.isPending}
              onClick={() => dismiss.mutate({ matchId: match.id, data: { status: 'dismissed' } })}
            >
              <XIcon /> Not mine – dismiss
            </Button>
          )}
        </CardFooter>
      )}
    </Card>
  )
}

function ItemSummary({ label, item }: { label: string; item: Item }) {
  const attributes = item.access === 'public' ? null : item.attributes
  const traits = [attributes?.color, attributes?.brand].filter(Boolean)
  return (
    <Link to={`/items/${item.id}`} className="block rounded-lg border p-3 text-sm transition-colors hover:bg-muted">
      <p className="text-xs uppercase text-muted-foreground">{label}</p>
      <p className="font-medium">{item.title}</p>
      <p className="flex flex-wrap items-center gap-x-3 text-muted-foreground">
        <span className="flex items-center gap-1">
          <MapPinIcon className="size-3.5" />
          {item.location.building}
        </span>
        <span>{formatDate(item.date)}</span>
      </p>
      {traits.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1">
          {traits.map((t) => (
            <Badge key={t} variant="outline" className="capitalize">
              {t}
            </Badge>
          ))}
        </div>
      )}
    </Link>
  )
}
