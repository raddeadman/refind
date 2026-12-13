/**
 * Claim this item (proposal §6.1, owner: Habib, M5).
 *
 * Shows the found item's verification questions (never the answers) and
 * sends one answer per question. Correct answers put the claim in the
 * officer queue; each wrong set uses up one of 3 tries and the third locks
 * the claim until an officer unlocks it at the desk. If the user already has
 * a claim on this item, its state is shown instead of the form.
 */
import { CheckCircle2Icon, ClockIcon, EyeIcon, ImageIcon, MapPinIcon, PackageCheckIcon, XCircleIcon } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import { useQueryClient } from '@tanstack/react-query'

import { ApiError, errorMessage } from '@/api/fetcher'
import {
  getListMyClaimsQueryKey,
  useCreateClaim,
  useGetItemQuestions,
  useListMyClaims,
  useRespondToClaimPhotos,
  useRevealClaimPhotos,
  useWithdrawClaim,
} from '@/api/generated/claims/claims'
import { useGetItem } from '@/api/generated/items/items'
import type { ClaimOut } from '@/api/generated/model'
import { ClaimStatusTracker } from '@/components/claim-status-tracker'
import { ItemPhoto } from '@/components/item-photo'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'

const MAX_ATTEMPTS = 3

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

export function ClaimPage() {
  const { id = '' } = useParams()
  const item = useGetItem(id, { query: { retry: false } })
  const mine = useListMyClaims({ itemId: id })
  const claim = mine.data?.data.items[0]
  // An answered or closed claim needs no questions; a claim with only wrong tries so far does.
  const needsForm = !mine.isPending && (!claim || (claim.status === 'pending' && claim.answers.length === 0))
  // Once approved, the item is no longer public (GET /items/{id} is 404 for the claimant),
  // so fall back to the copy of the item that comes with the user's own claim.
  const summary = item.data?.data ?? claim?.item

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Claim this item</h1>
        <p className="text-muted-foreground">
          Answer a few questions only the owner would know. An officer checks your answers before handing the item
          over, so it only goes back to you.
        </p>
      </div>

      {summary ? (
        <Card size="sm">
          <CardHeader>
            <CardTitle>
              {item.data ? (
                <Link to={`/items/${id}`} className="hover:underline">
                  {summary.title}
                </Link>
              ) : (
                summary.title
              )}
            </CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-x-3">
              <span className="flex items-center gap-1">
                <MapPinIcon className="size-3.5" />
                Found at {summary.location.building}
              </span>
              <span>{formatDate(summary.date)}</span>
            </CardDescription>
          </CardHeader>
        </Card>
      ) : item.error && !mine.isPending ? (
        <Alert variant="destructive">
          <AlertTitle>We couldn't load this item</AlertTitle>
          <AlertDescription>{errorMessage(item.error)}</AlertDescription>
        </Alert>
      ) : (
        <Skeleton className="h-20 rounded-xl" />
      )}

      {mine.error ? (
        <Alert variant="destructive">
          <AlertTitle>We couldn't load your claim. Try refreshing the page.</AlertTitle>
          <AlertDescription>{errorMessage(mine.error)}</AlertDescription>
        </Alert>
      ) : null}

      {mine.isPending && <Skeleton className="h-48 rounded-xl" />}
      {claim && !needsForm && <ClaimState claim={claim} />}
      {needsForm && !item.error && <ClaimForm itemId={id} failedAttempts={claim?.failedAttempts ?? 0} />}
    </div>
  )
}

function ClaimForm({ itemId, failedAttempts }: { itemId: string; failedAttempts: number }) {
  const queryClient = useQueryClient()
  const questions = useGetItemQuestions(itemId, { query: { retry: false } })
  const create = useCreateClaim()
  const [answers, setAnswers] = useState<string[]>([])
  const [proofNote, setProofNote] = useState('')
  const [wrong, setWrong] = useState<string | null>(null)
  const left = MAX_ATTEMPTS - failedAttempts

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setWrong(null)
    try {
      await create.mutateAsync({
        data: {
          itemId,
          answers: questions.data!.data.questions.map((_, i) => (answers[i] ?? '').trim()),
          proofNote: proofNote.trim() || null,
        },
      })
      toast.success('Claim sent. An officer will review it soon.')
    } catch (error) {
      // 400: wrong answers (the message says how many tries are left); 403: now locked.
      if (error instanceof ApiError && error.status === 400) setWrong(errorMessage(error))
      else if (!(error instanceof ApiError && error.status === 403)) toast.error(errorMessage(error))
    }
    // Wrong tries and the lock are stored on the claim: show its current state.
    await queryClient.invalidateQueries({ queryKey: getListMyClaimsQueryKey() })
  }

  if (questions.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>This item can't be claimed right now</AlertTitle>
        <AlertDescription>{errorMessage(questions.error)}</AlertDescription>
      </Alert>
    )
  }
  if (!questions.data) return <Skeleton className="h-48 rounded-xl" />

  const list = questions.data.data.questions
  const filled = list.every((_, i) => (answers[i] ?? '').trim())

  return (
    <Card>
      <form onSubmit={onSubmit}>
        <CardHeader>
          <CardTitle>Show us it's yours</CardTitle>
          <CardDescription>
            Capitals, spaces and punctuation don't matter. You have {left} of {MAX_ATTEMPTS} attempts left; if they run
            out, an officer at the Lost &amp; Found desk can unlock the claim.
          </CardDescription>
        </CardHeader>
        <CardContent className="mt-4 space-y-4">
          {wrong && (
            <Alert variant="warning">
              <XCircleIcon />
              <AlertTitle>Not quite</AlertTitle>
              <AlertDescription>{wrong}</AlertDescription>
            </Alert>
          )}
          <FieldGroup>
            {list.map((question, i) => (
              <Field key={question}>
                <FieldLabel htmlFor={`answer-${i}`}>{question}</FieldLabel>
                <Input
                  id={`answer-${i}`}
                  required
                  maxLength={200}
                  autoComplete="off"
                  value={answers[i] ?? ''}
                  onChange={(e) => setAnswers((a) => Object.assign([...a], { [i]: e.target.value }))}
                />
              </Field>
            ))}
            <Field>
              <FieldLabel htmlFor="proof">Anything else that shows it is yours (optional)</FieldLabel>
              <Textarea
                id="proof"
                maxLength={1000}
                placeholder="e.g. where you bought it, a scratch on the back, what is saved on it"
                value={proofNote}
                onChange={(e) => setProofNote(e.target.value)}
              />
              <FieldDescription>Only Lost &amp; Found officers see this.</FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-6">
          <Button type="submit" disabled={!filled || create.isPending}>
            Send claim
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

type ClaimStateView = { icon: React.ReactNode; title: string; text: string; tone: 'default' | 'warning' | 'success' }

function ClaimState({ claim }: { claim: ClaimOut }) {
  const queryClient = useQueryClient()
  const withdraw = useWithdrawClaim({
    mutation: {
      onSuccess: () => toast.success('Claim withdrawn.'),
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: () => queryClient.invalidateQueries({ queryKey: getListMyClaimsQueryKey() }),
    },
  })
  const heldAt = claim.item.access === 'full' ? claim.item.heldAt : null

  // Locked, rejected and withdrawn claims are explained by the tracker's note.
  const state: ClaimStateView | null =
    claim.status === 'pending'
      ? {
          icon: <ClockIcon />,
          title: 'Waiting for an officer',
          text: `Your answers were sent on ${formatDate(claim.submittedAt)}. An officer will compare them with the item and let you know.`,
          tone: 'default',
        }
      : claim.status === 'approved' && claim.handover
        ? {
            icon: <PackageCheckIcon />,
            title: 'Collected',
            text: `You collected this item on ${formatDate(claim.handover.at ?? claim.reviewedAt ?? claim.submittedAt)}.`,
            tone: 'success',
          }
        : claim.status === 'approved'
          ? {
              icon: <CheckCircle2Icon />,
              title: 'Approved: ready to collect',
              text: `Bring your university ID to collect it ${heldAt ? `at ${heldAt}` : 'at the Lost & Found desk'}.`,
              tone: 'success',
            }
          : null

  return (
    <div className="space-y-4">
      <Card size="sm">
        <CardHeader>
          <CardTitle>Your claim</CardTitle>
        </CardHeader>
        <CardContent>
          <ClaimStatusTracker status={claim.status} collected={claim.handover !== null} />
        </CardContent>
      </Card>
      {state && (
        <Alert variant={state.tone}>
          {state.icon}
          <AlertTitle>{state.title}</AlertTitle>
          <AlertDescription>{state.text}</AlertDescription>
        </Alert>
      )}
      {claim.answers.length > 0 && (claim.status === 'pending' || (claim.photoIds ?? []).length > 0) && (
        <PhotoReveal claim={claim} />
      )}
      {claim.answers.length > 0 && (
        <Card size="sm">
          <CardHeader>
            <CardTitle>Your answers</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              {claim.answers.map((a) => (
                <div key={a.question}>
                  <dt className="text-muted-foreground">{a.question}</dt>
                  <dd>{a.answer}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
          {claim.status === 'pending' && (
            <CardFooter>
              <Button
                variant="outline"
                disabled={withdraw.isPending}
                onClick={() => {
                  if (window.confirm('Withdraw this claim? You cannot claim this item again.')) {
                    withdraw.mutate({ claimId: claim.id })
                  }
                }}
              >
                Withdraw claim
              </Button>
            </CardFooter>
          )}
        </Card>
      )}
    </div>
  )
}

/**
 * Photo reveal (SRS FR-15, US-19/US-20): after correct answers the claimant may
 * look at the finder's photos, then say "This is mine" or "Not mine". Looking is
 * recorded, and "Not mine" withdraws the claim.
 */
function PhotoReveal({ claim }: { claim: ClaimOut }) {
  const queryClient = useQueryClient()
  const refresh = () => queryClient.invalidateQueries({ queryKey: getListMyClaimsQueryKey() })
  const reveal = useRevealClaimPhotos({
    mutation: { onError: (e) => toast.error(errorMessage(e)), onSettled: refresh },
  })
  const respond = useRespondToClaimPhotos({
    mutation: {
      onSuccess: (r) =>
        toast.success(r.data.status === 'withdrawn' ? 'Claim withdrawn.' : 'Thanks. The officer will see that you confirmed it.'),
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: refresh,
    },
  })
  const busy = reveal.isPending || respond.isPending
  const title = claim.item.title
  const photos = claim.photoIds ?? []

  if (!claim.photoRevealedAt) {
    return (
      <Card size="sm">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ImageIcon className="size-4" />
            See the finder's photos
          </CardTitle>
          <CardDescription>
            Your answers were right, so you can look at the photos to check this really is your item. The Lost &amp;
            Found desk can see that you looked.
          </CardDescription>
        </CardHeader>
        <CardFooter>
          <Button disabled={busy} onClick={() => reveal.mutate({ claimId: claim.id })}>
            <EyeIcon />
            Show photos
          </Button>
        </CardFooter>
      </Card>
    )
  }

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>Is this yours?</CardTitle>
        <CardDescription>
          {photos.length
            ? 'These are the photos the finder took.'
            : 'The finder did not add any photos, so the officer will compare your answers with the item.'}
        </CardDescription>
      </CardHeader>
      {photos.length > 0 && (
        <CardContent className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {photos.map((p, i) => (
            <ItemPhoto key={p} photoId={p} alt={`${title}, photo ${i + 1}`} className="aspect-square w-full" />
          ))}
        </CardContent>
      )}
      <CardFooter className="flex-wrap gap-2">
        {claim.claimantConfirmedAt ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle2Icon className="size-4" />
            You confirmed this is yours on {formatDate(claim.claimantConfirmedAt)}.
          </p>
        ) : claim.status === 'pending' ? (
          <>
            <Button disabled={busy} onClick={() => respond.mutate({ claimId: claim.id, data: { mine: true } })}>
              This is mine
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Not yours? This withdraws your claim, and you cannot claim this item again.')) {
                  respond.mutate({ claimId: claim.id, data: { mine: false } })
                }
              }}
            >
              Not mine
            </Button>
          </>
        ) : null}
      </CardFooter>
    </Card>
  )
}
