/**
 * Record handover (proposal §6.1, owner: Habib, M5). Officers and admins.
 *
 * For an approved claim: the officer checks the claimant's university ID
 * card in person, ticks that it was checked and types its last 4 digits.
 * The API then marks the item (and the claimant's matched lost report)
 * returned and tells the claimant. Only the last 4 digits are stored; they
 * never appear in the audit log.
 */
import { ArrowLeftIcon, MapPinIcon, PackageCheckIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { errorMessage } from '@/api/fetcher'
import { getGetClaimQueryKey, getListClaimsForReviewQueryKey, useGetClaim, useHandoverClaim } from '@/api/generated/claims/claims'
import type { ClaimOut } from '@/api/generated/model'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export function HandoverPage() {
  const { id = '' } = useParams()
  const { data, error } = useGetClaim(id, { query: { retry: false } })
  const claim = data?.data

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to="/officer/claims?status=approved">
            <ArrowLeftIcon /> Claim review queue
          </Link>
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight">Record handover</h1>
        <p className="text-muted-foreground">Check the claimant's university ID card before giving them the item.</p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load the claim</AlertTitle>
          <AlertDescription>{errorMessage(error)}</AlertDescription>
        </Alert>
      ) : null}
      {!claim && !error && <Skeleton className="h-72 rounded-xl" />}
      {claim && <Summary claim={claim} />}
      {claim && <HandoverForm claim={claim} />}
    </div>
  )
}

function Summary({ claim }: { claim: ClaimOut }) {
  const item = claim.item
  const heldAt = item.access === 'full' ? item.heldAt : null
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{item.title}</CardTitle>
        <CardDescription className="flex items-center gap-1">
          <MapPinIcon className="size-3.5" />
          {heldAt ?? `Found at ${item.location.building}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
        <div>
          <p className="text-xs uppercase text-muted-foreground">Hand it to</p>
          <p className="font-medium">{claim.claimant?.name ?? 'Unknown account'}</p>
          {claim.claimant?.studentId && <p>University ID {claim.claimant.studentId}</p>}
          {claim.claimant && <p className="text-muted-foreground">{claim.claimant.email}</p>}
        </div>
        {claim.answers.length > 0 && (
          <dl className="space-y-1">
            <p className="text-xs uppercase text-muted-foreground">Their answers</p>
            {claim.answers.map((a) => (
              <div key={a.question}>
                <dt className="text-muted-foreground">{a.question}</dt>
                <dd>{a.answer}</dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  )
}

function HandoverForm({ claim }: { claim: ClaimOut }) {
  const queryClient = useQueryClient()
  const [idChecked, setIdChecked] = useState(false)
  const [idLast4, setIdLast4] = useState('')
  const handover = useHandoverClaim({
    mutation: {
      onSuccess: () => toast.success('Handover recorded. The item is marked returned.'),
      // 409: already handed over, or the claim/item changed; 422: invalid digits.
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: () => {
        queryClient.invalidateQueries({ queryKey: getGetClaimQueryKey(claim.id) })
        queryClient.invalidateQueries({ queryKey: getListClaimsForReviewQueryKey() })
      },
    },
  })

  if (claim.handover) {
    return (
      <Alert>
        <PackageCheckIcon />
        <AlertTitle>Handed over</AlertTitle>
        <AlertDescription>
          {claim.handover.at ? `On ${formatDateTime(claim.handover.at)}, ` : ''}ID checked, ending in{' '}
          {claim.handover.idLast4}. The item is marked returned.
        </AlertDescription>
      </Alert>
    )
  }
  if (claim.status !== 'approved') {
    return (
      <Alert variant="destructive">
        <AlertTitle>Not ready for a handover</AlertTitle>
        <AlertDescription>
          This claim is {claim.status}. Only an approved claim can be handed over; approve it in the review queue first.
        </AlertDescription>
      </Alert>
    )
  }

  const digitsOk = /^\d{4}$/.test(idLast4)
  const studentId = claim.claimant?.studentId
  const mismatch = digitsOk && studentId && !studentId.endsWith(idLast4)

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    handover.mutate({ claimId: claim.id, data: { idChecked, idLast4 } })
  }

  return (
    <Card>
      <form onSubmit={onSubmit}>
        <CardHeader>
          <CardTitle>University ID check</CardTitle>
        </CardHeader>
        <CardContent className="mt-4">
          <FieldGroup>
            <Field orientation="horizontal">
              <input
                id="id-checked"
                type="checkbox"
                className="size-4 accent-primary"
                checked={idChecked}
                onChange={(e) => setIdChecked(e.target.checked)}
              />
              <FieldLabel htmlFor="id-checked">
                I looked at the claimant's university ID card and the name matches
              </FieldLabel>
            </Field>
            <Field>
              <FieldLabel htmlFor="id-last4">Last 4 digits of the ID card</FieldLabel>
              <Input
                id="id-last4"
                inputMode="numeric"
                autoComplete="off"
                maxLength={4}
                pattern="\d{4}"
                className="w-32 tabular-nums"
                value={idLast4}
                onChange={(e) => setIdLast4(e.target.value.replace(/\D/g, ''))}
              />
              <FieldDescription>
                {mismatch
                  ? `These do not match the ID on the account (ending ${studentId!.slice(-4)}). Check the card again.`
                  : 'Kept as a record of the handover; the full number is never stored.'}
              </FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-6">
          <Button type="submit" disabled={!idChecked || !digitsOk || handover.isPending}>
            <PackageCheckIcon /> Record handover
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}
