/**
 * Claim review queue (proposal §6.1, owner: Habib, M5). Officers and admins.
 *
 * Oldest first. "Waiting for review" holds claims whose answers were right:
 * the officer compares them with the item on the shelf, then approves (the
 * item is released to this claimant in one transaction and rival claims are
 * closed) or rejects with an optional note for the claimant. "Locked" holds
 * claims after 3 wrong answers: unlock once the claimant was checked in
 * person, or reject. "Approved" lists approved claims, each not yet handed over with a
 * link to record the handover. A 409 means another officer acted first; the
 * list reloads to show the current state.
 */
import { CheckIcon, HandHelpingIcon, LockOpenIcon, MapPinIcon, XIcon } from 'lucide-react'
import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '@/api/fetcher'
import {
  getListClaimsForReviewQueryKey,
  useApproveClaim,
  useListClaimsForReview,
  useRejectClaim,
  useUnlockClaim,
} from '@/api/generated/claims/claims'
import type { ClaimOut, ClaimStatus } from '@/api/generated/model'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

const PAGE_SIZE = 10

const TABS: { status: ClaimStatus; label: string; empty: string }[] = [
  { status: 'pending', label: 'Waiting for review', empty: 'No claims are waiting for review.' },
  { status: 'locked', label: 'Locked', empty: 'No claims are locked.' },
  { status: 'approved', label: 'Approved', empty: 'No approved claims yet.' },
]

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function ClaimReviewPage() {
  const [params, setParams] = useSearchParams()
  const status = (TABS.find((t) => t.status === params.get('status'))?.status ?? 'pending') as ClaimStatus
  const page = Math.max(1, Number(params.get('page')) || 1)
  const tab = TABS.find((t) => t.status === status)!

  const { data, isPending, error } = useListClaimsForReview(
    { status, page, pageSize: PAGE_SIZE },
    { query: { placeholderData: (previous) => previous } },
  )
  const result = data?.data
  const pages = result ? Math.max(1, Math.ceil(result.total / PAGE_SIZE)) : 1

  function go(next: { status?: ClaimStatus; page?: number }) {
    const p = new URLSearchParams()
    const s = next.status ?? status
    if (s !== 'pending') p.set('status', s)
    if ((next.page ?? 1) > 1) p.set('page', String(next.page))
    setParams(p)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Claim review queue</h1>
        <p className="text-muted-foreground">
          Compare each claimant's answers with the item before approving. Oldest claims first.
        </p>
      </div>

      <div role="group" aria-label="Filter by claim status" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Button
            key={t.status}
            type="button"
            aria-pressed={t.status === status}
            variant={t.status === status ? 'default' : 'outline'}
            onClick={() => go({ status: t.status })}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load claims</AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      ) : null}

      {result && (
        <p className="text-sm text-muted-foreground">
          {result.total} claim{result.total === 1 ? '' : 's'}
        </p>
      )}

      <div className="space-y-4">
        {isPending && Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-48 rounded-xl" />)}
        {result?.items.map((c) => <ClaimCard key={c.id} claim={c} />)}
      </div>

      {result && result.total === 0 && (
        <Card>
          <CardHeader>
            <CardTitle>All clear</CardTitle>
            <CardDescription>{tab.empty}</CardDescription>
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

function ClaimCard({ claim }: { claim: ClaimOut }) {
  const queryClient = useQueryClient()
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const reload = () => queryClient.invalidateQueries({ queryKey: getListClaimsForReviewQueryKey() })
  const handlers = (done: string) => ({
    mutation: {
      onSuccess: () => toast.success(done),
      // 409: another officer approved, rejected or unlocked it first.
      onError: (e: unknown) => toast.error(errorMessage(e)),
      onSettled: reload,
    },
  })
  const who = claim.claimant?.name ?? 'the claimant'
  const approve = useApproveClaim(handlers(`Approved. ${who} has been told to collect it.`))
  const reject = useRejectClaim(handlers('Claim rejected'))
  const unlock = useUnlockClaim(handlers(`Unlocked. ${who} has 3 new tries.`))
  const busy = approve.isPending || reject.isPending || unlock.isPending
  const item = claim.item
  const heldAt = item.access === 'full' ? item.heldAt : null

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2">
          <Link to={`/items/${claim.itemId}`} className="hover:underline">
            {item.title}
          </Link>
          {claim.status === 'locked' && <Badge variant="warning">{claim.failedAttempts} wrong answers</Badge>}
          {claim.matchId && claim.status === 'pending' && <Badge variant="secondary">Linked to their lost report</Badge>}
          {claim.claimantConfirmedAt ? (
            <Badge variant="secondary">Saw the photos, says it's theirs</Badge>
          ) : (
            claim.photoRevealedAt && <Badge variant="outline">Saw the photos</Badge>
          )}
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-3">
          <span className="flex items-center gap-1">
            <MapPinIcon className="size-3.5" />
            {heldAt ? `Held at ${heldAt}` : `Found at ${item.location.building}`}
          </span>
          <span>Claimed {formatDateTime(claim.submittedAt)}</span>
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1 text-sm">
          <p className="text-xs uppercase text-muted-foreground">Claimant</p>
          {claim.claimant ? (
            <>
              <p className="font-medium">{claim.claimant.name}</p>
              <p className="text-muted-foreground">{claim.claimant.email}</p>
              {claim.claimant.studentId && <p className="text-muted-foreground">ID {claim.claimant.studentId}</p>}
              {claim.claimant.phone && <p className="text-muted-foreground">{claim.claimant.phone}</p>}
            </>
          ) : (
            <p className="text-muted-foreground">Account no longer exists</p>
          )}
        </div>
        <div className="space-y-2 text-sm">
          <p className="text-xs uppercase text-muted-foreground">Answers</p>
          {claim.answers.length ? (
            <dl className="space-y-1.5">
              {claim.answers.map((a) => (
                <div key={a.question}>
                  <dt className="text-muted-foreground">{a.question}</dt>
                  <dd className="font-medium">{a.answer}</dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="text-muted-foreground">No correct answers yet. Check the claimant in person before unlocking.</p>
          )}
          {claim.proofNote && (
            <p>
              <span className="text-muted-foreground">Note: </span>
              {claim.proofNote}
            </p>
          )}
        </div>
      </CardContent>

      <CardFooter className={cn('flex-wrap gap-2', rejecting && 'items-stretch')}>
        {rejecting ? (
          <form
            className="flex w-full flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              reject.mutate({ claimId: claim.id, data: { note: note.trim() || null } })
            }}
          >
            <Input
              aria-label="Reason for the claimant (optional)"
              placeholder="Reason for the claimant (optional)"
              maxLength={300}
              className="min-w-60 flex-1"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              autoFocus
            />
            <Button type="submit" variant="destructive" disabled={busy}>
              Reject claim
            </Button>
            <Button type="button" variant="ghost" onClick={() => setRejecting(false)}>
              Cancel
            </Button>
          </form>
        ) : (
          <>
            {claim.status === 'pending' && (
              <Button
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Release "${item.title}" to ${who}? Other claims on it are closed.`)) {
                    approve.mutate({ claimId: claim.id })
                  }
                }}
              >
                <CheckIcon /> Approve
              </Button>
            )}
            {claim.status === 'locked' && (
              <Button disabled={busy} onClick={() => unlock.mutate({ claimId: claim.id })}>
                <LockOpenIcon /> Unlock
              </Button>
            )}
            {(claim.status === 'pending' || claim.status === 'locked') && (
              <Button variant="outline" disabled={busy} onClick={() => setRejecting(true)}>
                <XIcon /> Reject
              </Button>
            )}
            {claim.status === 'approved' &&
              (claim.handover ? (
                <p className="text-sm text-muted-foreground">
                  Handed over {formatDateTime(claim.handover.at ?? claim.submittedAt)}
                </p>
              ) : (
                <Button asChild>
                  <Link to={`/officer/claims/${claim.id}/handover`}>
                    <HandHelpingIcon /> Record handover
                  </Link>
                </Button>
              ))}
          </>
        )}
      </CardFooter>
    </Card>
  )
}
